'use strict';

const crypto = require('crypto');
const config = require('./config');
const jwt = require('./jwt');
const db = require('./db');
const oauth2 = require('./oauth2');

/**
 * 令牌签发/校验与 auth 中间件。
 * local 模式:HS256 JWT(access + refresh),jti 可吊销。
 * gateway 模式:访问令牌来自网关,通过 RFC 7662 自省校验,sub 即网关用户标识。
 */

function issueLocalTokens(user) {
  const now = Math.floor(Date.now() / 1000);
  const base = { iss: config.jwtIssuer, sub: user.id, account: user.account };
  const jti = crypto.randomUUID();
  const accessToken = jwt.sign({
    ...base,
    jti,
    typ: 'access',
    iat: now,
    exp: now + config.accessTokenTtlSeconds,
  }, config.jwtSecret, config.jwtIssuer);
  const refreshToken = jwt.sign({
    ...base,
    jti: crypto.randomUUID(),
    typ: 'refresh',
    iat: now,
    exp: now + config.refreshTokenTtlSeconds,
  }, config.jwtSecret, config.jwtIssuer);
  return {
    access_token: accessToken,
    refresh_token: refreshToken,
    token_type: 'Bearer',
    expires_in: config.accessTokenTtlSeconds,
  };
}

function publicUser(user) {
  return { id: user.id, account: user.account, nickname: user.nickname, source: user.source };
}

/** Bearer 令牌校验,成功返回统一形如 {sub, account, nickname, source} 的身份。 */
async function authenticate(request) {
  const header = request.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) return null;
  const token = match[1].trim();

  if (oauth2.gatewayEnabled()) {
    const payload = await oauth2.introspect(token);
    if (!payload) return null;
    const user = db.findUserByAccount(payload.username || payload.sub) ||
      db.findUserById(payload.sub);
    return {
      sub: payload.sub,
      account: user ? user.account : (payload.username || payload.sub),
      nickname: user ? user.nickname : (payload.nickname || payload.username || '用户'),
      source: 'gateway',
      user,
    };
  }

  const payload = jwt.verify(token, config.jwtSecret, config.jwtIssuer);
  if (!payload || payload.typ !== 'access') return null;
  if (payload.jti && db.isRevoked(payload.jti)) return null;
  const user = db.findUserById(payload.sub);
  if (!user) return null;
  return { sub: user.id, account: user.account, nickname: user.nickname, source: 'local', user };
}

/** 路由中间件:未认证返回 401,通过后挂 ctx.auth。 */
function requireAuth(handler) {
  return async (ctx) => {
    const auth = await authenticate(ctx.req);
    if (!auth) {
      ctx.json(401, { error: 'invalid_token', error_description: '缺少或无效的访问令牌' });
      return;
    }
    ctx.auth = auth;
    await handler(ctx);
  };
}

module.exports = { issueLocalTokens, publicUser, authenticate, requireAuth };
