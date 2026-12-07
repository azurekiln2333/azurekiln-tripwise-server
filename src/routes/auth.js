'use strict';

const config = require('../config');
const db = require('../db');
const jwt = require('../jwt');
const passwords = require('../passwords');
const huawei = require('../huawei');
const auth = require('../auth');
const settings = require('../settings');
const { validateAccount, validateNickname, validatePassword } = require('../validators');
const { allocateUpstreamAccount } = require('../accounts');

/**
 * 认证接口(与 OAuth2 契约对齐,仅 local 模式):
 *  POST /api/auth/register  {account, nickname, password}
 *  POST /api/auth/login     {account, password}          -> OAuth2 令牌响应 + user
 *  POST /api/auth/refresh   {refresh_token}
 *  POST /api/auth/logout    {refresh_token}(可带 access_token 供吊销)
 *  GET  /api/me             (Bearer)
 *  POST /api/introspect     {token}                       -> RFC 7662 形状
 */

function register(ctx) {
  if (!settings.getEffectiveMethods().register) return methodDisabled(ctx, '注册已关闭');
  const { account, nickname, password } = ctx.body || {};
  const invalid = validateAccount(account) || validateNickname(nickname) ||
    validatePassword(password);
  if (invalid) return ctx.json(400, { error: 'invalid_request', error_description: invalid });
  const accountKey = String(account).trim().toLowerCase();
  const existing = db.findUserByAccount(accountKey);
  if (existing && existing.disabled) return accountDisabled(ctx);
  if (existing) {
    return ctx.json(409, { error: 'account_exists', error_description: '该账号已注册,请直接登录' });
  }
  const user = db.createUser({
    account: accountKey,
    nickname: String(nickname).trim(),
    passwordHash: passwords.hashPassword(password),
    source: 'local',
  });
  ctx.json(201, { user: auth.publicUser(user) });
}

function login(ctx) {
  if (!settings.getEffectiveMethods().password) return methodDisabled(ctx, '账号密码登录已关闭，请使用 SSO 登录');
  const { account, password } = ctx.body || {};
  const invalid = validateAccount(account) || validatePassword(password);
  if (invalid) return ctx.json(400, { error: 'invalid_request', error_description: invalid });
  const accountKey = String(account).trim().toLowerCase();
  const existing = db.findUserByAccount(accountKey);
  if (existing && existing.disabled) return accountDisabled(ctx);

  const user = db.findUserByAccount(accountKey);
  if (!user || !user.passwordHash || !passwords.verifyPassword(password, user.passwordHash)) {
    return ctx.json(401, { error: 'invalid_grant', error_description: '账号或密码错误' });
  }
  auth.recordLogin(user);
  ctx.json(200, { ...auth.issueLocalTokens(user), user: auth.publicUser(user) });
}

function accountDisabled(ctx) {
  return ctx.json(403, { error: 'account_disabled', error_description: '账号已停用，请联系管理员' });
}

function methodDisabled(ctx, message) {
  return ctx.json(403, { error: 'login_method_disabled', error_description: message });
}

function authConfig(ctx) {
  const methods = settings.getEffectiveMethods();
  ctx.json(200, {
    authMode: 'local', methods,
    sso: methods.sso ? { providerName: settings.getSsoStatus().providerName, loginUrl: '/api/auth/oidc/login' } : null,
  });
}

async function huaweiLogin(ctx) {
  if (!settings.getEffectiveMethods().huawei) return methodDisabled(ctx, '华为账号登录已关闭');
  const code = String(ctx.body && ctx.body.authorizationCode || '').trim();
  if (!code) {
    return ctx.json(400, {
      error: 'invalid_request',
      error_description: '缺少 Huawei authorizationCode',
    });
  }
  try {
    const identity = await huawei.exchangeAuthorizationCode(code);
    let user = db.findUserByHuaweiId(identity.unionId, identity.openId);
    if (!user) {
      // 华为身份 id 来自上游：账号转小写后会撞车，交给专用分配器（冲突加 -2、-3，怪异 id 用哈希）。
      user = db.createUser({
        account: allocateUpstreamAccount('huawei:', identity.unionId || identity.openId || '',
          (candidate) => Boolean(db.findUserByAccount(candidate))),
        nickname: identity.nickname,
        source: 'huawei',
        huaweiUnionId: identity.unionId,
        huaweiOpenId: identity.openId,
      });
    }
    if (user.disabled) return accountDisabled(ctx);
    auth.recordLogin(user);
    ctx.json(200, { ...auth.issueLocalTokens(user), user: auth.publicUser(user) });
  } catch (err) {
    ctx.json(err.status || 502, {
      error: 'huawei_login_failed',
      error_description: err.message || '华为账号登录失败',
    });
  }
}

