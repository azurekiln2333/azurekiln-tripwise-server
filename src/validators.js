'use strict';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PHONE_RE = /^1[3-9]\d{9}$/;
// \u0000-\u001f 与 \u007f：控制字符既不能进日志，也会让数据库提交失败（fail-stop 会停进程）。
const CONTROL_RE = /[\u0000-\u001f\u007f]/;
// tw_users.account 是 VARCHAR(191)；存进库的是 toLowerCase() 之后的值，上限 120 个码点。
const MAX_ACCOUNT = 120;
const MAX_NICKNAME = 20;

/**
 * 账号校验必须针对**要写入数据库的那个值**。
 *
 * createUser 存的是 trim().toLowerCase()：'İ'（U+0130）转小写会变成两个码点，
 * 按原串量长度会放过超长账号（115 个 'İ' + '@a.bc' 是 120，落库却是 235）。
 * 同理，孤立代理项在 UTF-8 编码时被替换成 U+FFFD，两个不同账号会撞同一个唯一索引，
 * 必须在这里就拒掉（isWellFormed 自 Node 20 起可用）。
 */
function accountKey(account) {
  return String(account == null ? '' : account).trim().toLowerCase();
}

function validateAccount(account) {
  const key = accountKey(account);
  if (!key) return '请输入账号';
  if ([...key].length > MAX_ACCOUNT) return `账号不能超过 ${MAX_ACCOUNT} 个字符`;
  if (CONTROL_RE.test(key)) return '账号不能包含控制字符';
  if (!key.isWellFormed()) return '账号包含无法保存的字符';
  if (!PHONE_RE.test(key) && !EMAIL_RE.test(key)) return '请输入正确的手机号或邮箱';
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

/** 派生账号（sso:… / huawei:…）：去掉控制字符、去掉孤立代理项并保证总长受限。 */
function sanitizeAccount(prefix, raw, maximum = MAX_ACCOUNT) {
  const cleaned = String(raw == null ? '' : raw)
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .toWellFormed();
  const room = Math.max(0, maximum - String(prefix).length);
  return `${prefix}${[...cleaned].slice(0, room).join('')}`;
}

module.exports = {
  validateAccount, validateNickname, validatePassword, sanitizeAccount, accountKey,
  MAX_ACCOUNT, MAX_NICKNAME, CONTROL_RE,
};
