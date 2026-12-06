'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { startServer, makeTempDir, recycleTempDir } = require('./helpers/server');

async function readSaved(file) {
  for (let i = 0; i < 100; i += 1) {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (data.settings?.destinationsSeeded) return data;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('Migration was not saved');
}

test('legacy database migrates additively and destination seeding is idempotent', async (t) => {
  const directory = makeTempDir('migration-');
  t.after(() => recycleTempDir(directory));
  const file = path.join(directory, 'db.json');
  const old = {
    users: [{ id: 'legacy', account: 'old@example.com', nickname: '原用户', createdAt: '2025-01-01T00:00:00.000Z' }],
    trips: [{ id: 'old-trip', userId: 'legacy', title: '保留行程' }],
    favorites: { legacy: ['kyoto'] }, revokedJti: ['old-jti'],
  };
  fs.writeFileSync(file, JSON.stringify(old));
  let server = await startServer({ DATA_DIR: directory });
  try {
    const migrated = await readSaved(file);
    assert.equal(migrated.users[0].role, 'user');
    assert.equal(migrated.users[0].disabled, false);
    assert.equal(migrated.users[0].updatedAt, old.users[0].createdAt);
    for (const key of ['email', 'ssoIssuer', 'ssoSubject', 'lastLoginAt', 'tokensValidAfter']) {
      assert.equal(migrated.users[0][key], null);
    }
    assert.deepEqual(migrated.trips, old.trips);
    assert.deepEqual(migrated.favorites, old.favorites);
    assert.deepEqual(migrated.revokedJti, old.revokedJti);
    assert.deepEqual(migrated.settings.loginMethods, { password: true, register: true, huawei: true });
    assert.equal(migrated.settings.sso.clientSecretEnc, null);
    assert.equal(migrated.settings.sso.enabled, false);
    // 旧库没有管理员，启动时只新增初始管理员及其审计事件。
    assert.deepEqual(migrated.events.map((event) => event.action), ['user.bootstrap_admin']);
    assert.deepEqual(migrated.users.slice(1).map((user) => [user.account, user.role]), [['admin@tripwise.local', 'admin']]);
    assert.equal(migrated.destinations.length, 6);
    assert.ok(migrated.destinations.every((item) => item.published && item.image === null && item.updatedAt));
    await server.stop();
    server = await startServer({ DATA_DIR: directory });
    const response = await fetch(server.base + '/api/destinations');
    assert.equal((await response.json()).destinations.length, 6);
    await server.stop();
    // 已经播种后，管理员删空目录也不能在重启时复活。
    migrated.destinations = [];
    migrated.settings.loginMethods.register = false;
    migrated.settings.sso.providerName = '保留设置';
    fs.writeFileSync(file, JSON.stringify(migrated));
    server = await startServer({ DATA_DIR: directory });
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual(saved.destinations, []);
    const emptyCheck = spawnSync(process.execPath, ['-e', "const db = require('./src/db'); require('node:assert/strict').deepEqual(db.listDestinations(), []); db.saveNow();"], {
      cwd: path.resolve(__dirname, '..'), env: { ...process.env, DATA_DIR: directory }, encoding: 'utf8',
    });
    assert.equal(emptyCheck.status, 0, emptyCheck.stderr);
    assert.equal(saved.settings.loginMethods.register, false);
    assert.equal(saved.settings.sso.providerName, '保留设置');
  } finally { await server.stop(); }
});

test('database collection helpers cascade deletions and cap newest-first audit events', (t) => {
  const directory = makeTempDir('db-collections-');
  t.after(() => recycleTempDir(directory));
  const script = `
    const assert = require('node:assert/strict');
    const db = require('./src/db');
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
    db.saveNow();
  `;
  const result = spawnSync(process.execPath, ['-e', script], {
    cwd: path.resolve(__dirname, '..'), env: { ...process.env, DATA_DIR: directory }, encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
});