function refresh(ctx) {
  const { refresh_token: refreshToken } = ctx.body || {};
  if (!refreshToken) {
    return ctx.json(400, { error: 'invalid_request', error_description: '缺少 refresh_token' });
  }
  const payload = jwt.verify(refreshToken, config.jwtSecret, config.jwtIssuer, { ignoreExpiration: true });
  if (payload && typeof payload.exp === 'number' && payload.exp <= Math.floor(Date.now() / 1000)) {
    return ctx.json(401, { error: 'invalid_grant', error_description: 'refresh_token 无效或已过期' });
  }
  if (!payload || payload.typ !== 'refresh') {
    return ctx.json(401, { error: 'invalid_grant', error_description: 'refresh_token 无效或已过期' });
  }
  if (payload.jti && db.isRevoked(payload.jti)) {
    return ctx.json(401, { error: 'invalid_grant', error_description: 'refresh_token 已吊销' });
  }
  const user = db.findUserById(payload.sub);
  if (!user) {
    return ctx.json(401, { error: 'invalid_grant', error_description: '用户不存在' });
  }
  if (user.disabled) return accountDisabled(ctx);
  if (!auth.tokenIsCurrent(payload, user)) {
    return ctx.json(401, { error: 'invalid_grant', error_description: 'refresh_token 已失效' });
  }
  db.revokeToken(payload.jti, payload.exp); // 旋转:旧 refresh 作废
  ctx.json(200, { ...auth.issueLocalTokens(user), user: auth.publicUser(user) });
}

function logout(ctx) {
  const { refresh_token: refreshToken, access_token: accessToken } = ctx.body || {};
  const localRefresh = refreshToken && jwt.verify(refreshToken, config.jwtSecret, config.jwtIssuer, { ignoreExpiration: true });
  const localAccess = accessToken && jwt.verify(accessToken, config.jwtSecret, config.jwtIssuer, { ignoreExpiration: true });
  // 只吊销本服务签发的令牌;jti 缺失时无可吊销记录。
  if (localRefresh && localRefresh.jti) db.revokeToken(localRefresh.jti, localRefresh.exp);
  if (localAccess && localAccess.jti) db.revokeToken(localAccess.jti, localAccess.exp);
  ctx.json(200, { revoked: true });
}

function me(ctx) {
  const user = ctx.auth.user || db.findUserById(ctx.auth.sub);
  if (!user) return ctx.json(404, { error: 'not_found', error_description: '用户不存在' });
  ctx.json(200, { user: auth.publicUser(user) });
}

/** RFC 7662 形状的自省(local 模式本地判定)。 */
function introspectRoute(ctx) {
  const { token } = ctx.body || {};
  if (!token) {
    return ctx.json(400, { error: 'invalid_request', error_description: '缺少 token' });
  }
  const payload = jwt.verify(token, config.jwtSecret, config.jwtIssuer);
  const user = payload && db.findUserById(payload.sub);
  if (!payload || !user || user.disabled || !auth.tokenIsCurrent(payload, user) || db.isRevoked(payload.jti)) {
    return ctx.json(200, { active: false });
  }
  ctx.json(200, {
    active: true,
    sub: payload.sub,
    username: payload.account,
    iss: payload.iss,
    exp: payload.exp,
    scope: 'tripwise',
  });
}

function registerRoutes(router) {
  router.get('/api/auth/config', authConfig);
  router.post('/api/auth/register', register);
  router.post('/api/auth/login', login);
  router.post('/api/auth/huawei', huaweiLogin);
  router.post('/api/auth/refresh', refresh);
  router.post('/api/auth/logout', logout);
  router.post('/api/introspect', introspectRoute);
  router.get('/api/me', auth.requireAuth(me));
}

module.exports = { registerRoutes };
