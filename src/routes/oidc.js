'use strict';

const crypto = require('crypto');
const config = require('../config');
const db = require('../db');
const settings = require('../settings');
const auth = require('../auth');
const oidc = require('../oidc');
const ssoConfig = require('../sso-config');
const ssoUsers = require('../sso-users');

/**
 * OIDC 授权码 + PKCE 登录（父 design §6/§7）。
 *
 *  GET  /api/auth/oidc/login     302 到 IdP 授权端点
 *  GET  /api/auth/oidc/callback  302 回前端并携带一次性 sso_code
 *  POST /api/auth/sso/exchange   {code} -> 站内令牌（与账号密码登录同形状）
 *
 * 失败一律 302 回 `<next>?auth_error=<reason>`，原因码与前端约定一致；
 * 只有 exchange 用 JSON 状态码。换 token 失败只记安全状态/分类，其它失败只记 reason。
 */

const TX_COOKIE = 'tw_oidc';
const TRANSACTION_TTL_MS = 10 * 60 * 1000;
const CODE_TTL_MS = 60 * 1000;
const MAX_TRANSACTIONS = 500;
const MAX_CODES = 500;
const NEXT_WHITELIST = ['/', '/admin'];
const COOKIE_PATH = '/api/auth/oidc';

const transactions = new Map();
const codes = new Map();

const store = ssoConfig.createSsoConfig(db, settings);

// ---------- 工具 ----------

// 只绑定身份提供方与客户端信任参数；名称等展示字段不使已开始的登录失效。
function trustBinding(stored) {
  return JSON.stringify([stored.issuer, stored.clientId, stored.clientSecretEnc, stored.callbackUrl]);
}

function purge(map, now) {
  for (const [key, value] of map) {
    if (!value || value.expiresAt <= now) map.delete(key);
  }
  // 仍然超限时淘汰最旧的（Map 保持插入顺序）。
  while (map.size > (map === transactions ? MAX_TRANSACTIONS : MAX_CODES)) {
    const oldest = map.keys().next();
    if (oldest.done) break;
    map.delete(oldest.value);
  }
}

function safeNext(value) {
  return NEXT_WHITELIST.includes(value) ? value : '/';
}

function parseCookies(header) {
  const result = {};
  if (typeof header !== 'string' || !header) return result;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    if (!name) continue;
    let value = part.slice(index + 1).trim();
    try {
      value = decodeURIComponent(value);
    } catch (_) {
      // 坏编码（如 %E0%A4%A）按缺失 cookie 处理，绝不让 URIError 冒泡成 500。
      continue;
    }
    result[name] = value;
  }
  return result;
}

function redirect(ctx, location, cookies = []) {
  const headers = { Location: location, 'Cache-Control': 'no-store' };
  if (cookies.length) headers['Set-Cookie'] = cookies;
  if (ctx.res.writableEnded) return;
  ctx.res.writeHead(302, headers);
  ctx.res.end();
}

