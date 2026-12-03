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
  const now = Math.max(Date.now(), Date.parse(user.tokensValidAfter) || 0) / 1000;
  const base = {
    iss: config.jwtIssuer, sub: user.id, account: user.account,
    session: user.tokensValidAfter || null,
  };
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
  return { id: user.id, account: user.account, nickname: user.nickname, source: user.source, role: user.role || 'user' };
}

/** Bearer 令牌校验,成功返回统一形如 {sub, account, nickname, source} 的身份。 */
async function authenticate(request) {
  const header = request.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) return null;
  const token = match[1].trim();

  const local = jwt.verify(token, config.jwtSecret, config.jwtIssuer, { ignoreExpiration: true });
  if (local) {
    if ((typeof local.exp === 'number' && local.exp <= Math.floor(Date.now() / 1000)) ||
      local.typ !== 'access' || (local.jti && db.isRevoked(local.jti))) return null;
    const user = db.findUserById(local.sub);
    if (!user || user.disabled || !tokenIsCurrent(local, user)) return null;
    return { sub: user.id, account: user.account, nickname: user.nickname, source: user.source, role: user.role || 'user', user };
  }

  if (oauth2.gatewayEnabled()) {
    const payload = await oauth2.introspect(token);
    if (!payload) return null;
    const user = gatewayUser(payload);
    if (user && (user.disabled || !tokenIsCurrent(payload, user, false))) return null;
    if (user && !gatewayAccessAllowed(token, payload, user)) return null;
    return {
      sub: payload.sub,
      account: user ? user.account : (payload.username || payload.sub),
      nickname: user ? user.nickname : (payload.nickname || payload.username || '用户'),
      source: 'gateway',
      role: user ? (user.role || 'user') : 'user',
      user,
    };
  }

  return null;
}

function gatewayUser(payload) {
  const user = db.findUserByAccount(payload.username || payload.sub) || db.findUserByOwnerId(payload.sub);
  if (user && !user.gatewaySub && typeof payload.sub === 'string' && payload.sub) {
    user.gatewaySub = payload.sub;
    db.saveUser(user);
  }
  return user;
}

function tokenIsCurrent(payload, user, local = true) {
  if (!user.tokensValidAfter) return true;
  const cutoff = Date.parse(user.tokensValidAfter);
  // 会话标记补足 JWT 秒级 iat 的精度，重置同毫秒内也不能复用旧令牌。
  if (local && payload.session !== user.tokensValidAfter) return false;
  return typeof payload.iat === 'number' && payload.iat * 1000 >= cutoff;
}

function invalidateSessions(user) {
  user.tokensValidAfter = new Date(Math.max(Date.now(), (Date.parse(user.tokensValidAfter) || 0) + 1)).toISOString();
  db.saveUser(user);
}

/**
 * 网关 access 是否可用（父 design §13 C2）。
 * 用户存在重置/停用版本时，只接受与该版本匹配的登记会话，避免上游在服务外换出的旧 refresh 拿到新 iat 绕过本地吊销。
 * 尚无版本的旧用户继续放行（兼容），并在后续 refresh 中登记。
 */
function gatewayAccessAllowed(token, payload, user) {
  if (!user.tokensValidAfter) return true;
  const entry = db.findGatewaySession(token);
  return !!entry && entry.status === 'active' && entry.version === user.tokensValidAfter;
}

/**
 * 网关 refresh 是否可用。未登记且用户已有重置版本时必须拒绝；否则允许并在刷新后由调用方登记新会话。
 */
function gatewayRefreshAllowed(token, user) {
  const entry = db.findGatewaySession(token);
  if (!entry) return !user.tokensValidAfter;
  if (entry.status !== 'active') return false;
  return !user.tokensValidAfter || entry.version === user.tokensValidAfter;
}

/** 登记网关 access/refresh 会话（db 层包 SHA-256，不存明文）。 */
function registerGatewaySession({ token, tokenType, userId, expiresAt = null }) {
  return db.recordGatewaySession({ token, tokenType, userId, version: db.findUserById(userId)?.tokensValidAfter || null, expiresAt });
}

function recordLogin(user) {
  if (config.adminAccounts.includes(user.account)) user.role = 'admin';
  user.lastLoginAt = new Date().toISOString();
  db.saveUser(user);
}

function isAdmin(user) { return !!user && !user.disabled && user.role === 'admin'; }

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

function requireAdmin(handler) {
  return requireAuth(async (ctx) => {
    if (!isAdmin(ctx.auth.user)) {
      return ctx.json(403, { error: 'forbidden', error_description: '需要管理员权限' });
    }
    return handler(ctx);
  });
}

module.exports = {
  issueLocalTokens, publicUser, authenticate, requireAuth, requireAdmin, isAdmin,
  tokenIsCurrent, invalidateSessions, recordLogin, gatewayUser,
  gatewayAccessAllowed, gatewayRefreshAllowed, registerGatewaySession,
};
