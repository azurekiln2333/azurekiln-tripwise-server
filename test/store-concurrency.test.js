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

  // 第一次提交挂住：模拟“写事务进行中”。
  // 只能在 write 真正开始时放行 gate，所以用拦截器把 flush 的写事务卡在数据库前。
  const gate = { resolve: null, promise: null };
  gate.promise = new Promise((resolve) => { gate.resolve = resolve; });
  let pendingGate = false;
  const restore = db.__wrapAdapterForTests((realWrite) => async (changes) => {
    if (pendingGate) {
      pendingGate = false;
      await gate.promise;
    }
    return realWrite(changes);
  });
  t.after(restore);

  db.createUser({ account: 'first@example.com', nickname: '第一个' });
  pendingGate = true;
  const inFlight = db.flush();
  // 提交还在等数据库时，另一个请求标记了新的记录，它属于下一次提交。
  // 直接调 mark 路径（createUser）避免依赖事件循环时序。
  await new Promise((resolve) => setImmediate(resolve));
  db.createUser({ account: 'second@example.com', nickname: '第二个' });
  assert.equal(db.isDirty(), true, 'the newly marked record is dirty while the write is in flight');
  gate.resolve();
  await inFlight;

  // 修复前这里 dirty.clear() 会把 second 一起丢掉：它永远不落库，但请求已收到 200。
  assert.equal(db.isDirty(), true, 'a record marked during the write must survive that write');
  await db.flush();
  assert.equal(db.isDirty(), false);
  await db.close();

  const stored = await readAll(database.url);
  assert.deepEqual(stored.users.map((user) => user.account).sort(), ['first@example.com', 'second@example.com']);
});
