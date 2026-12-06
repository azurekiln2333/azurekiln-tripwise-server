'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { databaseOrSkip, bailWithoutDatabase, createDatabase } = require('./helpers/db');

if (bailWithoutDatabase()) return;

/** 旁路读回整库（服务仍在运行时用）。 */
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

/** 让 db.js 用测试适配器（包装真实适配器，可注入延迟或失败）。 */
async function useTestAdapter(database, wrap) {
  const { openStore } = require('../src/store');
  const db = require('../src/db');
  const adapter = openStore(database.url);
  await adapter.connect({ timeoutMs: 10000, retryMs: 200 });
  await adapter.lock();
  await adapter.migrate();
  const realWrite = adapter.write.bind(adapter);
  adapter.write = wrap(realWrite);
  db.__setAdapterForTests(adapter);
  return adapter;
}

test('records marked dirty while a write is in flight stay dirty for the next flush', async (t) => {
  if (!databaseOrSkip(t)) return;
  const database = await createDatabase();
  t.after(() => database.drop().catch(() => {}));
  process.env.DATABASE_URL = database.url;
  const db = require('../src/db');
  await db.init();
  t.after(() => db.close().catch(() => {}));

  let gateResolve = null;
  const gate = new Promise((resolve) => { gateResolve = resolve; });
  let writes = 0;
  let stallAt = 0;
  await useTestAdapter(database, (realWrite) => async (changes) => {
    writes += 1;
    if (writes === stallAt) await gate;
    return realWrite(changes);
  });

  // 第一次提交挂住：模拟“写事务进行中”。
  stallAt = 1;
  db.createUser({ account: 'first@example.com', nickname: '第一个' });
  const inFlight = db.flush();
  // 提交还在等数据库时，另一个请求标记了新的记录，它属于下一次提交。
  db.createUser({ account: 'second@example.com', nickname: '第二个' });
  assert.equal(db.isDirty(), true, 'the newly marked record is dirty while the write is in flight');
  gateResolve();
  await inFlight;

  // 修复前这里 dirty.clear() 会把 second 一起丢掉：它永远不落库，但请求已收到 200。
  assert.equal(db.isDirty(), true, 'a record marked during the write must survive that write');
  await db.flush();
  assert.equal(db.isDirty(), false);
  await db.close();

  const stored = await readAll(database.url);
  assert.deepEqual(stored.users.map((user) => user.account).sort(), ['first@example.com', 'second@example.com']);
});
