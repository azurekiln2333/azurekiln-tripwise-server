'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { bailWithoutDatabase } = require('../helpers/db');
const { check, gen } = require('../helpers/prop');
const { replay } = require('./helpers');
const { rejectMutant } = require('./mutants');

if (bailWithoutDatabase()) return;

const mutant = (id, file, before, after) => ({ id, file, before, after });
const DIRTY_CLEAR = mutant('2fd3a75', 'src/db.js', '    written = true;\n        break;', '    written = true;\n        dirty.clear();\n        break;');
const DELETE_LAST = ['src/store/postgres.js', 'src/store/mysql.js'].map((file) => mutant('2917a6a', file,
  '        await remove(client, collection, change.del);\n        await upsert(client, collection, change.set);'
    .replaceAll('client', file.includes('mysql') ? 'connection' : 'client'),
  '        await upsert(client, collection, change.set);\n        await remove(client, collection, change.del);'
    .replaceAll('client', file.includes('mysql') ? 'connection' : 'client')));

async function dirtyRule(w, count) {
  let release;
  let entered;
  const gate = new Promise((resolve) => { release = resolve; });
  const observed = new Promise((resolve) => { entered = resolve; });
  const restore = w.db.__wrapAdapterForTests((write) => async (changes) => { entered(); await gate; return write(changes); });
  w.db.createUser({ account: 'before@example.test', nickname: 'before' });
  const pending = w.db.flush();
  try {
    await observed;
    for (let index = 0; index < count; index += 1) w.db.createUser({ account: `during-${index}@example.test`, nickname: 'during' });
  } finally { release(); }
  try { await pending; } finally { restore(); }
  assert.equal(w.db.isDirty(), true, 'marks made during write must survive the completed transaction');
  await w.db.flush();
  assert.equal((await w.read()).users.length, count + 1);
  await w.restart();
  assert.equal(w.db.listUsers().length, count + 1);
}

test('property: writes marked during a suspended commit reach the next transaction and restart', async () => {
  await check('dirty swap', gen.int(1, 5), (count) => replay({}, (w) => dirtyRule(w, count)), { runs: 3 });
  await rejectMutant('2fd3a75', () => replay({}, (w) => dirtyRule(w, 2), { verify: false, mutant: DIRTY_CLEAR }), /marks made during write/);
  console.log('mutant killed: 2fd3a75 dirty.clear after concurrent marks');
});

async function replacementRule(w) {
  for (const account of ['plain@example.test', 'é@example.test', 'e\u0301@example.test']) {
    const previous = w.db.createUser({ account, nickname: 'old' });
    await w.db.flush();
    w.db.deleteUser(previous.id);
    const next = w.db.createUser({ account, nickname: 'replacement' });
    await w.db.flush();
    const stored = (await w.read()).users.filter((user) => user.account === account);
    assert.deepEqual(stored.map((user) => user.id), [next.id]);
  }
}

test('property: deleting and recreating an account in one transaction never hits uniqueness', async () => {
  await replay({}, replacementRule);
  const dialect = process.env.TEST_DATABASE_URL.startsWith('mysql') ? 'mysql' : 'postgres';
  await rejectMutant('2917a6a', () => replay({}, replacementRule, { mutant: DELETE_LAST.find((entry) => entry.file.endsWith(`${dialect}.js`)) }),
    (error) => error.code === '23505' || error.code === 'ER_DUP_ENTRY' || error.code === 'ERR_ASSERTION' || error.code === 'storage_inconsistent');
  console.log('mutant killed: 2917a6a upsert before delete');
});

async function exactAccountsRule(w) {
  const accounts = ['a@example.test', 'á@example.test', 'a\u0301@example.test', 'A@example.test', 'a@example.test '];
  // 适配器层不做账号规范化：唯一索引必须和 JS === 一致，包含尾空格。
  const store = require('../../src/store').openStore(w.database.url);
  try {
    await store.connect();
    await store.write({ users: { set: accounts.map((account, index) => ({ id: `exact-${index}`, account })), del: [] } });
    assert.deepEqual((await store.readAll()).users.map((user) => user.account), accounts);
  } finally { await store.close(); }
}

test('property: SQL uniqueness preserves case, accent, normalization and trailing-space distinctions', async () => {
  await replay({}, exactAccountsRule, { verify: false });
  if (process.env.TEST_DATABASE_URL.startsWith('mysql')) {
    const change = mutant('c1380f5', 'src/store/schema.js',
      "const MIGRATIONS = [\n  { version: 1, postgres: POSTGRES, mysql: MYSQL },",
      "const MIGRATIONS = [\n  { version: 1, postgres: POSTGRES, mysql: MYSQL.map((sql) => sql.replaceAll('utf8mb4_0900_bin', 'utf8mb4_0900_ai_ci')) },");
    await rejectMutant('c1380f5', () => replay({}, exactAccountsRule, { verify: false, mutant: change }),
      (error) => error.code === 'ERR_ASSERTION' || error.code === 'ER_DUP_ENTRY');
    console.log('mutant killed: c1380f5 accent/case-insensitive mysql schema');
  }
});

async function documentRule(w, text) {
  const user = w.db.createUser({ account: 'doc@example.test', nickname: 'doc' });
  w.db.insertTrip({ id: 'doc-trip', userId: user.id, title: text, note: text });
  w.db.setFavorites(user.id, [text]);
  w.db.saveDestination({ id: 'doc-destination', name: text });
  w.db.load().settings.propDocument = { text };
  w.db.scheduleSave();
  w.db.addEvent({ actor: user, action: 'property', target: { type: 'test', id: 'doc', label: text }, detail: text });
  await w.db.flush();
  const data = await w.read();
  assert.equal(data.trips[0].note, text);
  assert.deepEqual(data.favorites[user.id], [text]);
  assert.equal(data.settings.propDocument.text, text);
  assert.equal(data.events[0].detail, text);
}

