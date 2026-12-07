'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const passwords = require('../src/passwords');
const { startServer } = require('./helpers/server');
const { databaseOrSkip, bailWithoutDatabase, createDatabase } = require('./helpers/db');

if (bailWithoutDatabase()) return;

const { runScript } = require('./helpers/proc');

async function request(server, method, url, body, token) {
  const response = await fetch(server.base + url, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json();
  assert.doesNotMatch(JSON.stringify(data), /passwordHash|gatewaySessions|gatewayTombstones/);
  return { status: response.status, data };
}

const legacyUser = {
  id: 'legacy-user', account: 'legacy@example.com', nickname: '旧网关用户',
  source: 'gateway', gatewaySub: 'legacy-upstream-sub', role: 'user', disabled: false,
};

test('legacy gateway user records stay manageable and cascade on delete', async (t) => {
  if (!databaseOrSkip(t)) return;
  let server;
  // 同一个测试库要在服务停止后继续被读取/重启，所以由测试自己回收。
  const database = await createDatabase();
  t.after(() => database.drop().catch(() => {}));
  t.after(async () => { if (server) await server.stop(); });

  server = await startServer({}, {
    users: [
      { id: 'admin', account: 'admin@example.com', nickname: '管理员', role: 'admin', source: 'local', passwordHash: passwords.hashPassword('test-only-password') },
      legacyUser,
    ],
    trips: [{ id: 'legacy-trip', userId: legacyUser.gatewaySub, title: '旧行程', destination: '京都', startDate: '2030-01-01', endDate: '2030-01-02' }],
    favorites: { [legacyUser.gatewaySub]: ['kyoto'] },
  }, { dropDatabase: false });
  const serverUrl = server.database;

  // 独立进程读取真实 db.load()，验证旧网关归属映射仍可解析。
  // 实例锁是互斥的：先停服务再读。
  await server.stop();
  server = await startServer({ DATABASE_URL: serverUrl });
  const loaded = await runScript(`
    const assert = require('node:assert/strict');
    const db = require('./src/db');
    await db.init();
    const user = db.findUserById('legacy-user');
    assert.equal(user.source, 'gateway');
    assert.equal(user.gatewaySub, 'legacy-upstream-sub');
    assert.equal(db.findUserByOwnerId(user.gatewaySub).id, user.id);
    assert.equal(user.role, 'user');
    for (const name of ['hashToken', 'recordGatewaySession', 'findGatewaySession',
      'hasGatewaySessionsForSub', 'isGatewayTombstoned', 'findGatewayTombstone',
      'revokeGatewaySession', 'revokeGatewaySessionsForUser']) {
      assert.equal(Object.hasOwn(db, name), false);
    }
    await db.close();
  `, { DATABASE_URL: serverUrl });
  assert.equal(loaded.status, 0, loaded.stderr);

  const login = await request(server, 'POST', '/api/auth/login', { account: 'admin@example.com', password: 'test-only-password' });
  assert.equal(login.status, 200);
  const token = login.data.access_token;
  assert.equal((await request(server, 'GET', '/api/health')).data.authMode, 'local');
  const config = await request(server, 'GET', '/api/auth/config');
  assert.equal(config.data.authMode, 'local');
  assert.equal(config.data.methods.register, true);
  assert.equal((await request(server, 'GET', '/api/admin/settings', undefined, token)).data.authMode, 'local');
  const users = await request(server, 'GET', '/api/admin/users?q=legacy@example.com', undefined, token);
  assert.equal(users.status, 200);
  assert.equal(users.data.total, 1);
  assert.equal(users.data.items[0].source, 'gateway');
  assert.equal(users.data.items[0].tripCount, 1);
  // 旧数据仍可管理，但不再接受旧网关令牌作为任何认证凭据。
  assert.equal((await request(server, 'GET', '/api/me', undefined, 'test-only-legacy-token')).status, 401);
  assert.equal((await request(server, 'POST', '/api/auth/refresh', { refresh_token: 'test-only-legacy-token' })).status, 401);
  assert.deepEqual((await request(server, 'POST', '/api/introspect', { token: 'test-only-legacy-token' })).data, { active: false });
  assert.deepEqual((await request(server, 'POST', '/api/auth/logout', { access_token: 'test-only-legacy-token', refresh_token: 'test-only-legacy-refresh' })).data, { revoked: true });
  const rename = await request(server, 'PUT', '/api/admin/users/' + legacyUser.id, { account: 'renamed@example.com' }, token);
  assert.equal(rename.status, 409);
  assert.equal(rename.data.error, 'conflict');
  assert.equal((await request(server, 'DELETE', '/api/admin/users/' + legacyUser.id, undefined, token)).status, 200);
  assert.equal((await request(server, 'GET', '/api/admin/users?q=legacy@example.com', undefined, token)).data.total, 0);
  assert.equal((await request(server, 'GET', '/api/admin/trips?userId=' + legacyUser.gatewaySub, undefined, token)).data.total, 0);

  // 删除必须已提交到数据库（响应返回即已提交）：停服务后再单独读一次。
  await server.stop();
  server = null;
  const stored = await runScript(`
    const assert = require('node:assert/strict');
    const db = require('./src/db');
    await db.init();
    assert.equal(db.findUserById('legacy-user'), null);
    assert.equal(db.findTrip('legacy-trip'), null);
    assert.equal(Object.hasOwn(db.load().favorites, 'legacy-upstream-sub'), false);
    await db.close();
  `, { DATABASE_URL: serverUrl });
  assert.equal(stored.status, 0, stored.stderr);
});
