'use strict';

const config = require('../config');
const db = require('../db');
const passwords = require('../passwords');
const oauth2 = require('../oauth2');
const huawei = require('../huawei');
const auth = require('../auth');
const settings = require('../settings');
const { validateAccount, validateNickname, validatePassword } = require('../validators');

/**
 * 认证接口(与 OAuth2 契约对齐):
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

  // 网关注册端点已配置时,凭据交给网关管理。
  if (config.oauth2.registerUrl) {
    return (async () => {
      try {
        const payload = await oauth2.gatewayRegister(accountKey, password, nickname.trim());
        const gatewaySub = payload && payload.sub ? String(payload.sub) : accountKey;
        let user = db.findUserByAccount(accountKey);
        if (!user) {
          user = db.createUser({
            account: accountKey,
            nickname: nickname.trim(),
            source: 'gateway',
          });
        }
        user.gatewaySub = gatewaySub;
        if (config.adminAccounts.includes(user.account)) user.role = 'admin';
        db.saveUser(user);
        ctx.json(201, { user: auth.publicUser(user), gateway: true });
      } catch (err) {
        ctx.json(err.status || 502, {
          error: err.code || 'gateway_error',
          error_description: err.message,
        });
      }
    })();
  }

  if (db.findUserByAccount(accountKey)) {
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

  if (oauth2.gatewayEnabled()) {
    return (async () => {
      try {
        const tokens = await oauth2.gatewayPasswordGrant(accountKey, password);
        // 网关登录成功:补齐本地档案(昵称缺省用账号),再原样返回令牌。
        let user = db.findUserByAccount(accountKey);
        if (!user) {
          user = db.createUser({ account: accountKey, nickname: accountKey, source: 'gateway' });
        }
        if (user.disabled) return accountDisabled(ctx);
        auth.recordLogin(user);
        ctx.json(200, { ...tokens, user: auth.publicUser(user) });
      } catch (err) {
        ctx.json(err.status || 502, {
          error: err.code || 'invalid_grant',
          error_description: err.status === 401 ? '账号或密码错误' : err.message,
        });
      }
    })();
  }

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
    authMode: oauth2.gatewayEnabled() ? 'gateway' : 'local', methods,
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
  if (oauth2.gatewayEnabled()) {
    return ctx.json(501, {
      error: 'huawei_gateway_unsupported',
      error_description: '当前 OAuth2 网关模式未配置华为账号映射',
    });
  }
  try {
    const identity = await huawei.exchangeAuthorizationCode(code);
    let user = db.findUserByHuaweiId(identity.unionId, identity.openId);
    if (!user) {
      const stableId = identity.unionId || identity.openId;
      user = db.createUser({
        account: `huawei:${stableId}`,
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
  const payload = require('../jwt').verify(refreshToken, config.jwtSecret, config.jwtIssuer, { ignoreExpiration: true });
  if (payload && typeof payload.exp === 'number' && payload.exp <= Math.floor(Date.now() / 1000)) {
    return ctx.json(401, { error: 'invalid_grant', error_description: 'refresh_token 无效或已过期' });
  }
  if (!payload && oauth2.gatewayEnabled()) {
    return (async () => {
      try {
        const tokens = await oauth2.gatewayRefreshGrant(refreshToken);
        const identity = await oauth2.introspect(tokens.access_token);
        const user = identity && auth.gatewayUser(identity);
        if (user && user.disabled) return accountDisabled(ctx);
        if (user && !auth.tokenIsCurrent(identity, user, false)) {
          return ctx.json(401, { error: 'invalid_grant', error_description: 'refresh_token 已失效' });
        }
        ctx.json(200, tokens);
      } catch (err) {
        ctx.json(err.status || 502, { error: err.code || 'invalid_grant', error_description: err.message });
      }
    })();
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
  db.revokeToken(payload.jti); // 旋转:旧 refresh 作废
  ctx.json(200, { ...auth.issueLocalTokens(user), user: auth.publicUser(user) });
}

function logout(ctx) {
  const { refresh_token: refreshToken, access_token: accessToken } = ctx.body || {};
  const jwt = require('../jwt');
  const localRefresh = refreshToken && jwt.verify(refreshToken, config.jwtSecret, config.jwtIssuer, { ignoreExpiration: true });
  const localAccess = accessToken && jwt.verify(accessToken, config.jwtSecret, config.jwtIssuer, { ignoreExpiration: true });
  return (async () => {
    if (oauth2.gatewayEnabled()) {
      if (refreshToken && !localRefresh) await oauth2.gatewayRevoke(refreshToken, 'refresh_token');
      if (accessToken && !localAccess) await oauth2.gatewayRevoke(accessToken, 'access_token');
    }
    if (localRefresh && localRefresh.jti) db.revokeToken(localRefresh.jti);
    if (localAccess && localAccess.jti) db.revokeToken(localAccess.jti);
    ctx.json(200, { revoked: true });
  })();
}

function me(ctx) {
  const user = ctx.auth.user || db.findUserById(ctx.auth.sub);
  if (!user) return ctx.json(404, { error: 'not_found', error_description: '用户不存在' });
  ctx.json(200, { user: auth.publicUser(user) });
}

/** RFC 7662 形状的自省(网关模式转发,local 模式本地判定)。 */
function introspectRoute(ctx) {
  const { token } = ctx.body || {};
  if (!token) {
    return ctx.json(400, { error: 'invalid_request', error_description: '缺少 token' });
  }
  return (async () => {
    const payload = require('../jwt').verify(token, config.jwtSecret, config.jwtIssuer);
    if (!payload && oauth2.gatewayEnabled()) {
      const identity = await oauth2.introspect(token);
      const user = identity && auth.gatewayUser(identity);
      return ctx.json(200, identity && !(user && (user.disabled || !auth.tokenIsCurrent(identity, user, false)))
        ? identity : { active: false });
    }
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
  })();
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