test('property: JSON document fields round trip arbitrary UTF-16 including NUL and lone surrogates', async () => {
  const strings = ['\0', '\uD800', '\uDC00', '中文😀\0\uD800', 'x'.repeat(70000)];
  for (const text of strings) await replay({}, (w) => documentRule(w, text));
  if (!process.env.TEST_DATABASE_URL.startsWith('mysql')) {
    const change = mutant('977bb19', 'src/store/schema.js', 'const POSTGRES = [', 'const POSTGRES = [');
    // 把最初的 doc TEXT 改回 jsonb；pg 的 jsonb 拒绝合法 JSON 里的 \u0000。
    change.before = 'const MYSQL = [';
    change.after = "for (let i = 0; i < POSTGRES.length; i += 1) POSTGRES[i] = POSTGRES[i].replace('doc TEXT', 'doc JSONB');\nconst MYSQL = [";
    await rejectMutant('977bb19', () => replay({}, (w) => documentRule(w, '\0'), { mutant: change }), { code: '22P05' });
    console.log('mutant killed: 977bb19 jsonb documents reject NUL');
  }
});

async function orderRule(w, ids) {
  for (const id of ids) {
    w.db.createUser({ account: `${id}@example.test`, nickname: id });
    w.db.insertTrip({ id, userId: 'owner', title: id });
    w.db.saveDestination({ id, name: id });
  }
  await w.db.flush();
  const first = w.db.listUsers()[0];
  first.nickname = 'updated';
  w.db.saveUser(first);
  const trip = w.db.findTrip(ids[0]);
  trip.title = 'updated';
  w.db.saveTrip(trip);
  w.db.saveDestination({ id: ids[0], name: 'updated' });
  await w.restart();
  assert.deepEqual(w.db.listUsers().map((user) => user.account), ids.map((id) => `${id}@example.test`));
  assert.deepEqual(w.db.listAllTrips().map((item) => item.id), ids);
  const before = w.db.load().destinations.filter((item) => ids.includes(item.id)).map((item) => item.id);
  assert.deepEqual(before, ids);
  w.db.deleteTrip('owner', ids[1]);
  w.db.deleteDestination(ids[1]);
  await w.db.flush();
  w.db.insertTrip({ id: ids[1], userId: 'owner' });
  w.db.saveDestination({ id: ids[1], name: 'reinserted' });
  await w.restart();
  assert.deepEqual(w.db.listAllTrips().map((item) => item.id), [ids[0], ...ids.slice(2), ids[1]]);
  assert.deepEqual(w.db.load().destinations.filter((item) => ids.includes(item.id)).map((item) => item.id), [ids[0], ...ids.slice(2), ids[1]]);
}

test('property: updates preserve insertion order and reinserted records move to the end', async () => {
  const ids = ['order-z', 'order-a', 'order-m'];
  await replay({}, (w) => orderRule(w, ids));
  const dialect = process.env.TEST_DATABASE_URL.startsWith('mysql') ? 'mysql' : 'postgres';
  const change = mutant('cb99d9b', `src/store/${dialect}.js`, 'SELECT doc FROM tw_trips ORDER BY seq', 'SELECT doc FROM tw_trips ORDER BY id');
  await rejectMutant('cb99d9b', () => replay({}, (w) => orderRule(w, ids), { mutant: change }), { code: 'ERR_ASSERTION' });
  console.log('mutant killed: cb99d9b primary-key order instead of insertion order');
});

async function pruneRule(w) {
  await w.db.close();
  const store = require('../../src/store').openStore(w.database.url);
  const events = Array.from({ length: 1003 }, (_, index) => ({ id: `event-${index}`, at: new Date(1800000000000 + index).toISOString() }));
  try {
    await store.connect();
    await store.write({ events: { set: events, del: [] } });
  } finally { await store.close(); }
  await w.db.init();
  assert.equal(w.db.load().events.length, 1000);
  assert.equal((await w.read()).events.length, 1000, 'startup pruning must delete dropped rows, not only trim memory');
}

test('property: startup event pruning persists the newest thousand and remains idempotent', async () => {
  await replay({}, pruneRule);
  const change = mutant('09c0e6c', 'src/db.js', '    state = normalize(await created.readAll());\n    migrate(state);',
    '    state = normalize(await created.readAll());\n    dirty.clear();\n    migrate(state);');
  await rejectMutant('09c0e6c', () => replay({}, pruneRule, { verify: false, mutant: change }), /startup pruning/);
  console.log('mutant killed: 09c0e6c clearing startup deletion marks');
});

test('property: restoring a wrapped writer is safe even after its database was closed', async () => {
  async function rule(w) {
    const restore = w.db.__wrapAdapterForTests((write) => (changes) => write(changes));
    await w.db.close();
    assert.doesNotThrow(restore);
    await w.db.init();
  }
  await replay({}, rule);
  const change = mutant('cd05242', 'src/db.js', '  return () => { target.write = realWrite; };', '  return () => { adapter.write = realWrite; };');
  await rejectMutant('cd05242', () => replay({}, rule, { mutant: change }), { code: 'ERR_ASSERTION' });
  console.log('mutant killed: cd05242 restoration dereferences closed singleton');
});
