'use strict';

const crypto = require('node:crypto');
const { sanitizeAccount, MAX_ACCOUNT } = require('./validators');

/**
 * 账号分配。规则与 sso-users 一致：先试干净的基础账号，被占用就加 -2、-3…
 *
 * 为什么不能只用 `<prefix><上游 id>`：createUser 会把账号转成小写，两个只差大小写的
 * 上游 id 会得到同一个账号，提交时撞 tw_users.account 唯一索引并触发 fail-stop。
 * 上游 id 不是「安全字符 + 长度受限」时改用 sha256 派生，避免奇怪字符进账号。
 *
 * @param {string} prefix 例如 'huawei:'
 * @param {string} upstreamId 上游稳定 id
 * @param {(candidate: string) => boolean} taken 该账号是否已被占用
 */
function allocateUpstreamAccount(prefix, upstreamId, taken) {
  const raw = String(upstreamId == null ? '' : upstreamId);
  const stem = /^[A-Za-z0-9._-]{1,100}$/.test(raw)
    ? sanitizeAccount(prefix, raw.toLowerCase())
    : `${prefix}${crypto.createHash('sha256').update(raw).digest('hex').slice(0, 32)}`;
  const candidate = sanitizeAccount('', stem.toLowerCase(), MAX_ACCOUNT);
  if (!taken(candidate)) return candidate;
  const room = MAX_ACCOUNT - 5;
  const truncated = [...candidate].slice(0, room).join('');
  for (let index = 2; index < 1000; index += 1) {
    const next = `${truncated}-${index}`;
    if (!taken(next)) return next;
  }
  throw new Error('无法分配华为账号');
}

module.exports = { allocateUpstreamAccount };
