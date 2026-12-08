'use strict';

const crypto = require('crypto');
const { promisify } = require('util');

/**
 * 口令哈希:scrypt + 随机盐(node:crypto 内置)。
 * local 模式存储格式: scrypt$<saltHex>$<hashHex>
 *
 * 用异步 crypto.scrypt(走 libuv 线程池),避免同步 scrypt 阻塞事件循环导致
 * 登录风暴期间其它接口整体卡顿。参数与同步版完全一致(N=16384、keylen=32、
 * 盐 16 字节),旧哈希照常可验证。
 */

const KEYLEN = 32;
const COST = 16384; // N
const SALT_BYTES = 16;

const scrypt = promisify(crypto.scrypt);

async function hashPassword(password) {
  const salt = crypto.randomBytes(SALT_BYTES);
  const hash = await scrypt(String(password), salt, KEYLEN, { N: COST });
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

async function verifyPassword(password, stored) {
  if (typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const saltHex = parts[1];
  const hashHex = parts[2];
  // 存储格式固定为 16 字节盐、32 字节密钥；拒绝空/截断 hex，避免零长度比较返回 true。
  if (!/^[0-9a-f]{32}$/i.test(saltHex) || !/^[0-9a-f]{64}$/i.test(hashHex)) return false;
  try {
    const salt = Buffer.from(saltHex, 'hex');
    const expected = Buffer.from(hashHex, 'hex');
    const actual = await scrypt(String(password), salt, KEYLEN, { N: COST });
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch (_) {
    return false;
  }
}

module.exports = { hashPassword, verifyPassword };
