'use strict';

const config = require('./config');

/**
 * azurekiln-oauth2 登录网关联动。
 *
 * gateway 模式(配置了 OAUTH2_TOKEN_URL 即启用):
 *  - 登录:向网关发 OAuth2 密码授权(grant_type=password),取回上游令牌;
 *  - 校验:对上游 access_token 发 RFC 7662 自省({introspectionUrl});
 *  - 刷新:转发 grant_type=refresh_token;吊销:转发到 revocationUrl。
 *
 * local 模式(默认,未配置网关):
 *  - 本机注册/登录,签发本服务 HS256 JWT,自省接口同样对外提供,
 *    保持与网关一致的契约,方便将来把网关指过来。
 */

function formEncode(obj) {
  return Object.entries(obj)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
}

async function postForm(url, body, authHeader) {
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
  if (authHeader) headers.Authorization = authHeader;
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: formEncode(body),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { /* 网关可能返回非 JSON 错误页 */ }
  return { status: res.status, ok: res.ok, json, text };
}

function clientAuthHeader() {
  const { clientId, clientSecret } = config.oauth2;
  if (!clientSecret) return null;
  return 'Basic ' + Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
}

function gatewayEnabled() {
  return Boolean(config.oauth2.tokenUrl);
}

/** 密码授权:把账号密码交给网关换取令牌。返回网关原始响应。 */
async function gatewayPasswordGrant(account, password) {
  const body = {
    grant_type: 'password',
    username: account,
    password,
    client_id: config.oauth2.clientId,
  };
  const auth = clientAuthHeader();
  if (auth) body.client_secret = config.oauth2.clientSecret;
  const res = await postForm(config.oauth2.tokenUrl, body, auth);
  if (!res.ok) {
    const err = new Error(res.json ? res.json.error_description || res.json.error : 'gateway rejected');
    err.status = res.status === 400 || res.status === 401 ? 401 : 502;
    err.code = res.json ? res.json.error : 'gateway_error';
    throw err;
  }
  return res.json;
}

/** 转发刷新令牌授权。 */
async function gatewayRefreshGrant(refreshToken) {
  const body = {
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: config.oauth2.clientId,
  };
  const auth = clientAuthHeader();
  if (auth) body.client_secret = config.oauth2.clientSecret;
  const res = await postForm(config.oauth2.tokenUrl, body, auth);
  if (!res.ok) {
    const err = new Error(res.json ? res.json.error_description || res.json.error : 'gateway rejected');
    err.status = 401;
    err.code = res.json ? res.json.error : 'gateway_error';
    throw err;
  }
  return res.json;
}

/** 转发网关注册(约定 JSON {account,password,nickname},返回 2xx 即成功)。 */
async function gatewayRegister(account, password, nickname) {
  const res = await fetch(config.oauth2.registerUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ account, password, nickname, client_id: config.oauth2.clientId }),
  });
  if (!res.ok) {
    const err = new Error('gateway register failed');
    err.status = res.status === 409 ? 409 : 502;
    err.code = 'gateway_error';
    throw err;
  }
  let payload = {};
  try { payload = await res.json(); } catch (_) { /* 允许空体 */ }
  return payload;
}

/** 可选:转发令牌吊销。 */
async function gatewayRevoke(token, tokenTypeHint) {
  if (!config.oauth2.revocationUrl) return false;
  const body = { token, token_type_hint: tokenTypeHint, client_id: config.oauth2.clientId };
  const auth = clientAuthHeader();
  if (auth) body.client_secret = config.oauth2.clientSecret;
  try {
    await postForm(config.oauth2.revocationUrl, body, auth);
    return true;
  } catch (_) {
    return false;
  }
}

// ---------- RFC 7662 自省(带短缓存) ----------

const introspectionCache = new Map(); // token -> {payload, expiresAt}

async function introspect(token) {
  const now = Date.now();
  const cached = introspectionCache.get(token);
  if (cached && cached.expiresAt > now) return cached.payload;

  const { introspectionUrl, clientId, clientSecret } = config.oauth2;
  if (!introspectionUrl) return null;
  const body = { token, client_id: clientId };
  const auth = clientSecret
    ? 'Basic ' + Buffer.from(`${clientId}:${clientSecret}`).toString('base64')
    : null;
  const res = await postForm(introspectionUrl, body, auth);
  if (!res.ok || !res.json) return null;
  const payload = res.json.active === true ? res.json : null;
  introspectionCache.set(token, {
    payload,
    expiresAt: now + config.introspectionCacheTtlMs,
  });
  return payload;
}

module.exports = {
  gatewayEnabled,
  gatewayPasswordGrant,
  gatewayRefreshGrant,
  gatewayRegister,
  gatewayRevoke,
  introspect,
};
