'use strict';

const crypto = require('crypto');
const config = require('./config');
const jwt = require('./jwt');
const db = require('./db');
const oauth2 = require('./oauth2');
const appSettings = require('./app-settings');

/**
 * 令牌签发/校验与 auth 中间件。
 * local 模式:HS256 JWT(access + refresh),jti 可吊销。
 * gateway 模式:访问令牌来自网关,通过 RFC 7662 自省校验,sub 即网关用户标识。
 */

function issueLocalTokens(user) {
  const ttl = appSettings.ttl();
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
    exp: now + ttl.accessTokenTtl,
  }, config.jwtSecret, config.jwtIssuer);
  const refreshToken = jwt.sign({
    ...base,
    jti: crypto.randomUUID(),
    typ: 'refresh',
    iat: now,
    exp: now + ttl.refreshTokenTtl,
  }, config.jwtSecret, config.jwtIssuer);
  return {
    access_token: accessToken,
    refresh_token: refreshToken,
    token_type: 'Bearer',
    expires_in: ttl.accessTokenTtl,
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
    if (user && user.disabled) return null;
    // 曾映射到本地用户（登记过会话，或该 sub 被记为 gatewaySub）但用户已不存在：必须拒绝，
    // 不得返回 user=null 的可用身份——下游按 payload.sub 查库会落到已删用户遗留的历史数据上。
    // 仅保留真正未注册过的旧网关用户兼容（迁移前签发、本地从未映射）。
    if (!user && gatewayIdentityOrphaned(token, payload)) return null;
    // 网关侧 iat 不可靠（可能缺省或来自另一签发方）：登记会话的版本是权威，不再用 iat 二次判定。
    if (user && !gatewayAccessAllowed(token, payload, user)) return null;    return {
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

/**
 * 该网关令牌是否属于「曾映射、现已无本地用户」的身份（父 design §13 C2 审查补充）。
 * 只有两种真实场景会走到这里（gatewayUser 已返回 null）：
 * 1. 这个令牌在本地登记过：登记行带 userId，用户删除后会成为孤儿；
 * 2. 同一上游 sub 仍有其它登记行（含已吊销），说明它曾映射到本地用户。
 * 其余（本地从未见过的旧令牌）保持兼容，返回 false。
 */
function gatewayIdentityOrphaned(token, payload) {
  const entry = db.findGatewaySession(token);
  if (entry && entry.userId !== undefined && entry.userId !== null) return true;
  const sub = typeof payload.sub === 'string' ? payload.sub : '';
  if (db.isGatewayTombstoned(payload.username, sub)) return true;
  return sub ? db.hasGatewaySessionsForSub(sub) : false;
}

/**
 * 该账号/sub 在墓碑之后是否重建过（父 design §13 C2 复查）。
 * 删除后管理员又重建同一 account 时，上游仍认删除前签发的令牌；这些令牌不得因为「又能映射到用户」而复活。
 * 只有真正早于墓碑存在且从未被回收的映射不受影响。
 */
function gatewayIdentityRecreated(user, payload) {
  if (!user) return false;
  const tombstone = db.findGatewayTombstone(payload.username, typeof payload.sub === 'string' ? payload.sub : '', user.account);
  if (!tombstone) return false;
  if (tombstone.userId && tombstone.userId === user.id) return false;
  const at = Date.parse(tombstone.at);
  const createdAt = Date.parse(user.createdAt);
  if (!Number.isFinite(at)) return false;
  return !Number.isFinite(createdAt) || createdAt >= at;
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
  // 重置/停用立即作废该用户已登记的网关会话，不等下一次请求比较版本。
  db.revokeGatewaySessionsForUser(user.id);
}

/**
 * 会话是否未过期。expiresAt 既可能是毫秒时间戳（本服务登记），也可能是 ISO 字符串（人工/迁移写入）。
 * 空值视为未设置到期，不在此处拦截。
 */
function sessionExpired(entry) {
  if (entry.expiresAt === null || entry.expiresAt === undefined || entry.expiresAt === '') return false;
  const expiresAt = typeof entry.expiresAt === 'number' ? entry.expiresAt : Date.parse(entry.expiresAt);
  if (!Number.isFinite(expiresAt)) return false;
  return expiresAt <= Date.now();
}

/**
 * 网关 access 是否可用（父 design §13 C2）。
 * 先看登记：已登记的 access 必须为同用户、status=active、未过期且版本与用户当前 tokensValidAfter 匹配，且不得已被作为 refresh 使用。
 * 未登记只兼容两种真正旧的情况：用户尚无重置版本，且该身份未被删除重建过。
 * 用户一旦有重置版本，或删除后已重建同一账号，未登记令牌一律拒绝。
 */
function gatewayAccessAllowed(token, payload, user) {
  const entry = db.findGatewaySession(token);
  const version = user.tokensValidAfter || null;
  if (entry) {
    if (entry.tokenType !== 'access') return false;
    if (entry.userId !== user.id) return false;
    if (entry.status !== 'active') return false;
    if (sessionExpired(entry)) return false;
    return entry.version === version;
  }
  if (gatewayIdentityRecreated(user, payload)) return false;
  return !version;
}

/**
 * 网关 refresh 是否可用。已登记的 refresh 必须为同用户、active、未过期且版本匹配；登出/轮转后即拒。
 * 未登记的旧 refresh 只在用户尚无重置版本且身份未被删除重建时兼容放行，随后由调用方登记。
 */
function gatewayRefreshAllowed(token, user, payload = {}) {
  const entry = db.findGatewaySession(token);
  const version = user.tokensValidAfter || null;
  if (entry) {
    if (entry.tokenType !== 'refresh') return false;
    if (entry.userId !== user.id) return false;
    if (entry.status !== 'active') return false;
    if (sessionExpired(entry)) return false;
    return entry.version === version;
  }
  if (gatewayIdentityRecreated(user, payload)) return false;
  return !version;
}

/**
 * 用已登记的 refresh 确定其所属用户（不依赖上游自省结果），供 refresh 在任何 await 之前拒绝已删除/停用用户。
 * 未登记的旧令牌返回 null，由调用方回退到自省映射。
 */
function registeredSessionUser(token, tokenType = 'refresh') {
  const entry = db.findGatewaySession(token);
  if (!entry || entry.tokenType !== tokenType || entry.userId === undefined || entry.userId === null) return null;
  return { entry, user: db.findUserById(entry.userId) };
}

/** 登记网关 access/refresh 会话（db 层包 SHA-256，不存明文）。version 由调用方在换票后按当前用户状态给出。 */
function registerGatewaySession({ token, tokenType, userId, version = null, expiresAt = null, gatewaySub = null }) {
  if (!token || !userId) return null;
  return db.recordGatewaySession({ token, tokenType, userId, version: version || null, expiresAt, gatewaySub });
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
  gatewayAccessAllowed, gatewayRefreshAllowed, registerGatewaySession, registeredSessionUser,
  gatewayIdentityOrphaned, gatewayIdentityRecreated,
};
