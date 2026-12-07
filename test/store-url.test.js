'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const { dialectOf, openStore } = require('../src/store');
const { StoreConfigError } = require('../src/store/errors');
const { TABLES, rowOf } = require('../src/store/rows');

// 本文件不需要数据库：只验证方言选择与纯映射，保证本地可跑、CI 两方言都通过。

test('dialectOf 识别 PostgreSQL 与 MySQL 连接串', () => {
  assert.equal(dialectOf('postgres://u:p@localhost:5432/tripwise'), 'postgres');
  assert.equal(dialectOf('postgresql://u:p@localhost/tripwise'), 'postgres');
  assert.equal(dialectOf('mysql://u:p@localhost:3306/tripwise'), 'mysql');
  assert.equal(dialectOf('  mysql://u:p@127.0.0.1/tripwise  '), 'mysql');
});

test('dialectOf 缺省或非法时抛出 StoreConfigError', () => {
  for (const value of ['', '   ', undefined, null]) {
    assert.throws(() => dialectOf(value), (err) => err instanceof StoreConfigError && /DATABASE_URL/.test(err.message));
  }
  assert.throws(() => dialectOf('not a url'), (err) => err instanceof StoreConfigError);
  assert.throws(() => dialectOf('http://localhost/db'), (err) => err instanceof StoreConfigError && /http/.test(err.message));
});

test('openStore 返回对应方言的适配器（不建立连接）', () => {
  const pg = openStore('postgres://u:p@localhost/tripwise');
  assert.equal(pg.dialect, 'postgres');
  const my = openStore('mysql://u:p@localhost/tripwise');
  assert.equal(my.dialect, 'mysql');
  return pg.close().then(() => my.close());
});

test('rowOf 把域记录映射为列值', () => {
  assert.deepEqual(rowOf('users', { id: 'u1', account: 'A', updatedAt: '1970-01-01T00:00:01.000Z' }),
    ['u1', 'A', JSON.stringify({ id: 'u1', account: 'A', updatedAt: '1970-01-01T00:00:01.000Z' }), 1000]);
  assert.deepEqual(rowOf('favorites', { userId: 'u1', ids: ['d1', 'd1', 'd2'] }), ['u1', '["d1","d1","d2"]']);
  assert.deepEqual(rowOf('revoked', { jti: 'j1', exp: 123.9 }), ['j1', 123]);
  assert.deepEqual(Object.keys(TABLES).sort(),
    ['destinations', 'events', 'favorites', 'revoked', 'settings', 'trips', 'users']);
});
