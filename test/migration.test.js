'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./helpers/server');
const { databaseOrSkip, bailWithoutDatabase } = require('./helpers/db');

if (bailWithoutDatabase()) return;

const { runScript } = require('./helpers/proc');

test('fresh SQL initialization seeds once and preserves current records across restarts', async (t) => {
  if (!databaseOrSkip(t)) return;
  const server = await startServer();
  t.after(() => server.stop());
  const { openStore } = require('../src/store');
  const read = async () => {
    const store = openStore(server.database);
    try {
      await store.connect({ timeoutMs: 5000, retryMs: 200 });
      return await store.readAll();
    } finally { await store.close(); }
  };
  const first = await read();
  assert.equal(first.users.length, 1);
  const admin = first.users[0];
  assert.equal(admin.account, 'admin@tripwise.local');
  assert.equal(admin.role, 'admin');
  assert.equal(admin.disabled, false);
  assert.ok(admin.createdAt && admin.updatedAt);
  for (const key of ['email', 'ssoIssuer', 'ssoSubject', 'lastLoginAt', 'tokensValidAfter']) {
    assert.equal(admin[key], null, key + ' is initialized by createUser');
  }
  assert.deepEqual(first.settings.loginMethods, { password: true, register: true, huawei: true });
  assert.equal(first.settings.sso.clientSecretEnc, null);
  assert.equal(first.settings.sso.enabled, false);
  assert.equal(first.settings.destinationsSeeded, true);
  assert.deepEqual(first.events.map((event) => event.action), ['user.bootstrap_admin']);
  assert.deepEqual(first.destinations.map((item) => item.id), require('../src/catalog').kDestinations.map((item) => item.id));
  assert.ok(first.destinations.every((item) => item.published && item.image === null && item.updatedAt));

  // 通过生产接口构造当前记录，不再要求启动时替不可能存在的旧用户补字段。
  const post = async (pathname, body, token) => {
    const response = await fetch(server.base + pathname, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const registered = await post('/api/auth/register', { account: 'member@example.test', nickname: '旅人', password: 'test-only-password' });
  assert.equal(registered.status, 201);
  const login = await post('/api/auth/login', { account: 'member@example.test', password: 'test-only-password' });
  assert.equal(login.status, 200);
  const token = login.body.access_token;
  assert.equal((await post('/api/trips', {
    title: '保留行程', destination: '京都', startDate: '2030-01-01', endDate: '2030-01-02',
  }, token)).status, 201);
  assert.equal((await post('/api/favorites/kyoto', {}, token)).status, 200);
  const beforeRestart = await read();
  await server.restart();
  assert.doesNotMatch(server.output(), /初始管理员/);
  assert.deepEqual(await read(), beforeRestart, 'startup is idempotent for every SQL collection');
  assert.equal((await fetch(server.base + '/api/me', { headers: { Authorization: 'Bearer ' + token } })).status, 200);

  // 离线写库前先停服务；播种标记必须阻止已删除目录在重启后复活。
  await server.halt();
  const cleared = await runScript(`
    const db = require('./src/db');
    await db.init();
    for (const destination of db.listDestinations({ includeDrafts: true })) db.deleteDestination(destination.id);
    db.load().settings.loginMethods.register = false;
    db.load().settings.sso.providerName = '保留设置';
    db.scheduleSave();
    await db.flush();
    await db.close();
  `, { DATABASE_URL: server.database, DATA_DIR: server.dataDir });
  assert.equal(cleared.status, 0, cleared.stderr);
  await server.restart();
  const after = await read();
  assert.deepEqual(after.destinations, []);
  assert.equal(after.settings.destinationsSeeded, true);
  assert.equal(after.settings.loginMethods.register, false);
  assert.equal(after.settings.sso.providerName, '保留设置');
  assert.deepEqual(after.users, beforeRestart.users);
  assert.deepEqual(after.trips, beforeRestart.trips);
  assert.deepEqual(after.favorites[registered.body.user.id], []);
  assert.deepEqual(after.events, beforeRestart.events);
  await server.restart();
  assert.deepEqual(await read(), after, 'a second restart must not reseed or create another admin');
});

test('database collection helpers cascade deletions and cap newest-first audit events', async (t) => {
  if (!databaseOrSkip(t)) return;
  const script = `
    const assert = require('node:assert/strict');
    const db = require('./src/db');
    await db.init();
    const user = db.createUser({ account: 'user@example.com', nickname: '用户' });
    db.insertTrip({ id: 'trip', userId: user.id });
    db.setFavorites(user.id, ['kyoto', 'dali']);
    assert.equal(db.findTrip('trip').userId, user.id);
    assert.equal(db.listAllTrips().length, 1);
    db.findDestination('kyoto').published = false;
    assert.equal(db.listDestinations().length, 5);
    assert.equal(db.listDestinations({ includeDrafts: true }).length, 6);
    db.deleteDestination('kyoto');
    assert.deepEqual(db.listFavorites(user.id), ['dali']);
    for (let i = 0; i < 1005; i++) db.addEvent({ actor: { id: 'a', account: 'admin' }, action: 'user.update', target: { type: 'user', id: user.id, label: '用户' }, detail: String(i) });
    assert.equal(db.load().events.length, 1000);
    assert.equal(db.listEvents({ limit: 1 })[0].detail, '1004');
    assert.equal(db.listEvents({ before: '2000-01-01T00:00:00.000Z' }).length, 0);
    assert.equal(db.deleteUser(user.id), true);
    assert.equal(db.listAllTrips().length, 0);
    assert.deepEqual(db.listFavorites(user.id), []);
    await db.flush();
    await db.reload();
    assert.equal(db.load().events.length, 1000);
    assert.equal(db.listAllTrips().length, 0);
    assert.equal(Object.hasOwn(db.load().favorites, user.id), false);
    await db.close();
  `;
  const result = await runScript(script);
  assert.equal(result.status, 0, result.stderr);
});
