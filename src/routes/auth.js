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
      // 上游换票等待期间可能发生删除/重置：等待前快照身份与会话版本，返回后必须仍是同一用户、同一版本。
      const snapshot = existing ? { id: existing.id, account: existing.account, version: existing.tokensValidAfter || null } : null;
      try {
        const tokens = await oauth2.gatewayPasswordGrant(accountKey, password);
        // 网关登录成功:补齐本地档案(昵称缺省用账号),再原样返回令牌。
        // 快照用户消失时一律拒绝：不得用本次上游令牌重建一个已被删除的账号。
        let user;
        if (snapshot) {
          user = db.findUserById(snapshot.id);
          if (!user) return ctx.json(401, { error: 'invalid_grant', error_description: '账号不存在，请重新登录' });
          // 同一 id 的账号被改名/重登：本次令牌不属于它。
          if (String(user.account || '').toLowerCase() !== snapshot.account) {
            return ctx.json(401, { error: 'invalid_grant', error_description: '账号状态已变更，请重试' });
          }
        } else {
          user = db.findUserByAccount(accountKey);
          if (user) return ctx.json(401, { error: 'invalid_grant', error_description: '账号状态已变更，请重试' });
          user = db.createUser({ account: accountKey, nickname: accountKey, source: 'gateway' });
        }
        if (user.disabled) return accountDisabled(ctx);
        if (snapshot && (user.tokensValidAfter || null) !== snapshot.version) {
          // 等待期间被重置/停用：不得把本次上游令牌登记成新版本。
          return ctx.json(401, { error: 'invalid_grant', error_description: '账号状态已变更，请重试' });
        }
        auth.recordLogin(user);
        // 登记网关会话（只存哈希），以便重置/停用后旧 refresh 不能绕过本地吊销。
        const version = user.tokensValidAfter || null;
        const expiresAt = typeof tokens.expires_in === 'number' ? Date.now() + tokens.expires_in * 1000 : null;
        if (tokens.access_token) auth.registerGatewaySession({ token: tokens.access_token, tokenType: 'access', userId: user.id, version, expiresAt, gatewaySub: user.gatewaySub || accountKey });
        if (tokens.refresh_token) auth.registerGatewaySession({ token: tokens.refresh_token, tokenType: 'refresh', userId: user.id, version, gatewaySub: user.gatewaySub || accountKey });
        ctx.json(200, { ...tokens, user: auth.publicUser(db.findUserById(user.id) || user) });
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
    // 还没有管理员时为 true，管理后台据此给已登录用户显示「输入初始化码」。
    bootstrapOpen: require('../bootstrap').isOpen(),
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
      const invalidGrant = (message = 'refresh_token 已失效') =>
        ctx.json(401, { error: 'invalid_grant', error_description: message });
      try {
        // 先由本地登记确定这个 refresh 属于谁：已删除/停用/版本不符则直接拒绝，不等上游。
        const registered = auth.registeredSessionUser(refreshToken);
        let expected = registered ? registered.user : null;
        // 已登记但用户已不存在：迁移/删除后不得靠上游身份复活。
        if (registered && !expected) return invalidGrant('用户不存在');
        if (expected && expected.disabled) return accountDisabled(ctx);
        if (expected && !auth.gatewayRefreshAllowed(refreshToken, expected)) return invalidGrant();
        let expectedId = expected ? expected.id : null;
        let expectedVersion = expected ? (expected.tokensValidAfter || null) : null;

        const tokens = await oauth2.gatewayRefreshGrant(refreshToken);
        const identity = tokens && tokens.access_token ? await oauth2.introspect(tokens.access_token) : null;
        // 任何路径都必须拿到有效自省结果，否则不发令牌（不能把上游失败/空结果当成成功）。
        if (!identity) return invalidGrant();
        const identityUser = auth.gatewayUser(identity);
        if (!identityUser) return invalidGrant('用户不存在');
        if (!expected) {
          // 未登记的旧 refresh：只在此处回退到自省映射，并把快照补全后走同一复核。
          expected = identityUser;
        } else if (identityUser.id !== expected.id) {
          // 自省到另一个用户：不得把他人 access 登记给原用户。
          return invalidGrant();
        }
        if (!expectedId) {
          expectedId = identityUser.id;
          expectedVersion = identityUser.tokensValidAfter || null;
        }

        // 上游等待期间用户可能被停用/重置/删除：发回前按同一 id 重新核验。
        const fresh = db.findUserById(expectedId);
        if (!fresh) return invalidGrant('用户不存在');
        if (fresh.disabled) return accountDisabled(ctx);
        if ((fresh.tokensValidAfter || null) !== expectedVersion) return invalidGrant();
        // 删除后重建同账号：删除前的旧令牌（含未登记的 legacy refresh）不得复活。
        if (!auth.gatewayRefreshAllowed(refreshToken, fresh, identity)) return invalidGrant();
        if (!tokens || !tokens.access_token) return invalidGrant();

        // 轮转：旧 refresh 登记失效，按当前版本登记新令牌。
        db.revokeGatewaySession(refreshToken);
        const expiresAt = typeof tokens.expires_in === 'number' ? Date.now() + tokens.expires_in * 1000 : null;
        auth.registerGatewaySession({ token: tokens.access_token, tokenType: 'access', userId: fresh.id, version: expectedVersion, expiresAt, gatewaySub: fresh.gatewaySub || identityUser.gatewaySub || null });
        if (tokens.refresh_token) auth.registerGatewaySession({ token: tokens.refresh_token, tokenType: 'refresh', userId: fresh.id, version: expectedVersion, gatewaySub: fresh.gatewaySub || identityUser.gatewaySub || null });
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
    // 登出同时使网关登记失效（只动本地记录，不回传上游）。
    if (refreshToken && !localRefresh) db.revokeGatewaySession(refreshToken);
    if (accessToken && !localAccess) db.revokeGatewaySession(accessToken);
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
      // 与 authenticate 一致：映射用户已不存在（孤儿令牌）时必须 active:false，不能回显上游身份。
      const orphaned = identity && !user && auth.gatewayIdentityOrphaned(token, identity);
      return ctx.json(200, identity && !orphaned && !(user && (user.disabled || !auth.gatewayAccessAllowed(token, identity, user)))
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
