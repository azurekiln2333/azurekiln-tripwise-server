'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { URL } = require('node:url');

process.env.SETTINGS_ENCRYPTION_KEY = process.env.SETTINGS_ENCRYPTION_KEY || 'cd'.repeat(32);

const { LruCache, SingleFlight, CircuitBreaker } = require('../src/ota/cache');
const { normalizeHotelName, haversineMeters, mergeHotelOffers, PRICE_DISCLAIMER } = require('../src/ota/normalizer');
const ctrip = require('../src/ota/adapters/ctrip');
const fliggy = require('../src/ota/adapters/fliggy');
const rail12306 = require('../src/ota/adapters/rail12306');
const otaGateway = require('../src/ota');
const appSettings = require('../src/app-settings');
const { contentSecurityPolicy } = require('../src/static');
const { SCHEMA_VERSION, MIGRATIONS } = require('../src/store/schema');
const { TABLES } = require('../src/store/rows');
const db = require('../src/db');
const secretbox = require('../src/secretbox');
const { Router } = require('../src/router');
const otaRoutes = require('../src/routes/ota');

test.beforeEach(() => {
  for (const [group, defaults] of Object.entries(appSettings.DEFAULTS)) {
    db.load().settings[group] = structuredClone(defaults);
  }
  db.load().events = [];
  otaGateway.resetRuntimeState();
});

test('LruCache enforces TTL expiration and LRU eviction order', () => {
  const cache = new LruCache({ maxEntries: 2, defaultTtlMs: 100 });
  cache.set('a', 1, 100, 1000);
  cache.set('b', 2, 100, 1000);
  assert.equal(cache.get('a', 1050), 1); // 'a' becomes most recently used
  cache.set('c', 3, 100, 1050); // evicts 'b'
  assert.equal(cache.get('b', 1050), null);
  assert.equal(cache.get('a', 1050), 1);
  assert.equal(cache.get('c', 1050), 3);
  assert.equal(cache.get('a', 1100), null); // expired
  assert.equal(cache.stats().hits, 3);
});

test('SingleFlight deduplicates concurrent requests for the same key', async () => {
  const sf = new SingleFlight();
  let calls = 0;
  const task = async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 20));
    return 'shared-result';
  };
  const results = await Promise.all([sf.run('k', task), sf.run('k', task), sf.run('k', task)]);
  assert.deepEqual(results, ['shared-result', 'shared-result', 'shared-result']);
  assert.equal(calls, 1);
  assert.equal(sf.pendingCount, 0);
});

test('CircuitBreaker opens after threshold failures and half-opens after cooldown', () => {
  const cb = new CircuitBreaker({ failureThreshold: 2, cooldownMs: 5000 });
  assert.equal(cb.state(1000), 'closed');
  assert.equal(cb.canExecute(1000), true);
  cb.recordFailure('err1', 1000);
  assert.equal(cb.state(1000), 'closed');
  cb.recordFailure('err2', 1000);
  assert.equal(cb.state(2000), 'open');
  assert.equal(cb.canExecute(2000), false);
  assert.equal(cb.state(6000), 'half_open');
  assert.equal(cb.canExecute(6000), true);
  cb.recordSuccess();
  assert.equal(cb.state(6000), 'closed');
});

test('hotel normalizer merges multi-channel offers by normalized name and coordinate tolerance', () => {
  assert.equal(normalizeHotelName('杭州西湖国宾馆（酒店）'), normalizeHotelName('杭州西湖国宾馆'));
  assert.ok(haversineMeters(30.241, 120.135, 30.2415, 120.1355) < 100);

  const merged = mergeHotelOffers([
    {
      channel: 'ctrip',
      channelHotelId: 'ct-101',
      name: '杭州西湖君悦大酒店',
      city: '杭州市',
      address: '湖滨路28号',
      latitude: 30.256,
      longitude: 120.162,
      referencePrice: 980,
      fetchedAt: '2027-01-01T00:00:00.000Z',
      h5Url: 'https://m.ctrip.com/webapp/hotel/hoteldetail/ct-101.html',
    },
    {
      channel: 'fliggy',
      channelHotelId: 'fg-999',
      name: '杭州西湖君悦酒店',
      city: '杭州',
      latitude: 30.2562,
      longitude: 120.1621,
      referencePrice: 920.5,
      fetchedAt: '2027-01-01T00:01:00.000Z',
      h5Url: 'https://h5.m.taobao.com/trip/hotel/detail/detail.html?shid=fg-999',
    },
  ]);

  assert.equal(merged.length, 1);
  assert.equal(merged[0].offers.length, 2);
  assert.equal(merged[0].lowestReferencePrice, 920.5);
  assert.equal(merged[0].priceDisclaimer, PRICE_DISCLAIMER);
  assert.ok(merged[0].offers.every((o) => o.fetchedAt && o.disclaimer === PRICE_DISCLAIMER));
});

