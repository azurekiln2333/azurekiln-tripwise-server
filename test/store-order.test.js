'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { databaseOrSkip, bailWithoutDatabase, createDatabase } = require('./helpers/db');

if (bailWithoutDatabase()) return;

/**
 * 全量载入的顺序就是列表顺序（目的地目录、用户、行程），必须等于插入顺序。
 * PostgreSQL 更新一行会把新版本放到堆尾：不按 seq 排序时，管理员改过的目的地重启后跑到最后；
 * MySQL 不排序则按主键字典序返回。
 */
test('updates keep load order and re-inserted records go last on both dialects', async (t) => {
  if (!databaseOrSkip(t)) return;
  const database = await createDatabase();
  t.after(() => database.drop().catch(() => {}));
  const { openStore } = require('../src/store');
  const store = openStore(database.url);
  await store.connect({ timeoutMs: 10000, retryMs: 200 });
  try {
    await store.migrate();
    const set = (records) => ({ set: records, del: [] });
    // id 故意不按字典序插入：只有按插入序号读才能得到这个顺序。
    await store.write({
      users: set(['u-c', 'u-a', 'u-b'].map((id) => ({ id, account: `${id}@example.com` }))),
      trips: set(['t-c', 't-a', 't-b'].map((id) => ({ id, userId: 'u-c' }))),
      destinations: set(['kyoto', 'dali', 'lijiang'].map((id) => ({ id, name: id }))),
    });
    await store.write({
      users: set([{ id: 'u-c', account: 'u-c@example.com', nickname: '改过' }]),
      trips: set([{ id: 't-c', userId: 'u-c', title: '改过' }]),
      destinations: set([{ id: 'kyoto', name: '京都' }]),
    });
    let data = await store.readAll();
    assert.deepEqual(data.users.map((item) => item.id), ['u-c', 'u-a', 'u-b']);
    assert.deepEqual(data.trips.map((item) => item.id), ['t-c', 't-a', 't-b']);
    assert.deepEqual(data.destinations.map((item) => item.id), ['kyoto', 'dali', 'lijiang']);
    assert.equal(data.destinations[0].name, '京都');

    // 删除后重新加入的记录排到最后，和内存里 push 的位置一致。
    await store.write({ destinations: { set: [], del: ['dali'] } });
    await store.write({ destinations: set([{ id: 'dali', name: '大理' }]) });
    data = await store.readAll();
    assert.deepEqual(data.destinations.map((item) => item.id), ['kyoto', 'lijiang', 'dali']);

    // 事件新的在前；同一毫秒的事件按插入倒序（内存里 addEvent 是 unshift）。
    const at = '2030-01-01T00:00:00.000Z';
    await store.write({ events: set([{ id: 'e-b', at }, { id: 'e-a', at }]) });
    await store.write({ events: set([{ id: 'e-c', at }, { id: 'e-old', at: '2029-01-01T00:00:00.000Z' }]) });
    data = await store.readAll();
    assert.deepEqual(data.events.map((item) => item.id), ['e-c', 'e-a', 'e-b', 'e-old']);
  } finally {
    await store.close();
  }
});
