'use strict';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PHONE_RE = /^1[3-9]\d{9}$/;

function validateAccount(account) {
  const v = String(account || '').trim();
  if (!v) return '请输入账号';
  if (!PHONE_RE.test(v) && !EMAIL_RE.test(v)) return '请输入正确的手机号或邮箱';
  return null;
}

function validateNickname(nickname) {
  const v = String(nickname || '').trim();
  if (!v) return '请输入昵称';
  if (v.length > 20) return '昵称不能超过 20 个字';
  return null;
}

function validatePassword(password) {
  if (String(password || '').length < 6) return '密码至少 6 位';
  return null;
}

module.exports = { validateAccount, validateNickname, validatePassword };