test('access.webImageOrigins and ota.imageOrigins dynamically update CSP img-src without wildcards', () => {
  const baseline = contentSecurityPolicy();
  assert.match(baseline, /img-src 'self' data: blob:(;|$)/);
  assert.ok(!/img-src[^;]*\*/.test(baseline));

  appSettings.save('access', { webImageOrigins: ['https://dimg04.c-ctrip.com/', 'https://dimg04.c-ctrip.com'] });
  appSettings.save('ota', { imageOrigins: ['https://dimg04.c-ctrip.com', 'https://img.alicdn.com'] });
  const updated = contentSecurityPolicy();
  assert.equal(
    (updated.match(/img-src[^;]*/) || [''])[0],
    "img-src 'self' data: blob: https://dimg04.c-ctrip.com https://img.alicdn.com",
  );

  for (const bad of [['*'], ['https://*.c-ctrip.com'], ['https://user:pass@dimg04.c-ctrip.com'], ['https://dimg04.c-ctrip.com/path'], ['ftp://dimg04.c-ctrip.com']]) {
    assert.throws(() => appSettings.save('access', { webImageOrigins: bad }), (err) => err.status === 400 && Boolean(err.fields.webImageOrigins));
    assert.throws(() => appSettings.save('ota', { imageOrigins: bad }), (err) => err.status === 400 && Boolean(err.fields.imageOrigins));
  }
});

test('ota settings encrypt secrets with secretbox and sanitize to masked booleans only', () => {
  const saved = appSettings.save('ota', {
    ctripEnabled: true,
    ctripAllianceId: 'AL100',
    ctripSiteId: 'SID200',
    ctripRealtimePrice: true,
    ctripApiKey: 'dummy-ctrip-key',
    ctripApiSecret: 'dummy-ctrip-secret',
    fliggyEnabled: true,
    fliggyAppKey: 'FG300',
    fliggyAppSecret: 'dummy-fliggy-secret',
    fliggyAdzoneId: 'AD400',
  });
  assert.equal(saved.hasCtripApiKey, true);
  assert.equal(saved.hasCtripApiSecret, true);
  assert.equal(saved.ctripApiConfigured, true);
  assert.equal(saved.hasFliggyAppSecret, true);
  assert.equal(saved.fliggyConfigured, true);
  assert.ok(!JSON.stringify(saved).includes('dummy-'));
  assert.ok(!Object.hasOwn(saved, 'ctripApiKeyEnc'));
  assert.ok(!Object.hasOwn(saved, 'fliggyAppSecretEnc'));

  const stored = appSettings.get('ota');
  assert.match(stored.ctripApiKeyEnc, /^v1:/);
  assert.match(stored.ctripApiSecretEnc, /^v1:/);
  assert.match(stored.fliggyAppSecretEnc, /^v1:/);
  assert.equal(secretbox.decrypt(stored.ctripApiKeyEnc), 'dummy-ctrip-key');

  const runtime = appSettings.ota();
  assert.equal(runtime.ctripApiKey, 'dummy-ctrip-key');
  assert.equal(runtime.ctripApiSecret, 'dummy-ctrip-secret');
  assert.equal(runtime.fliggyAppSecret, 'dummy-fliggy-secret');

  // 清除密钥
  appSettings.save('ota', { ctripApiSecret: null, fliggyAppSecret: null });
  assert.equal(appSettings.sanitize('ota').hasCtripApiSecret, false);
  assert.equal(appSettings.sanitize('ota').hasFliggyAppSecret, false);
  assert.equal(appSettings.ota().ctripApiSecret, null);
});

test('schema v2 defines idempotent tw_outbound_clicks for both dialects and excludes it from in-memory TABLES', () => {
  assert.equal(SCHEMA_VERSION, 2);
  const v2 = MIGRATIONS.find((m) => m.version === 2);
  assert.ok(v2, 'migration v2 must exist');
  assert.ok(v2.postgres.some((sql) => /CREATE TABLE IF NOT EXISTS tw_outbound_clicks/i.test(sql)));
  assert.ok(v2.mysql.some((sql) => /CREATE TABLE IF NOT EXISTS tw_outbound_clicks/i.test(sql)));
  assert.equal(Object.hasOwn(TABLES, 'outboundClicks'), false);
  assert.ok(!Object.values(TABLES).some((entry) => entry.table === 'tw_outbound_clicks'));
});

