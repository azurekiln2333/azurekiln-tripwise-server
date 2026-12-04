'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { validateAccount, validateNickname, validatePassword } = require('../src/validators');

test('shared credential validators preserve account, nickname and password rules', () => {
  assert.equal(validateAccount('13800138000'), null);
  assert.equal(validateAccount(' User@example.com '), null);
  assert.equal(validateAccount('admin01'), '请输入正确的手机号或邮箱');
  assert.equal(validateAccount(''), '请输入账号');
  assert.equal(validateNickname('游'.repeat(20)), null);
  assert.equal(validateNickname('游'.repeat(21)), '昵称不能超过 20 个字');
  assert.equal(validateNickname(' '), '请输入昵称');
  assert.equal(validatePassword('123456'), null);
  assert.equal(validatePassword('12345'), '密码至少 6 位');
});
