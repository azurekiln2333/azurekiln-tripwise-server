'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const databases = require('../helpers/db');
if (databases.bailWithoutDatabase()) return;

const { db, workspace, search, records, recordKey, evidence, counterexample } = require('./harness');
const { startServer } = require('../helpers/server');
const { openStore } = require('../../src/store');

function canonical(data) {
  const stable = (value) => {
    if (Array.isArray(value)) return value.map(stable);
    if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])]));
    return value;
  };
  // 文档持久层是 JSON；undefined 对象字段不会存入 SQL。
  return JSON.parse(JSON.stringify(stable(Object.fromEntries(Object.entries(records(data)).map(([collection, rows]) => [
    collection, [...rows].sort((a, b) => String(recordKey(collection, a)).localeCompare(String(recordKey(collection, b)))),
  ])))));
}

const trip = (id, userId) => ({ id, userId, title: id, destination: 'test', startDate: '2030-01-01', endDate: '2030-01-02', updatedAt: '2030-01-01T00:00:00.000Z' });

test('store: selected mutation sequences flush to the same memory and SQL state', async (t) => {
  const world = await workspace(t);
  const owner = db.createUser({ account: 'owner@example.test' });
  const other = db.createUser({ account: 'other@example.test' });
  await db.flush();
  const result = await search(t, world, {
    maxDepth: 3, maxStates: 600,
    key: () => JSON.stringify({
      trips: db.listAllTrips(), favorites: db.load().favorites,
      settings: db.load().settings.invariantFlag, revoked: [...db.load().revoked],
      destination: db.findDestination('invariant-place'),
    }),
    ops: () => [
      { label: 'trip create/update', run: async () => {
        const current = db.findTrip('invariant-trip');
        if (current) { current.title = current.title === 'edited' ? 'invariant-trip' : 'edited'; db.saveTrip(current); }
        else db.insertTrip(trip('invariant-trip', owner.id));
        await db.flush();
      } },
      { label: 'trip transfer', run: async () => {
        const current = db.findTrip('invariant-trip');
        if (current) db.setTripOwner(current, current.userId === owner.id ? other.id : owner.id);
        await db.flush();
      } },
      { label: 'trip delete', run: async () => {
        const current = db.findTrip('invariant-trip');
        if (current) db.deleteTrip(current.userId, current.id);
        await db.flush();
      } },
      { label: 'favorites set/dedup', run: async () => {
        db.setFavorites(owner.id, ['invariant-place', 'invariant-place']);
        assert.deepEqual(db.listFavorites(owner.id), ['invariant-place']);
        await db.flush();
      } },
      { label: 'destination save', run: async () => {
        db.saveDestination({ id: 'invariant-place', name: 'Invariant', published: true });
        await db.flush();
      } },
      { label: 'destination delete', run: async () => {
        db.deleteDestination('invariant-place');
        assert.equal(db.listFavorites(owner.id).includes('invariant-place'), false);
        await db.flush();
      } },
      { label: 'settings update', run: async () => {
        db.load().settings.invariantFlag = !db.load().settings.invariantFlag;
        db.scheduleSave(); await db.flush();
      } },
      { label: 'revoke', run: async () => { db.revokeToken('invariant-jti', 4102444800); await db.flush(); } },
    ],
    invariants: { 'memory equals SQL readAll': async () => {
      assert.deepEqual(canonical(await world.readAll()), canonical(db.load()));
      return true;
    } },
  });
  assert.deepEqual(result.violations, {});
});

test('store: user deletion cascades, settings and insertion order survive restart', async (t) => {
  const world = await workspace(t);
  const users = ['z', 'a', 'm'].map((name) => db.createUser({ account: `${name}@example.test` }));
  for (const [index, id] of ['z-trip', 'a-trip', 'm-trip'].entries()) db.insertTrip(trip(id, users[index].id));
  for (const id of ['z-place', 'a-place', 'm-place']) db.saveDestination({ id, name: id });
  db.setFavorites(users[1].id, ['z-place']);
  db.load().settings.invariantRoundTrip = { text: '\u0000汉字', array: [1, false, null] };
  db.scheduleSave();
  await db.flush();
  users[0].nickname = 'updated without reinsert'; db.saveUser(users[0]);
  db.findTrip('z-trip').title = 'updated without reinsert'; db.saveTrip(db.findTrip('z-trip'));
  await db.flush();
  const before = world.snapshot();
  await db.close(); await db.init();
  assert.deepEqual(db.listUsers().map((user) => user.id), before.users.map((user) => user.id));
  assert.deepEqual(db.listAllTrips().map((item) => item.id), ['z-trip', 'a-trip', 'm-trip']);
  assert.deepEqual(db.listDestinations({ includeDrafts: true }).map((item) => item.id), before.destinations.map((item) => item.id));
  assert.deepEqual(db.load().settings.invariantRoundTrip, before.settings.invariantRoundTrip);
  db.deleteUser(users[1].id);
  await db.flush(); await db.close(); await db.init();
  assert.equal(db.findTrip('a-trip'), null);
  assert.equal(db.findUserById(users[1].id), null);
  assert.equal(Object.hasOwn(db.load().favorites, users[1].id), false);
  assert.deepEqual(canonical(await world.readAll()), canonical(db.load()));
});