test('rail12306 adapter builds strictly neutral official links without network calls', async () => {
  const link = rail12306.buildOutboundLink({ from: '北京南', to: '上海虹桥', date: '2027-02-01' }, { disclaimerVersion: 'v2' });
  assert.equal(link.channel, 'rail12306');
  assert.equal(link.neutralRedirect, true);
  assert.equal(link.isAgency, false);
  assert.match(link.targetUrl, /^https:\/\/kyfw\.12306\.cn\/otn\/leftTicket\/init/);
  assert.match(link.appUrl, /^cn\.12306:\/\/ticket\/query/);
  assert.match(link.disclaimer, /非代购|不提供代购/);
  assert.equal(link.disclaimerVersion, 'v2');

  const health = await rail12306.testConnection({ rail12306Enabled: true });
  assert.equal(health.ok, true);
  assert.equal(health.mode, 'neutral_redirect_only');
});

test('ctrip and fliggy adapters sign requests, degrade on 429/timeout, and gateway caches & isolates failures', async (t) => {
  let ctripCalls = 0;
  let fliggyCalls = 0;
  let ctripMode = 'ok';
  let fliggyMode = 'ok';

  const stub = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      if (req.url.startsWith('/ctrip/')) {
        ctripCalls += 1;
        assert.ok(req.headers['x-ctrip-signature'], 'ctrip request must be signed');
        if (ctripMode === '429') { res.writeHead(429); res.end('rate limited'); return; }
        if (ctripMode === '401') { res.writeHead(401); res.end('bad signature'); return; }
        if (req.url.includes('/alliance/ping')) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"ok":true}'); return; }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          hotels: [{
            hotelId: 'ct-500', name: '京都岚山温泉酒店', city: '京都', address: '右京区',
            latitude: 35.012, longitude: 135.676, referencePrice: 1280,
            coverImage: 'https://dimg04.c-ctrip.com/images/kyoto.jpg',
          }],
        }));
        return;
      }
      if (req.url.startsWith('/fliggy')) {
        fliggyCalls += 1;
        const form = new URLSearchParams(body);
        assert.ok(form.get('sign'), 'fliggy TOP request must be signed');
        assert.equal(form.get('sign'), fliggy.signTopParams(Object.fromEntries(form.entries()), 'dummy-fg-secret'));
        if (fliggyMode === 'sig_err') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error_response: { code: 25, msg: 'Invalid signature' } }));
          return;
        }
        if (fliggyMode === '500') { res.writeHead(500); res.end('server error'); return; }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          tbk_dg_material_optional_response: {
            result_list: {
              map_data: [{
                item_id: 'fg-888', title: '京都岚山温泉大酒店', provcity: '京都',
                latitude: 35.0121, longitude: 135.6761, zk_final_price: '1199',
                pict_url: 'https://img.alicdn.com/kyoto.jpg',
                click_url: 'https://s.click.taobao.com/demo-hotel',
              }],
            },
          },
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
  const base = `http://127.0.0.1:${stub.address().port}`;

  appSettings.save('ota', {
    ctripEnabled: true,
    ctripAllianceId: 'A1',
    ctripSiteId: 'S1',
    ctripRealtimePrice: true,
    ctripApiKey: 'K1',
    ctripApiSecret: 'dummy-ct-secret',
    ctripApiBaseUrl: `${base}/ctrip`,
    fliggyEnabled: true,
    fliggyAppKey: 'FK1',
    fliggyAppSecret: 'dummy-fg-secret',
    fliggyAdzoneId: 'AZ1',
    fliggyApiBaseUrl: `${base}/fliggy`,
    rail12306Enabled: true,
  });

  // 1. Connectivity tests: success + signature errors
  const okTest = await otaGateway.testConnectivity(appSettings.get('ota'), 'all');
  assert.equal(okTest.ok, true);
  assert.equal(okTest.results.ctrip.ok, true);
  assert.equal(okTest.results.fliggy.ok, true);
  assert.equal(okTest.results.rail12306.ok, true);

  ctripMode = '401';
  fliggyMode = 'sig_err';
  const badSig = await otaGateway.testConnectivity(appSettings.get('ota'), 'all');
  assert.equal(badSig.ok, false);
  assert.equal(badSig.results.ctrip.error, 'signature_error');
  assert.equal(badSig.results.fliggy.error, 'signature_error');

  // 2. Aggregated search + caching
  ctripMode = 'ok';
  fliggyMode = 'ok';
  ctripCalls = 0;
  fliggyCalls = 0;
  const first = await otaGateway.searchHotels({ city: '京都', checkIn: '2027-03-01', checkOut: '2027-03-02' });
  assert.equal(first.meta.cached, false);
  assert.equal(first.hotels.length, 1);
  assert.equal(first.hotels[0].offers.length, 2);
  assert.equal(first.hotels[0].lowestReferencePrice, 1199);
  assert.equal(ctripCalls, 1);
  assert.equal(fliggyCalls, 1);

  const second = await otaGateway.searchHotels({ city: '京都', checkIn: '2027-03-01', checkOut: '2027-03-02' });
  assert.equal(second.meta.cached, true);
  assert.equal(ctripCalls, 1);
  assert.equal(fliggyCalls, 1);

  // Detail cache hit populated by search
  const detail = await otaGateway.getHotelDetail(first.hotels[0].hotelId);
  assert.ok(detail);
  assert.equal(detail.meta.cached, true);
  assert.equal(detail.hotel.name, '京都岚山温泉酒店');

  // 3. Single-channel degradation: ctrip 429 falls back to CPS while fliggy succeeds
  otaGateway.resetRuntimeState();
  ctripMode = '429';
  fliggyMode = 'ok';
  const degraded = await otaGateway.searchHotels({ city: '杭州', checkIn: '2027-04-01', checkOut: '2027-04-02' });
  const ctripStatus = degraded.channels.find((c) => c.channel === 'ctrip');
  const fliggyStatus = degraded.channels.find((c) => c.channel === 'fliggy');
  assert.equal(ctripStatus.degraded, true);
  assert.equal(ctripStatus.degradedReason, 'rate_limited');
  assert.equal(fliggyStatus.status, 'ok');
});

