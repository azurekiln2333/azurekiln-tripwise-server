'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { validateAccount, validateNickname, sanitizeAccount, MAX_ACCOUNT } = require('../src/validators');

// 账号/昵称是写入 VARCHAR(191) 与 fail-stop 提交路径的第一道闸门，必须本地可测、不需要数据库。

test('validateAccount caps length so oversized emails cannot reach the unique index', () => {
  const local = 'a'.repeat(MAX_ACCOUNT - '@example.test'.length);
  assert.equal(validateAccount(`${local}@example.test`), null);
  assert.match(validateAccount(`${local}a@example.test`), /120/);
  // 超长但不是邮箱/手机号的输入也先被长度拦下，错误信息稳定。
  assert.match(validateAccount('x'.repeat(500)), /120/);
});

test('validateAccount rejects control characters including NUL and DEL', () => {
  for (const value of ['a\u0000b@example.test', 'a\u001fb@example.test', 'a\u007fb@example.test', 'a\tb@example.test']) {
    assert.match(validateAccount(value), /控制字符/);
  }
  assert.equal(validateAccount('ok@example.test'), null);
  assert.equal(validateAccount('13800138000'), null);
});

test('validateNickname rejects control characters and keeps the 20 character limit', () => {
  assert.equal(validateNickname('小游'), null);
  assert.match(validateNickname('小\u0000游'), /控制字符/);
  assert.match(validateNickname('x'.repeat(21)), /20/);
});

test('sanitizeAccount strips control characters and bounds the derived account', () => {
  assert.equal(sanitizeAccount('huawei:', 'a\u0000b'), 'huawei:ab');
  const long = sanitizeAccount('huawei:', 'x'.repeat(400));
  assert.ok(long.length <= MAX_ACCOUNT, `derived account length ${long.length}`);
  assert.ok(long.startsWith('huawei:'));
  assert.equal(sanitizeAccount('huawei:', '\uD800'), 'huawei:\uD800');
});
