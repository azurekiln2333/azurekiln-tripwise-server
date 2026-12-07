'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./helpers/server');
const { databaseOrSkip, bailWithoutDatabase, createDatabase } = require('./helpers/db');

if (bailWithoutDatabase()) return;

/** 旁路读回整库：必须在进程内 db.close() 之后调用（实例锁是互斥的）。 */
async function readAll(url) {
  const { openStore } = require('../src/store');
  const store = openStore(url);
  try {
    await store.connect({ timeoutMs: 10000, retryMs: 200 });
    return await store.readAll();
  } finally {
    await store.close();
  }
}

/** 用已连接的适配器注入写失败（不另开连接，否则会撞自己的实例锁）。 */
// 保留为局部工具：这个文件里的两个进程内用例直接调用 __wrapAdapterForTests。
async function api(server, method, pathname, body, token) {
  const response = await fetch(server.base + pathname, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json().catch(() => ({})) };
}

/** 用一条独立连接执行若干语句（不经过 src/store，也就不碰实例锁与迁移版本）。 */
async function execute(database, statements) {
  if (database.url.startsWith('mysql')) {
    const mysql = require('mysql2/promise');
    const connection = await mysql.createConnection(database.url);
    try {
      for (const sql of statements) await connection.query(sql);
    } finally {
      await connection.end();
    }
    return;
  }
  const { Client } = require('pg');
  const client = new Client({ connectionString: database.url });
  await client.connect();
  try {
    for (const sql of statements) await client.query(sql);
  } finally {
    await client.end();
  }
}

/**
 * 把被 DROP 的 tw_trips 建回来，只为让 readAll 能跑完。
 * 不能用 store.migrate()：schema_version 已经是最新，迁移会整步跳过。
 */
async function restoreTrips(database) {
  const { MIGRATIONS } = require('../src/store/schema');
  const dialect = database.url.startsWith('mysql') ? 'mysql' : 'postgres';
  await execute(database, MIGRATIONS[0][dialect].filter((sql) => /\btw_trips\b/.test(sql)));
}

/** 让 trip 写入必然失败（表不存在），启动与登录路径仍然可用；两种方言都支持。 */
async function dropTrips(database) {
  await execute(database, ['DROP TABLE tw_trips']);
}

test('a write that fails twice commits on the third attempt without stopping', async (t) => {
  if (!databaseOrSkip(t)) return;
  const database = await createDatabase();
  t.after(() => database.drop().catch(() => {}));
  process.env.DATABASE_URL = database.url;
  const db = require('../src/db');
  await db.init();
  t.after(() => db.close().catch(() => {}));

  let attempts = 0;
  const restore = db.__wrapAdapterForTests((realWrite) => async (changes) => {
    attempts += 1;
    if (attempts <= 2) throw new Error('transient write failure');
    return realWrite(changes);
  });

  db.createUser({ account: 'retry@example.com', nickname: '重试' });
  await db.flush();
  assert.equal(attempts, 3, 'two failures are retried, the third attempt commits');
  assert.equal(db.isFailed(), false);
  restore();
  await db.close();
  const stored = await readAll(database.url);
  assert.deepEqual(stored.users.map((user) => user.account), ['retry@example.com']);
});

test('a request whose commit keeps failing gets 503 and the process exits non-zero', async (t) => {
  if (!databaseOrSkip(t)) return;
  const database = await createDatabase();
  t.after(() => database.drop().catch(() => {}));
  const server = await startServer({ DATABASE_URL: database.url });
  t.after(() => server.stop());

  const created = await api(server, 'POST', '/api/auth/register', { account: 'first@example.com', nickname: '用户', password: '123456' });
  assert.equal(created.status, 201);
  const login = await api(server, 'POST', '/api/auth/login', { account: 'first@example.com', password: '123456' });
  const token = login.body.access_token;
  assert.ok(token, JSON.stringify(login.body));

  await dropTrips(database);
  const exit = new Promise((resolve) => server.child.once('exit', (code) => resolve(code)));
  const failed = await api(server, 'POST', '/api/trips', {
    title: 'x', destination: 'y', startDate: '2030-01-01', endDate: '2030-01-02',
  }, token);
  assert.equal(failed.status, 503);
  assert.equal(failed.body.error, 'storage_unavailable');

  const code = await Promise.race([exit, new Promise((resolve) => setTimeout(() => resolve('timeout'), 20000))]);
  assert.equal(code, 1, 'a fail-stop must exit non-zero so the supervisor restarts the process');
  assert.match(server.stderr() + server.output(), /数据库提交失败，进程退出以从数据库重新载入/);
});

test('after a fail-stop the failed write is absent and earlier writes are present', async (t) => {
  if (!databaseOrSkip(t)) return;
  const database = await createDatabase();
  t.after(() => database.drop().catch(() => {}));
  const server = await startServer({ DATABASE_URL: database.url });
  const created = await api(server, 'POST', '/api/auth/register', { account: 'keep@example.com', nickname: '用户', password: '123456' });
  assert.equal(created.status, 201);
  const login = await api(server, 'POST', '/api/auth/login', { account: 'keep@example.com', password: '123456' });
  const token = login.body.access_token;
  await dropTrips(database);

  const exit = new Promise((resolve) => server.child.once('exit', () => resolve(true)));
  const failed = await api(server, 'POST', '/api/trips', {
    title: '永远不会落库', destination: 'y', startDate: '2030-01-01', endDate: '2030-01-02',
  }, token);
  assert.equal(failed.status, 503);
  await Promise.race([exit, new Promise((resolve) => setTimeout(resolve, 20000))]);
  await server.stop();

  // tw_trips 被本用例删掉了，readAll 读不到；先把表建回来再断言其余数据。
  await restoreTrips(database);
  const stored = await readAll(database.url);
  // 首次启动建的初始管理员在前，注册成功（201）的账号在后。
  assert.deepEqual(stored.users.map((user) => user.account), ['admin@tripwise.local', 'keep@example.com'], 'the 201 register must persist');
  assert.deepEqual(stored.trips, [], 'the 503 trip must never reach the database');
});