test('OTA REST routes handle channels, search, detail, rail redirect, clicks audit, and forbid commerce fields', async (t) => {
  const router = new Router();
  otaRoutes.registerRoutes(router);
  const srv = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const matched = router.match(req.method, url.pathname.replace(/\/+$/, '') || '/');
    if (!matched) { res.writeHead(404); res.end('{}'); return; }
    let body = {};
    if (req.method === 'POST') {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
    }
    const ctx = {
      req, res, params: matched.params, query: Object.fromEntries(url.searchParams.entries()), body,
      json(status, payload) {
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(payload));
      },
    };
    for (const h of matched.handlers) await h(ctx);
  });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    srv.closeAllConnections();
    await new Promise((resolve) => srv.close(resolve));
  });
  const base = `http://127.0.0.1:${srv.address().port}`;

  appSettings.save('ota', {
    ctripEnabled: true,
    ctripAllianceId: 'ALLIANCE1',
    ctripSiteId: 'SITE1',
    ctripRealtimePrice: false,
    rail12306Enabled: true,
  });

  // Channels
  const channelsRes = await (await fetch(`${base}/api/ota/channels`)).json();
  assert.equal(channelsRes.channels.length, 3);
  assert.equal(channelsRes.channels.find((c) => c.channel === 'ctrip').mode, 'cps_redirect_only');

  // Search (CPS fallback mode for ctrip)
  const searchRes = await fetch(`${base}/api/ota/hotels/search?city=${encodeURIComponent('成都')}&checkIn=2027-05-01&checkOut=2027-05-03`);
  assert.equal(searchRes.status, 200);
  const searchData = await searchRes.json();
  assert.equal(searchData.hotels.length, 1);
  assert.equal(searchData.hotels[0].offers[0].mode, 'cps_redirect_only');

  // Detail
  const detailRes = await fetch(`${base}/api/ota/hotels/${encodeURIComponent(searchData.hotels[0].hotelId)}`);
  assert.equal(detailRes.status, 200);

  // Rail 12306 neutral redirect + audit
  const railRes = await fetch(`${base}/api/ota/rail/redirect?from=${encodeURIComponent('成都东')}&to=${encodeURIComponent('重庆北')}&date=2027-05-01&clientType=web&sessionId=anon-1`);
  assert.equal(railRes.status, 200);
  const railData = await railRes.json();
  assert.equal(railData.neutralRedirect, true);
  assert.equal(railData.isAgency, false);
  assert.ok(railData.clickId);

  // POST /api/ota/clicks -> 201 + audit
  const clickRes = await fetch(`${base}/api/ota/clicks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      channel: 'ctrip',
      hotelId: searchData.hotels[0].hotelId,
      channelHotelId: '12345',
      city: '成都',
      referencePrice: 499,
      clientType: 'harmonyos',
      sessionId: 'anon-2',
    }),
  });
  assert.equal(clickRes.status, 201);
  const clickData = await clickRes.json();
  assert.ok(clickData.clickId);
  assert.match(clickData.targetUrl, /AllianceID=ALLIANCE1/);
  assert.match(clickData.targetUrl, new RegExp(`ouid=${clickData.clickId}`));

  // Forbidden commerce fields must be rejected
  const badClick = await fetch(`${base}/api/ota/clicks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ channel: 'ctrip', hotelId: 'h1', paymentMethod: 'alipay' }),
  });
  assert.equal(badClick.status, 400);

  const clicks = await db.listOutboundClicks({ limit: 10 });
  assert.ok(clicks.some((c) => c.clickId === railData.clickId && c.channel === 'rail12306'));
  assert.ok(clicks.some((c) => c.clickId === clickData.clickId && c.channel === 'ctrip' && c.referencePrice === 499));
});
