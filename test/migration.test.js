'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./helpers/server');
const { databaseOrSkip, bailWithoutDatabase, createDatabase } = require('./helpers/db');

if (bailWithoutDatabase()) return;

const { runScript } = require('./helpers/proc');

test('legacy rows migrate additively and destination seeding is idempotent', async (t) => {
  if (!databaseOrSkip(t)) return;
  const database = await createDatabase();
  t.after(() => database.drop().catch(() => {}));
  const old = {
    users: [{ id: 'legacy', account: 'old@example.com', nickname: '原用户', createdAt: '2025-01-01T00:00:00.000Z' }],
    trips: [{ id: 'old-trip', userId: 'legacy', title: '保留行程' }],
    favorites: { legacy: ['kyoto'] },
    destinations: [],
    settings: {},
  };
    let server = await startServer({ DATABASE_URL: database.url }, old);
  try {
    // 迁移后用户被补齐字段；目的地在 destinationsSeeded 未设时自动播种 6 条。
    const read = async (url) => {
      // 实例锁是互斥的：先停掉持有锁的服务进程再读。
      await server.stop();
      const result = await runScript(`
        const db = require('./src/db');
        await db.init();
        console.log(JSON.stringify(db.load()));
        await db.close();
      `, { DATABASE_URL: url });
      assert.equal(result.status, 0, result.stderr);
      return JSON.parse(result.stdout.trim().split('\n').pop());
    };
    const migrated = await read(server.database);
    assert.equal(migrated.users[0].role, 'user');
    assert.equal(migrated.users[0].disabled, false);
    assert.equal(migrated.users[0].updatedAt, old.users[0].createdAt);
    for (const key of ['email', 'ssoIssuer', 'ssoSubject', 'lastLoginAt', 'tokensValidAfter']) {
      assert.equal(migrated.users[0][key], null);
    }
    assert.equal(migrated.trips[0].title, '保留行程');
    assert.deepEqual(migrated.favorites, old.favorites);
    assert.deepEqual(migrated.settings.loginMethods, { password: true, register: true, huawei: true });
    assert.equal(migrated.settings.sso.clientSecretEnc, null);
    assert.equal(migrated.settings.sso.enabled, false);
    // 旧库没有管理员，启动时只新增初始管理员及其审计事件。
    assert.deepEqual(migrated.events.map((event) => event.action), ['user.bootstrap_admin']);
    assert.deepEqual(migrated.users.slice(1).map((user) => [user.account, user.role]), [['admin@tripwise.local', 'admin']]);
    assert.equal(migrated.destinations.length, 6);
    assert.ok(migrated.destinations.every((item) => item.published && item.image === null && item.updatedAt));
    const databaseUrl = server.database;
    await server.stop();
    server = await startServer({ DATABASE_URL: databaseUrl });    const response = await fetch(server.base + '/api/destinations');
    assert.equal((await response.json()).destinations.length, 6);
    await server.stop();
    // 已经播种后，管理员删空目录也不能在重启时复活。
    const cleared = await runScript(`
      const assert = require('node:assert/strict');
      const db = require('./src/db');
      await db.init();
      for (const destination of db.listDestinations({ includeDrafts: true })) db.deleteDestination(destination.id);
      db.load().settings.loginMethods.register = false;
      db.load().settings.sso.providerName = '保留设置';
      db.scheduleSave();
      await db.flush();
      assert.deepEqual(db.listDestinations({ includeDrafts: true }), []);
      await db.close();
    `, { DATABASE_URL: databaseUrl });
    assert.equal(cleared.status, 0, cleared.stderr);
    server = await startServer({ DATABASE_URL: databaseUrl });
    const after = await read(server.database);
    assert.deepEqual(after.destinations, []);
    assert.equal(after.settings.loginMethods.register, false);
    assert.equal(after.settings.sso.providerName, '保留设置');
  } finally { await server.stop(); }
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
    await db.close();
  `;
  const result = await runScript(script);
  assert.equal(result.status, 0, result.stderr);
});