function txCookie(txid, secure) {
  const parts = [
    `${TX_COOKIE}=${encodeURIComponent(txid)}`,
    'HttpOnly',
    'SameSite=Lax',
    `Path=${COOKIE_PATH}`,
    `Max-Age=${Math.floor(TRANSACTION_TTL_MS / 1000)}`,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

function clearTxCookie(secure) {
  const parts = [`${TX_COOKIE}=`, 'HttpOnly', 'SameSite=Lax', `Path=${COOKIE_PATH}`, 'Max-Age=0'];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

function failure(ctx, next, reason, secure) {
  console.warn('[sso] oidc login failed:', reason);
  const base = next === '/' ? '/' : next;
  redirect(ctx, `${base}?auth_error=${encodeURIComponent(reason)}`, [clearTxCookie(secure)]);
}

// ---------- login ----------
async function login(ctx) {
  const next = safeNext(ctx.query.next);
  const secure = ssoConfig.requestIsSecure(ctx.req);
  const status = settings.getSsoStatus();
  if (!status.enabled || !status.configured) return failure(ctx, next, 'sso_disabled', secure);

  let stored;
  try {
    stored = store.getDecrypted();
  } catch (error) {
    console.warn('[sso] unable to decrypt client secret:', error.message);
    return failure(ctx, next, 'discovery_failed', secure);
  }

  let discovery;
  try {
    discovery = await oidc.discover(stored.issuer, { allowInsecureHttp: config.oidcAllowInsecureHttp });
  } catch (error) {
    console.warn('[sso] discovery failed:', error.reason || error.message);
    return failure(ctx, next, 'discovery_failed', secure);
  }

  const current = settings.getSsoStatus();
  if (!current.enabled || !current.configured) return failure(ctx, next, 'sso_disabled', secure);
  const trust = trustBinding(stored);
  if (trust !== trustBinding(store.getStored())) return failure(ctx, next, 'not_allowed', secure);
  const redirectUri = store.callbackUrlFor(ctx.req);
  const transaction = oidc.createTransaction();
  const now = Date.now();
  purge(transactions, now);
  transactions.set(transaction.txid, {
    state: transaction.state,
    nonce: transaction.nonce,
    verifier: transaction.verifier,
    redirectUri,
    trust,
    next,
    expiresAt: now + TRANSACTION_TTL_MS,
  });

  const location = oidc.buildAuthorizationUrl(
    { clientId: stored.clientId, scope: stored.scope },
    {
      redirectUri,
      state: transaction.state,
      nonce: transaction.nonce,
      codeChallenge: transaction.challenge,
      authorizationEndpoint: discovery.authorizationEndpoint,
    },
  );
  redirect(ctx, location, [txCookie(transaction.txid, secure)]);
}

// ---------- callback ----------

async function callback(ctx) {
  const secure = ssoConfig.requestIsSecure(ctx.req);
  const txid = parseCookies(ctx.req.headers.cookie)[TX_COOKIE];
  const transaction = txid ? transactions.get(txid) : null;
  if (txid) transactions.delete(txid);
  // next 只有在事务被取出后才可信，否则一律回落 /。
  const next = transaction ? safeNext(transaction.next) : '/';

  if (!transaction || transaction.expiresAt <= Date.now()) return failure(ctx, next, 'transaction_expired', secure);
  // 事务进行中管理员可能关掉了 SSO：签发 sso_code 前必须复核实时开关。
  // getSsoStatus 每次直接读 db.load().settings.sso，与保存路径同源，不存在额外视图。
  const status = settings.getSsoStatus();
  if (!status.enabled || !status.configured) return failure(ctx, next, 'sso_disabled', secure);
  if (ctx.query.error) return failure(ctx, next, 'provider_error', secure);
  if (!oidc.safeEqual(ctx.query.state, transaction.state)) return failure(ctx, next, 'state_mismatch', secure);

  const code = typeof ctx.query.code === 'string' ? ctx.query.code : '';
  if (!code || code.length > 4096) return failure(ctx, next, 'missing_code', secure);

  let stored;
  let discovery;
  try {
    stored = store.getDecrypted();
    if (transaction.trust !== trustBinding(stored)) return failure(ctx, next, 'not_allowed', secure);
    discovery = await oidc.discover(stored.issuer, { allowInsecureHttp: config.oidcAllowInsecureHttp });
  } catch (error) {
    console.warn('[sso] callback setup failed:', error.reason || error.message);
    return failure(ctx, next, 'discovery_failed', secure);
  }

  let token;
  try {
    token = await oidc.exchangeCode(
      { clientId: stored.clientId, clientSecret: stored.clientSecret },
      { code, codeVerifier: transaction.verifier, redirectUri: transaction.redirectUri, tokenEndpoint: discovery.tokenEndpoint },
      { allowInsecureHttp: config.oidcAllowInsecureHttp },
    );
  } catch (error) {
    const diagnostic = oidc.errorDiagnostics(error);
    console.warn(`[sso] token exchange failed: http_status=${diagnostic.httpStatus ?? 'unknown'} oauth_error=${diagnostic.oauthError}`);
    return failure(ctx, next, 'token_exchange_failed', secure);
  }

  let claims;
  try {
    claims = await oidc.verifyIdTokenForConfig(
      { issuer: stored.issuer, clientId: stored.clientId },
      token.id_token,
      { nonce: transaction.nonce, allowInsecureHttp: config.oidcAllowInsecureHttp },
    );
  } catch (error) {
    console.warn('[sso] id token rejected:', error.reason || error.message);
    return failure(ctx, next, 'invalid_id_token', secure);
  }

  let userInfo = null;
  try {
    userInfo = await oidc.fetchUserInfo(discovery, token.access_token, { allowInsecureHttp: config.oidcAllowInsecureHttp });
  } catch (error) {
    // userinfo 只是补充信息；失败时按 ID Token 的内容继续，sub 一致性由 identityFromClaims 校验。
    console.warn('[sso] userinfo fetch failed:', error.reason || error.message);
  }

  let identity;
  try {
    identity = oidc.identityFromClaims(claims, userInfo);
  } catch (error) {
    return failure(ctx, next, 'invalid_id_token', secure);
  }

  // 上面的 discover/exchangeCode/verify/userinfo 都是异步等待：入口检查到此已可能过期。
  // 在创建或提升用户、签发一次性码之前，必须再读一次实时开关。
  const current = settings.getSsoStatus();
  if (!current.enabled || !current.configured) return failure(ctx, next, 'sso_disabled', secure);
  const policy = store.getStored();
  if (transaction.trust !== trustBinding(policy)) return failure(ctx, next, 'not_allowed', secure);

  let user;
  try {
    ({ user } = ssoUsers.upsertSsoUser(identity, policy, {
      audit: (event) => db.addEvent(event),
    }));
  } catch (error) {
    const reason = error && error.reason;
    if (reason === 'account_disabled') return failure(ctx, next, 'account_disabled', secure);
    if (reason === 'not_allowed') return failure(ctx, next, 'not_allowed', secure);
    console.warn('[sso] user mapping failed:', reason || error.message);
    return failure(ctx, next, 'internal_error', secure);
  }

  const ssoCode = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  purge(codes, now);
  codes.set(ssoCode, { userId: user.id, trust: transaction.trust, expiresAt: now + CODE_TTL_MS });

  const target = next === '/' ? `/#sso_code=${ssoCode}` : `${next}#sso_code=${ssoCode}`;
  redirect(ctx, target, [clearTxCookie(secure)]);
}

// ---------- exchange ----------

function exchange(ctx) {
  const code = ctx.body && typeof ctx.body.code === 'string' ? ctx.body.code.trim() : '';
  const grant = code ? codes.get(code) : null;
  if (code) codes.delete(code);
  if (!grant || grant.expiresAt <= Date.now()) {
    return ctx.json(400, {
      error: 'invalid_grant',
      error_description: 'SSO 登录凭证无效或已过期，请重新登录',
    });
  }
  // 一次性码签发后管理员可能关掉了 SSO：下发站内令牌前复核实时开关。
  const status = settings.getSsoStatus();
  if (!status.enabled || !status.configured) {
    console.warn('[sso] exchange rejected:', 'sso_disabled');
    return ctx.json(403, { error: 'sso_disabled', error_description: 'SSO 登录已关闭，请重新登录' });
  }
  if (grant.trust !== trustBinding(store.getStored())) {
    return ctx.json(400, { error: 'invalid_grant', error_description: 'SSO 登录凭证无效或已过期，请重新登录' });
  }
  const user = db.findUserById(grant.userId);
  if (!user) {
    return ctx.json(400, { error: 'invalid_grant', error_description: 'SSO 登录凭证无效或已过期，请重新登录' });
  }
  if (user.disabled === true) {
    return ctx.json(403, { error: 'account_disabled', error_description: '账号已停用，请联系管理员' });
  }
  auth.recordLogin(user);
  ctx.json(200, { ...auth.issueLocalTokens(user), user: auth.publicUser(user) });
}

function registerRoutes(router) {
  router.get('/api/auth/oidc/login', login);
  router.get('/api/auth/oidc/callback', callback);
  router.post('/api/auth/sso/exchange', exchange);
}

// 测试用：清空内存中的事务与一次性码。
function resetState() {
  transactions.clear();
  codes.clear();
}

module.exports = { registerRoutes, resetState };
