'use strict';

const crypto = require('crypto');

/**
 * HS256 JWT 签发与校验(node:crypto,零依赖)。
 * local 模式使用;gateway 模式下访问令牌由网关签发,走 RFC 7662 自省。
 */

function b64url(buf) {
  return Buffer.from(buf).toString('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(str) {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  return Buffer.from(str.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
}

function sign(payload, secret, issuer) {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify(payload));
  const data = `${header}.${body}`;
  const sig = b64url(crypto.createHmac('sha256', secret).update(data).digest());
  return `${data}.${sig}`;
}

function verify(token, secret, issuer, { ignoreExpiration = false } = {}) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const data = `${parts[0]}.${parts[1]}`;
  const expected = b64url(crypto.createHmac('sha256', secret).update(data).digest());
  const got = parts[2];
  if (expected.length !== got.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(got))) return null;
  try {
    const payload = JSON.parse(b64urlDecode(parts[1]).toString('utf8'));
    if (payload.iss !== issuer) return null;
    if (!ignoreExpiration && typeof payload.exp === 'number' && payload.exp <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch (_) {
    return null;
  }
}

module.exports = { sign, verify };