test('CE-DELETE-OWNER: rejected repository deletion cannot delete another owner SQL row', async (t) => {
  const world = await workspace(t);
  const owner = db.createUser({ account: 'one@example.test' });
  const other = db.createUser({ account: 'two@example.test' });
  db.insertTrip(trip('protected-trip', owner.id));
  await db.flush();
  assert.equal(db.deleteTrip(other.id, 'protected-trip'), false);
  assert.ok(db.getTrip(owner.id, 'protected-trip'));
  // TODO 内是真正的期望行为断言，不把损坏结果当作正确行为硬编码。
  await t.test('flush of a rejected delete preserves the owner row', {
    todo: 'CE-DELETE-OWNER: db.deleteTrip unconditionally marks a deletion; coordinator owns product fix',
  }, () => counterexample(t, 'CE-DELETE-OWNER', async () => {
    await db.flush();
    assert.deepEqual(canonical(await world.readAll()), canonical(db.load()));
  }));
});

test('store verify detects a mutation that was not marked dirty', async (t) => {
  const world = await workspace(t);
  const user = db.createUser({ account: 'verify@example.test' });
  await db.flush();
  user.nickname = 'not marked';
  await assert.rejects(db.flush(), { code: 'storage_inconsistent' });
  await db.reload(); await db.flush();
  assert.deepEqual(canonical(await world.readAll()), canonical(db.load()));
});

async function execute(url, sql) {
  if (url.startsWith('mysql:')) {
    const connection = await require('mysql2/promise').createConnection({ uri: url });
    try { return await connection.query(sql); } finally { await connection.end(); }
  }
  const client = new (require('pg').Client)({ connectionString: url });
  await client.connect();
  try { return await client.query(sql); } finally { await client.end(); }
}

async function api(server, method, path, body, token) {
  const response = await fetch(server.base + path, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

test('actual HTTP: terminal multi-collection commit failure returns 503 and no partial 2xx write', async (t) => {
  const server = await startServer();
  t.after(() => server.stop());
  const initial = /初始管理员账号 (\S+) 初始密码 ([A-Za-z0-9_-]{16,})/.exec(server.output());
  assert.ok(initial);
  const login = await api(server, 'POST', '/api/auth/login', { account: initial[1], password: initial[2] });
  assert.equal(login.status, 200);
  // admin create writes users + audit. events is deliberately absent: transaction must roll users back.
  await execute(server.database, 'DROP TABLE tw_events');
  const exit = once(server.child, 'exit');
  const failed = await api(server, 'POST', '/api/admin/users', {
    account: 'never-committed@example.test', nickname: 'Failed write', password: 'secret-123',
  }, login.body.access_token);
  assert.equal(failed.status, 503);
  assert.equal(failed.body.error, 'storage_unavailable');
  let timer;
  try {
    const [code] = await Promise.race([
      exit, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('fail-stop did not exit')), 15000); }),
    ]);
    assert.equal(code, 1);
  } finally { clearTimeout(timer); }
  const dialect = server.database.startsWith('mysql:') ? 'mysql' : 'postgres';
  const { MIGRATIONS } = require('../../src/store/schema');
  for (const sql of MIGRATIONS[0][dialect].filter((sql) => /\btw_events\b/.test(sql))) await execute(server.database, sql);
  const stored = openStore(server.database);
  await stored.connect({ timeoutMs: 10000, retryMs: 200 });
  try {
    const data = await stored.readAll();
    assert.equal(data.users.some((user) => user.account === 'never-committed@example.test'), false);
    assert.equal(data.users.some((user) => user.account === initial[1]), true);
  } finally { await stored.close(); }
  evidence(t, 'HTTP fail-stop', { status: failed.status, exit: 1, partialUser: false });
});
