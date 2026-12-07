'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  validateAccount, validateNickname, sanitizeAccount, accountKey, MAX_ACCOUNT,
} = require('../src/validators');

// 账号/昵称是写入 VARCHAR(191) 与 fail-stop 提交路径的第一道闸门，必须本地可测、不需要数据库。

test('validateAccount caps the length of the lowercased value that is actually stored', () => {
  const local = 'a'.repeat(MAX_ACCOUNT - '@example.test'.length);
  assert.equal(validateAccount(`${local}@example.test`), null);
  assert.match(validateAccount(`${local}a@example.test`), /120/);
  assert.match(validateAccount('x'.repeat(500)), /120/);
  // 'İ'（U+0130）转小写是两个码点：120 个原字符落库是 240，必须在提交前就拒掉。
  assert.match(validateAccount(`${'\u0130'.repeat(115)}@a.bc`), /120/);
  assert.equal(accountKey('  CAFÉ@Example.COM '), 'café@example.com');
});

test('validateAccount rejects control characters including NUL and DEL', () => {
  for (const value of ['a\u0000b@example.test', 'a\u001fb@example.test', 'a\u007fb@example.test', 'a\tb@example.test']) {
    assert.match(validateAccount(value), /控制字符/);
  }
  assert.equal(validateAccount('ok@example.test'), null);
  assert.equal(validateAccount('13800138000'), null);
});

test('validateAccount rejects lone surrogates so two accounts cannot collapse into one row', () => {
  // 'a\uD800@example.com' 编码成 UTF-8 后是 'a\uFFFD@example.com'，会和真正的 U+FFFD 账号撞唯一索引。
  assert.equal(validateAccount('a\uFFFD@example.com'), null);
  assert.match(validateAccount('a\uD800@example.com'), /无法保存/);
  assert.match(validateAccount('a@example.com\uDC00'), /无法保存/);
  // 合法的代理对（emoji）不受影响。
  assert.equal(validateAccount('a😀@example.com'), null);
});

test('validateNickname rejects control characters and keeps the 20 character limit', () => {
  assert.equal(validateNickname('小游'), null);
  assert.match(validateNickname('小\u0000游'), /控制字符/);
  assert.match(validateNickname('x'.repeat(21)), /20/);
});

test('sanitizeAccount strips control characters and lone surrogates and bounds the result', () => {
  assert.equal(sanitizeAccount('huawei:', 'a\u0000b'), 'huawei:ab');
  assert.equal(sanitizeAccount('huawei:', 'a\uD800b'), 'huawei:a\uFFFDb');
  const long = sanitizeAccount('huawei:', 'x'.repeat(400));
  assert.ok([...long].length <= MAX_ACCOUNT, `derived account length ${[...long].length}`);
  assert.ok(long.startsWith('huawei:'));
});
