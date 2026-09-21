'use strict';

const crypto = require('crypto');

/**
 * 口令哈希:scrypt + 随机盐(node:crypto 内置)。
 * local 模式存储格式: scrypt$<saltHex>$<hashHex>
 */

const KEYLEN = 32;
const COST = 16384; // N

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, KEYLEN, { N: COST });
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  if (typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  try {
    const salt = Buffer.from(parts[1], 'hex');
    const expected = Buffer.from(parts[2], 'hex');
    const actual = crypto.scryptSync(String(password), salt, expected.length, { N: COST });
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch (_) {
    return false;
  }
}

module.exports = { hashPassword, verifyPassword };
