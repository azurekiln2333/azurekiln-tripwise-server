'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { allocateUpstreamAccount } = require('../src/accounts');

// createUser 会把账号转小写；两个只差大小写的上游 id 必须落在不同账号上，
// 否则提交时撞 tw_users.account 唯一索引并触发 fail-stop。

const noneTaken = () => false;

test('upstream ids that differ only in case get different accounts', () => {
  const taken = new Set();
  const first = allocateUpstreamAccount('huawei:', 'AbC123', (candidate) => taken.has(candidate));
  taken.add(first);
  const second = allocateUpstreamAccount('huawei:', 'abc123', (candidate) => taken.has(candidate));
  assert.notEqual(first, second);
  assert.equal(first, 'huawei:abc123');
  assert.equal(second, 'huawei:abc123-2');
});

test('unsafe or oversized upstream ids are replaced by a hash of the original id', () => {
  const id = 'ü/weird id with spaces';
  const account = allocateUpstreamAccount('huawei:', id, noneTaken);
  const expected = crypto.createHash('sha256').update(id).digest('hex').slice(0, 32);
  assert.equal(account, `huawei:${expected}`);
  assert.match(account, /^huawei:[0-9a-f]{32}$/);
  assert.notEqual(allocateUpstreamAccount('huawei:', 'other id', noneTaken), account);
  // 同一上游 id 反复分配得到同一账号（重启后仍能找到这个用户）。
  assert.equal(allocateUpstreamAccount('huawei:', id, noneTaken), account);
});

test('allocated accounts stay inside the account length limit and keep counting on collisions', () => {
  const taken = new Set();
  const account = allocateUpstreamAccount('huawei:', 'x'.repeat(100), (candidate) => taken.has(candidate));
  assert.ok([...account].length <= 120, `${account.length} characters`);
  taken.add(account);
  const next = allocateUpstreamAccount('huawei:', 'x'.repeat(100), (candidate) => taken.has(candidate));
  assert.equal(next, `${account}-2`);
  assert.ok([...next].length <= 120, `${next.length} characters`);
});
