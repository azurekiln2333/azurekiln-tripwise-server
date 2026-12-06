'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  batches, MAX_ROWS_PER_STATEMENT, MAX_BYTES_PER_STATEMENT,
} = require('../src/store/batches');

// 单条语句的行数与字节上限：PostgreSQL 65535 个绑定参数、MySQL max_allowed_packet。

test('one batch never exceeds the row limit', () => {
  const records = Array.from({ length: 1201 }, (unused, index) => `row-${index}`);
  const result = batches(records);
  assert.deepEqual(result.map((batch) => batch.length), [500, 500, 201]);
  assert.equal(result.flat().length, records.length);
});

test('a batch breaks early when the documents reach the byte budget', () => {
  // 每行 3 MB：单批最多一行，因为两行就超过 4 MB。
  const sizeOf = () => 3 * 1024 * 1024;
  const result = batches(['a', 'b', 'c'], { sizeOf });
  assert.deepEqual(result, [['a'], ['b'], ['c']]);
  for (const batch of result) {
    assert.ok(batch.reduce((sum) => sum + sizeOf(), 0) <= MAX_BYTES_PER_STATEMENT);
  }
});

test('a single oversized row still gets its own batch instead of being dropped', () => {
  const huge = 'x'.repeat(MAX_BYTES_PER_STATEMENT + 1);
  const result = batches([huge, 'small'], { sizeOf: (value) => value.length });
  assert.deepEqual(result, [[huge], ['small']]);
});

test('empty and small inputs are passed through unchanged', () => {
  assert.deepEqual(batches([]), []);
  assert.deepEqual(batches(undefined), []);
  assert.deepEqual(batches(['a', 'b']), [['a', 'b']]);
  assert.equal(MAX_ROWS_PER_STATEMENT, 500);
});

test('a flush of 20000 users and their deletion succeeds on this dialect', async (t) => {
  const { databaseOrSkip, createDatabase } = require('./helpers/db');
  // 本文件大部分用例不需要数据库，所以不能在模块顶层 bail；这条自己跳过。
  if (!databaseOrSkip(t)) return;
  const database = await createDatabase();
  t.after(() => database.drop().catch(() => {}));
  const { openStore } = require('../src/store');
  const store = openStore(database.url);
  try {
    await store.connect({ timeoutMs: 20000, retryMs: 200 });
    await store.migrate();
    const now = new Date().toISOString();
    const users = Array.from({ length: 20000 }, (unused, index) => ({
      id: `bulk-${index}`, account: `bulk-${index}@example.com`, nickname: '批量', createdAt: now, updatedAt: now,
    }));
    await store.write({ users: { set: users, del: [] } });
    assert.equal((await store.readAll()).users.length, 20000);
    // 同样分批删除。
    await store.write({ users: { set: [], del: users.map((user) => user.id) } });
    assert.equal((await store.readAll()).users.length, 0);
  } finally {
    await store.close();
  }
});
