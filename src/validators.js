'use strict';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PHONE_RE = /^1[3-9]\d{9}$/;
// \u0000-\u001f 与 \u007f：控制字符既不能进日志，也会让数据库提交失败（fail-stop 会停进程）。
const CONTROL_RE = /[\u0000-\u001f\u007f]/;
// tw_users.account 是 VARCHAR(191)；用户账号（含账号密码登录、SSO 与华为派生账号）上限 120。
const MAX_ACCOUNT = 120;
const MAX_NICKNAME = 20;

function validateAccount(account) {
  const v = String(account || '').trim();
  if (!v) return '请输入账号';
  if (v.length > MAX_ACCOUNT) return `账号不能超过 ${MAX_ACCOUNT} 个字符`;
  if (CONTROL_RE.test(v)) return '账号不能包含控制字符';
  if (!PHONE_RE.test(v) && !EMAIL_RE.test(v)) return '请输入正确的手机号或邮箱';
  return null;
}

function validateNickname(nickname) {
  const v = String(nickname || '').trim();
  if (!v) return '请输入昵称';
  if (v.length > MAX_NICKNAME) return `昵称不能超过 ${MAX_NICKNAME} 个字`;
  if (CONTROL_RE.test(v)) return '昵称不能包含控制字符';
  return null;
}

function validatePassword(password) {
  if (String(password || '').length < 6) return '密码至少 6 位';
  return null;
}

/** 派生账号（sso:… / huawei:…）：去掉控制字符并保证总长受限，避免写库失败。 */
function sanitizeAccount(prefix, raw, maximum = MAX_ACCOUNT) {
  const cleaned = String(raw || '').replace(/[\u0000-\u001f\u007f]/g, '');
  const room = Math.max(0, maximum - String(prefix).length);
  return `${prefix}${cleaned.slice(0, room)}`;
}

module.exports = {
  validateAccount, validateNickname, validatePassword, sanitizeAccount,
  MAX_ACCOUNT, MAX_NICKNAME, CONTROL_RE,
};
