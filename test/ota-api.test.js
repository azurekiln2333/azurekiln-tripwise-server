'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { startServer } = require('./helpers/server');
const { databaseOrSkip, bailWithoutDatabase } = require('./helpers/db');

if (bailWithoutDatabase()) return;

async function setupServer(t) {
  const passwordHash = await require('../src/passwords').hashPassword('dummy-password');
  const server = await startServer({ SETTINGS_ENCRYPTION_KEY: 'ef'.repeat(32) }, {
    users: [
      { id: 'ota-admin', account: 'admin@example.test', nickname: '管理员', passwordHash, source: 'local', role: 'admin' },
      { id: 'ota-user', account: 'user@example.test', nickname: '旅人', passwordHash, source: 'local', role: 'user' },
    ],
  });
  t.after(() => server.stop());
  async function api(method, pathname, body, token) {
    const response = await fetch(server.base + pathname, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, data: await response.json(), headers: response.headers };
  }
  const admin = (await api('POST', '/api/auth/login', { account: 'admin@example.test', password: 'dummy-password' })).data;
  const user = (await api('POST', '/api/auth/login', { account: 'user@example.test', password: 'dummy-password' })).data;
  return { server, api, admin, user };
}

test('SQL v2 migration persists tw_outbound_clicks, encrypts OTA settings, and serves /api/ota/* end-to-end', async (t) => {
  if (!databaseOrSkip(t)) return;

  const stub = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      if (req.url.startsWith('/ctrip/alliance/ping')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
        return;
      }
      if (req.url.startsWith('/ctrip/alliance/hotel/search')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          hotels: [{
            hotelId: 'ct-888', name: '上海外滩华尔道夫酒店', city: '上海', address: '中山东一路2号',
            latitude: 31.233, longitude: 121.490, referencePrice: 2380,
            coverImage: 'https://dimg04.c-ctrip.com/waldorf.jpg',
          }],
        }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
  });
  await new Promise((resolve) => stub.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    stub.closeAllConnections();
    await new Promise((resolve) => stub.close(resolve));
  });
  const stubBase = `http://127.0.0.1:${stub.address().port}`;

  const { server, api, admin, user } = await setupServer(t);

  // Save OTA settings & webImageOrigins
  const savedOta = await api('PUT', '/api/admin/settings/ota', {
    ctripEnabled: true,
    ctripAllianceId: 'AL999',
    ctripSiteId: 'SID999',
    ctripRealtimePrice: true,
    ctripApiKey: 'dummy-ctrip-key-sql',
    ctripApiSecret: 'dummy-ctrip-secret-sql',
    ctripApiBaseUrl: `${stubBase}/ctrip`,
    rail12306Enabled: true,
    imageOrigins: ['https://dimg04.c-ctrip.com'],
  }, admin.access_token);
  assert.equal(savedOta.status, 200);
  assert.equal(savedOta.data.ota.hasCtripApiKey, true);
  assert.equal(savedOta.data.ota.hasCtripApiSecret, true);
  assert.ok(!JSON.stringify(savedOta.data).includes('dummy-ctrip-'));

  // Test connectivity endpoint
  const probe = await api('POST', '/api/admin/settings/ota/test', { channel: 'ctrip' }, admin.access_token);
  assert.equal(probe.status, 200);
  assert.equal(probe.data.ok, true);
  assert.equal(probe.data.results.ctrip.ok, true);

  // CSP includes image origin
  const page = await fetch(server.base + '/');
  assert.match(page.headers.get('content-security-policy'), /img-src 'self' data: blob: https:\/\/dimg04\.c-ctrip\.com/);

  // Search + detail
  const search = await api('GET', `/api/ota/hotels/search?city=${encodeURIComponent('上海')}&checkIn=2027-06-01&checkOut=2027-06-02`);
  assert.equal(search.status, 200);
  assert.equal(search.data.hotels.length, 1);
  assert.equal(search.data.hotels[0].lowestReferencePrice, 2380);

  const detail = await api('GET', `/api/ota/hotels/${encodeURIComponent(search.data.hotels[0].hotelId)}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.data.meta.cached, true);

  // Click attribution & 12306 neutral redirect
  const click = await api('POST', '/api/ota/clicks', {
    channel: 'ctrip',
    hotelId: search.data.hotels[0].hotelId,
    channelHotelId: 'ct-888',
    city: '上海',
    referencePrice: 2380,
    clientType: 'web',
    sessionId: 'sess-sql-1',
  }, user.access_token);
  assert.equal(click.status, 201);
  assert.ok(click.data.clickId);

  const rail = await api('GET', `/api/ota/rail/redirect?from=${encodeURIComponent('上海虹桥')}&to=${encodeURIComponent('杭州东')}&date=2027-06-01&clientType=ios`);
  assert.equal(rail.status, 200);
  assert.equal(rail.data.neutralRedirect, true);
  assert.equal(rail.data.isAgency, false);

  // Verify tw_outbound_clicks rows exist directly in SQL store and core readAll() is unaffected
  const { openStore } = require('../src/store');
  const store = openStore(server.database);
  try {
    await store.connect({ timeoutMs: 5000, retryMs: 200 });
    const rows = await store.listOutboundClicks({ limit: 10 });
    assert.equal(rows.length, 2);
    assert.ok(rows.some((r) => r.clickId === click.data.clickId && r.userId === 'ota-user' && r.referencePrice === 2380));
    assert.ok(rows.some((r) => r.clickId === rail.data.clickId && r.channel === 'rail12306'));
    const all = await store.readAll();
    assert.equal(all.users.length, 2);
  } finally {
    await store.close();
  }
});
