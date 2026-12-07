'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { databaseOrSkip, bailWithoutDatabase, createDatabase } = require('./helpers/db');

if (bailWithoutDatabase()) return;

/** 旁路读回整库：必须在进程内的 db.close() 之后调用（实例锁是互斥的）。 */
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
  // 包装**正在使用**的适配器：再 openStore + lock 会撞上自己的实例锁。
  const restore = db.__wrapAdapterForTests((realWrite) => async (changes) => {
    writes += 1;
    if (writes === stallAt) await gate;
    return realWrite(changes);
  });
  t.after(restore);

  // 第一次提交挂住：模拟“写事务进行中”。stallAt 必须在标记之前设好，
  // 否则首次 flush（初始设置）早就把计数用掉了。
  stallAt = writes + 1;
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
