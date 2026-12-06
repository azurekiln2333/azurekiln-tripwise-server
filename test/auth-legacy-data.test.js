'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const passwords = require('../src/passwords');
const { startServer, makeTempDir, recycleTempDir } = require('./helpers/server');

async function request(server, method, url, body, token) {
  const response = await fetch(server.base + url, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json();
  assert.doesNotMatch(JSON.stringify(data), /passwordHash|gatewaySub|gatewaySessions|gatewayTombstones/);
  return { status: response.status, data };
}

test('legacy gateway data loads unchanged and admins can list and delete legacy users', async (t) => {
  const directory = makeTempDir('auth-legacy-data-');
  let server;
  t.after(async () => {
    if (server) await server.stop();
    recycleTempDir(directory);
  });
  const legacyUser = {
    id: 'legacy-user', account: 'legacy@example.com', nickname: '旧网关用户',
    source: 'gateway', gatewaySub: 'legacy-upstream-sub',
  };
  const gatewaySessions = [{
    digest: 'test-only-digest', tokenType: 'access', userId: legacyUser.id,
    gatewaySub: legacyUser.gatewaySub, version: null, status: 'active',
  }];
  const gatewayTombstones = [{ key: 'deleted@example.com', userId: 'deleted-user', at: '2026-01-01T00:00:00.000Z' }];
  const fixture = {
    users: [
      { id: 'admin', account: 'admin@example.com', nickname: '管理员', role: 'admin', source: 'local', passwordHash: await passwords.hashPassword('test-only-password') },
      legacyUser,
    ],
    gatewaySessions, gatewayTombstones,
    trips: [{ id: 'legacy-trip', userId: legacyUser.gatewaySub, title: '旧行程', destination: '京都', startDate: '2030-01-01', endDate: '2030-01-02' }],
    favorites: { [legacyUser.gatewaySub]: ['kyoto'] },
  };
  const dbFile = path.join(directory, 'db.json');
  fs.writeFileSync(dbFile, JSON.stringify(fixture));
  // 独立进程读取真实 db.load(),避免缓存/环境状态污染其他测试。
  const loaded = spawnSync(process.execPath, ['-e', `
    const assert = require('node:assert/strict');
    const fs = require('node:fs');
    const config = require('./src/config');
    const db = require('./src/db');
    const before = JSON.parse(fs.readFileSync(config.dbFile, 'utf8'));
    const data = db.load();
    assert.deepEqual(data.gatewaySessions, before.gatewaySessions);
    assert.deepEqual(data.gatewayTombstones, before.gatewayTombstones);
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
    db.saveNow();
  `], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, DATA_DIR: directory }, encoding: 'utf8',
  });
  assert.equal(loaded.status, 0, loaded.stderr);

  server = await startServer({ DATA_DIR: directory });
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

  // 先等删除实际落盘再停服务;Windows kill 不保证执行服务端的退出钩子。
  const deadline = Date.now() + 5000;
  while (JSON.parse(fs.readFileSync(dbFile, 'utf8')).users.some((user) => user.id === legacyUser.id)) {
    assert.ok(Date.now() < deadline, 'legacy user deletion must persist');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  await server.stop();
  server = null;
  const stored = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
  assert.deepEqual(stored.gatewaySessions, gatewaySessions);
  assert.deepEqual(stored.gatewayTombstones, gatewayTombstones);
  assert.equal(stored.users.some((user) => user.id === legacyUser.id), false);
  assert.equal(stored.trips.some((trip) => trip.id === 'legacy-trip'), false);
  assert.equal(Object.hasOwn(stored.favorites, legacyUser.gatewaySub), false);
});
