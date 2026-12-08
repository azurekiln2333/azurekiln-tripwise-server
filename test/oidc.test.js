'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const { startServer } = require('./helpers/server');
const { databaseOrSkip, bailWithoutDatabase } = require('./helpers/db');

if (bailWithoutDatabase()) return;

const { startMockIdp } = require('./helpers/mock-idp');

/**
 * OIDC 全流程端到端（父 design §6）：真实服务进程 + mock IdP。
 * 覆盖登录跳转、回调、一次性交换码，以及每个失败原因码。
 */

const CLIENT_ID = 'tripwise-test-client';
const CLIENT_SECRET = 'mock-provider-secret';

function cookieFrom(response) {
  const raw = response.headers.getSetCookie ? response.headers.getSetCookie() : [];
  const cookie = raw.map((item) => item.split(';')[0]).join('; ');
  return cookie;
}

/** 走一遍 login → 授权 → callback，返回回调响应。 */
async function beginLogin(base, { next = '/admin', cookie = '' } = {}) {
  const login = await fetch(`${base}/api/auth/oidc/login?next=${encodeURIComponent(next)}`, {
    redirect: 'manual',
    headers: cookie ? { cookie } : {},
  });
  if (login.status !== 302) return { login, authorize: null, callback: null };
  const location = login.headers.get('location');
  const jar = cookieFrom(login);
  // 手动跟随到 IdP 授权端点：mock IdP 自动同意并 302 回 redirect_uri。
  const authorize = await fetch(location, { redirect: 'manual' });
  const callbackUrl = authorize.headers.get('location');
  const callback = await fetch(callbackUrl, { redirect: 'manual', headers: jar ? { cookie: jar } : {} });
  return { login, authorize, callback };
}

const ROOT_ADMIN = { account: 'root@corp.test', password: 'root-pass-1', nickname: 'Root' };

/** 预置一份已保存的 SSO 设置（替代已移除的 SSO_ENABLED / OIDC_* 环境变量播种）。 */
function ssoSeed(idp, { enabled = true, adminSubjects = [] } = {}) {
  return {
    OIDC_ALLOW_INSECURE_HTTP: '1',
    seed: {
      sso: {
        enabled, issuer: idp.issuer, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET,
        scope: 'openid profile email', autoCreateUsers: true, adminSubjects,
      },
    },
  };
}

/** 起服务失败时先关掉 mock IdP：否则它的 HTTP 服务一直挂着，整个文件要等到超时才退出。 */
async function firstServer(extraEnv, idp) {
  try {
    return await startServer(extraEnv);
  } catch (err) {
    await idp.stop();
    throw err;
  }
}

test('mock IdP 全流程：登录 → 回调 → 交换得到站内令牌', async (t) => {
  if (!databaseOrSkip(t)) return;
  const idp = await startMockIdp({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  const server = await firstServer(ssoSeed(idp, { enabled: true, adminSubjects: ['mock-subject'] }), idp);
  try {
    const { login, callback } = await beginLogin(server.base);
    assert.equal(login.status, 302);
    const authorizeUrl = login.headers.get('location');
    assert.match(authorizeUrl, /code_challenge_method=S256/);
    assert.match(authorizeUrl, /state=/);
    assert.match(authorizeUrl, /nonce=/);

    assert.equal(callback.status, 302, 'callback should redirect back to the app');
    const target = callback.headers.get('location');
    const match = /^\/admin#sso_code=([A-Za-z0-9_-]+)$/.exec(target);
    assert.ok(match, `unexpected callback target: ${target}`);

    const exchanged = await fetch(`${server.base}/api/auth/sso/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: match[1] }),
    });
    assert.equal(exchanged.status, 200);
    const body = await exchanged.json();
    assert.equal(typeof body.access_token, 'string');
    assert.equal(typeof body.refresh_token, 'string');
    assert.equal(body.token_type, 'Bearer');
    assert.equal(typeof body.expires_in, 'number');
    assert.equal(body.user.source, 'sso');
    assert.equal(body.user.account, 'sso:user');

    // 一次性：再用同一个 code 必须失败。
    const reused = await fetch(`${server.base}/api/auth/sso/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: match[1] }),
    });
    assert.equal(reused.status, 400);
    assert.equal((await reused.json()).error, 'invalid_grant');
  } finally {
    await server.stop();
    await idp.stop();
  }
});

test('token exchange failures log only safe upstream status and OAuth classifications', async (t) => {
  if (!databaseOrSkip(t)) return;
  const idp = await startMockIdp({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  const server = await firstServer(ssoSeed(idp), idp);
  const cases = [
    { name: 'invalid client', status: 401, error: 'invalid_client', expected: 'invalid_client' },
    { name: 'invalid grant', status: 400, error: 'invalid_grant', expected: 'invalid_grant' },
    { name: 'unknown provider code', status: 400, error: 'private-provider-code', expected: 'unknown_error' },
    { name: 'URL injection', status: 400, error: 'https://private-provider.test/?token=private-url-token', expected: 'unknown_error' },
    { name: 'newline injection', status: 401, error: 'invalid_client\nprivate-forged-log', expected: 'unknown_error' },
    { name: 'oversized error', status: 400, error: 'invalid_grant' + 'x'.repeat(4096), expected: 'unknown_error' },
    { name: 'nested error', status: 400, error: { error: 'invalid_client' }, expected: 'unknown_error' },
    { name: 'array error', status: 400, error: ['invalid_client'], expected: 'unknown_error' },
    { name: 'numeric error', status: 400, error: 42, expected: 'unknown_error' },
    { name: 'null error', status: 400, error: null, expected: 'unknown_error' },
    { name: 'boolean error', status: 400, error: true, expected: 'unknown_error' },
    { name: 'missing error', status: 503, missing: true, expected: 'unknown_error' },
    { name: 'invalid JSON', status: 502, invalidJson: true, expected: 'invalid_response' },
    { name: 'oversized body', status: 502, oversized: true, expected: 'invalid_response' },
  ];
  try {
    for (const current of cases) {
      await t.test(current.name, async () => {
        const marker = 'private-token-body-sentinel';
        const accessToken = 'private-access-token-sentinel';
        const refreshToken = 'private-refresh-token-sentinel';
        const idToken = 'private-id-token-sentinel';
        let rawBody;
        idp.setTokenResponse({ status: current.status, body(request) {
          const echoed = {
            ...(current.missing ? {} : { error: current.error }),
            error_description: marker + '\n' + JSON.stringify(request),
            code: request.form.code, clientSecret: CLIENT_SECRET,
            Authorization: request.authorization, codeVerifier: request.form.code_verifier,
            access_token: accessToken, refresh_token: refreshToken, id_token: idToken,
            cause: { message: marker },
          };
          rawBody = current.oversized ? marker.repeat(50_000)
            : current.invalidJson ? '{' + marker + JSON.stringify(echoed) : JSON.stringify(echoed);
          return rawBody;
        } });
        const offset = server.stderr().length;
        const { login, authorize, callback } = await beginLogin(server.base);
        assert.equal(login.status, 302);
        assert.equal(authorize.status, 302);
        assert.equal(callback.status, 302);
        assert.equal(callback.headers.get('location'), '/admin?auth_error=token_exchange_failed');
        assert.equal(await callback.text(), '');
        assert.match(callback.headers.get('set-cookie'), /tw_oidc=;.*Max-Age=0/);
        assert.ok(rawBody, 'the real mock token endpoint must have returned the configured error body');
        // stderr 与 HTTP 是不同管道，按有界条件等整条日志，不用固定 sleep。
        await waitFor(() => server.stderr().slice(offset).includes('[sso] oidc login failed:'), 'callback failure log');
        const logs = server.stderr().slice(offset);
        const diagnosticLines = logs.split(/\r?\n/).filter((line) => line.startsWith('[sso] token exchange failed:'));
        assert.equal(diagnosticLines.length, 1);
        const expectedLine = `[sso] token exchange failed: http_status=${current.status} oauth_error=${current.expected}`;
        const request = idp.lastTokenRequest;
        const callbackUrl = new URL(authorize.headers.get('location'));
        const forbidden = [
          CLIENT_SECRET, marker, rawBody, accessToken, refreshToken, idToken,
          request.form.code, request.form.code_verifier, request.form.redirect_uri,
          request.authorization, request.authorization.slice('Basic '.length),
          callbackUrl.href, idp.issuer, idp.lastAuthorization.state, idp.lastAuthorization.nonce,
          'private-provider-code', 'private-provider.test', 'private-url-token', 'private-forged-log',
          'error_description', 'code_verifier', 'Authorization',
        ];
        for (const secret of forbidden) {
          assert.ok(secret, 'secret sentinels must not be empty');
          assert.equal(logs.includes(secret), false, 'callback logs must not contain provider text or credentials');
        }
        assert.equal(diagnosticLines[0], expectedLine);
        assert.deepEqual(logs.trim().split(/\r?\n/), [expectedLine, '[sso] oidc login failed: token_exchange_failed']);
      });
    }
  } finally {
    try { await server.stop(); } finally { await idp.stop(); }
  }
});

test('失败原因码：state 不匹配、事务缺失、IdP 报错', async () => {
  const idp = await startMockIdp({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  const server = await firstServer(ssoSeed(idp, { enabled: true }), idp);
  try {
    // 没有事务 cookie 直接打回调 → transaction_expired
    const noCookie = await fetch(`${server.base}/api/auth/oidc/callback?code=x&state=y`, { redirect: 'manual' });
    assert.equal(noCookie.status, 302);
    assert.match(noCookie.headers.get('location'), /auth_error=transaction_expired/);

    // 事务存在但 state 不匹配 → state_mismatch
    const login = await fetch(`${server.base}/api/auth/oidc/login?next=/`, { redirect: 'manual' });
    const jar = cookieFrom(login);
    const mismatched = await fetch(`${server.base}/api/auth/oidc/callback?code=x&state=wrong`, {
      redirect: 'manual',
      headers: { cookie: jar },
    });
    assert.match(mismatched.headers.get('location'), /auth_error=state_mismatch/);

    // IdP 返回 error → provider_error
    idp.setTamper('providerError');
    const providerLogin = await fetch(`${server.base}/api/auth/oidc/login?next=/`, { redirect: 'manual' });
    const providerJar = cookieFrom(providerLogin);
    const authorize = await fetch(providerLogin.headers.get('location'), { redirect: 'manual' });
    const providerCallback = await fetch(authorize.headers.get('location'), {
      redirect: 'manual',
      headers: { cookie: providerJar },
    });
    assert.match(providerCallback.headers.get('location'), /auth_error=provider_error/);
  } finally {
    await server.stop();
    await idp.stop();
  }
});

test('失败原因码：ID Token 被篡改时 invalid_id_token', async () => {
  const idp = await startMockIdp({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, tamper: 'badSignature' });
  const server = await firstServer(ssoSeed(idp, { enabled: true }), idp);
  try {
    const { callback } = await beginLogin(server.base, { next: '/' });
    assert.equal(callback.status, 302);
    assert.match(callback.headers.get('location'), /auth_error=invalid_id_token/);
  } finally {
    await server.stop();
    await idp.stop();
  }
});

test('SSO 未启用时 login 返回 sso_disabled', async () => {
  const idp = await startMockIdp({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  const server = await firstServer(ssoSeed(idp, { enabled: false }), idp);
  try {
    const login = await fetch(`${server.base}/api/auth/oidc/login?next=/admin`, { redirect: 'manual' });
    assert.equal(login.status, 302);
    assert.match(login.headers.get('location'), /^\/admin\?auth_error=sso_disabled$/);
  } finally {
    await server.stop();
    await idp.stop();
  }
});

test('next 不在白名单时回落到 /', async () => {
  const idp = await startMockIdp({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  const server = await firstServer(ssoSeed(idp, { enabled: true }), idp);
  try {
    const login = await fetch(`${server.base}/api/auth/oidc/login?next=${encodeURIComponent('https://evil.test')}`, {
      redirect: 'manual',
    });
    assert.equal(login.status, 302);
    const jar = cookieFrom(login);
    const authorize = await fetch(login.headers.get('location'), { redirect: 'manual' });
    const callback = await fetch(authorize.headers.get('location'), { redirect: 'manual', headers: { cookie: jar } });
    assert.match(callback.headers.get('location'), /^\/#sso_code=/);
  } finally {
    await server.stop();
    await idp.stop();
  }
});


// ---------- ID Token 各类篡改都归为 invalid_id_token ----------

test('ID Token 篡改：nonce/aud/iss/过期/签名一律 invalid_id_token', async (t) => {
  const idp = await startMockIdp({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  const server = await firstServer(ssoSeed(idp, { enabled: true }), idp);
  try {
    for (const tamper of ['wrongNonce', 'wrongAud', 'wrongIss', 'expired', 'badSignature']) {
      await t.test(tamper, async () => {
        idp.setTamper(tamper);
        const { callback } = await beginLogin(server.base, { next: '/' });
        assert.equal(callback.status, 302);
        assert.match(
          callback.headers.get('location'),
          /auth_error=invalid_id_token$/,
          `${tamper} must surface invalid_id_token`,
        );
        // 失败时不得下发一次性码。
        assert.ok(!/sso_code=/.test(callback.headers.get('location')));
      });
    }
  } finally {
    await server.stop();
    await idp.stop();
  }
});

test('回调缺少授权码时 missing_code', async () => {
  const idp = await startMockIdp({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  const server = await firstServer(ssoSeed(idp, { enabled: true }), idp);
  try {
    const login = await fetch(`${server.base}/api/auth/oidc/login?next=/admin`, { redirect: 'manual' });
    const jar = cookieFrom(login);
    const state = new URL(login.headers.get('location')).searchParams.get('state');
    const callback = await fetch(`${server.base}/api/auth/oidc/callback?state=${encodeURIComponent(state)}`, {
      redirect: 'manual',
      headers: { cookie: jar },
    });
    assert.equal(callback.status, 302);
    assert.match(callback.headers.get('location'), /^\/admin\?auth_error=missing_code$/);
  } finally {
    await server.stop();
    await idp.stop();
  }
});

test('事务只能使用一次：同一 cookie 重复回调为 transaction_expired', async () => {
  const idp = await startMockIdp({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  const server = await firstServer(ssoSeed(idp, { enabled: true }), idp);
  try {
    const login = await fetch(`${server.base}/api/auth/oidc/login?next=/`, { redirect: 'manual' });
    const jar = cookieFrom(login);
    const authorize = await fetch(login.headers.get('location'), { redirect: 'manual' });
    const callbackUrl = authorize.headers.get('location');

    const first = await fetch(callbackUrl, { redirect: 'manual', headers: { cookie: jar } });
    assert.match(first.headers.get('location'), /^\/#sso_code=/);

    const replay = await fetch(callbackUrl, { redirect: 'manual', headers: { cookie: jar } });
    assert.match(replay.headers.get('location'), /^\/\?auth_error=transaction_expired$/);
  } finally {
    await server.stop();
    await idp.stop();
  }
});

test('坏 cookie（无法 percent-decode）按缺失事务处理，返回 transaction_expired 而非 500', async () => {
  const idp = await startMockIdp({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  const server = await firstServer(ssoSeed(idp, { enabled: true }), idp);
  try {
    const login = await fetch(`${server.base}/api/auth/oidc/login?next=/admin`, { redirect: 'manual' });
    assert.equal(login.status, 302);
    const authorize = await fetch(login.headers.get('location'), { redirect: 'manual' });
    const callbackUrl = authorize.headers.get('location');

    // decodeURIComponent('%E0%A4%A') 抛 URIError；坏 cookie 必须当成“无事务”。
    const callback = await fetch(callbackUrl, {
      redirect: 'manual',
      headers: { cookie: 'tw_oidc=%E0%A4%A' },
    });
    assert.equal(callback.status, 302);
    assert.match(callback.headers.get('location'), /^\/\?auth_error=transaction_expired$/);
  } finally {
    await server.stop();
    await idp.stop();
  }
});

test('管理员关闭 SSO 后，进行中的 callback 与 exchange 都被拒绝', async () => {
  const idp = await startMockIdp({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  const server = await firstServer({ OIDC_ALLOW_INSECURE_HTTP: '1', seed: { admins: [ROOT_ADMIN] } }, idp);
  try {
    const token = await adminToken(server.base);
    assert.equal((await putSettings(server.base, token, ssoPayload(idp))).status, 200);

    // 先发起登录，拿到事务 cookie 与 IdP 回调地址，但暂时不回调。
    const login = await fetch(`${server.base}/api/auth/oidc/login?next=/admin`, { redirect: 'manual' });
    assert.equal(login.status, 302);
    const jar = cookieFrom(login);
    const authorize = await fetch(login.headers.get('location'), { redirect: 'manual' });
    const callbackUrl = authorize.headers.get('location');

    // 管理员在流程中途关闭 SSO（issuer/clientId 仍然完整，只是 enabled=false）。
    assert.equal((await putSettings(server.base, token, ssoPayload(idp, { enabled: false }))).status, 200);

    // 续接的 callback 不得再签发 sso_code。
    const callback = await fetch(callbackUrl, { redirect: 'manual', headers: { cookie: jar } });
    assert.equal(callback.status, 302);
    const location = callback.headers.get('location');
    assert.match(location, /^\/admin\?auth_error=sso_disabled$/);
    assert.ok(!location.includes('sso_code='), 'disabled SSO must not mint an sso_code');
  } finally {
    await server.stop();
    await idp.stop();
  }
});

test('关闭 SSO 前已签发的 sso_code 在 exchange 时被拒绝', async () => {
  const idp = await startMockIdp({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  const server = await firstServer({ OIDC_ALLOW_INSECURE_HTTP: '1', seed: { admins: [ROOT_ADMIN] } }, idp);
  try {
    const token = await adminToken(server.base);
    assert.equal((await putSettings(server.base, token, ssoPayload(idp))).status, 200);

    const { callback } = await beginLogin(server.base, { next: '/' });
    const match = /#sso_code=([A-Za-z0-9_-]+)/.exec(callback.headers.get('location') || '');
    assert.ok(match, `expected sso_code in ${callback.headers.get('location')}`);
    const ssoCode = match[1];

    assert.equal((await putSettings(server.base, token, ssoPayload(idp, { enabled: false }))).status, 200);

    const exchanged = await fetch(`${server.base}/api/auth/sso/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: ssoCode }),
    });
    assert.equal(exchanged.status, 403);
    const body = await exchanged.json();
    assert.equal(body.error, 'sso_disabled');
    assert.equal(body.access_token, undefined);
  } finally {
    await server.stop();
    await idp.stop();
  }
});

test('域名白名单要求 email_verified === true：未验证为 not_allowed', async () => {
  const idp = await startMockIdp({
    clientId: CLIENT_ID, clientSecret: CLIENT_SECRET,
    claims: { sub: 'unverified-sub', email: 'user@corp.test', email_verified: false },
  });
  const server = await firstServer({ OIDC_ALLOW_INSECURE_HTTP: '1', seed: { admins: [ROOT_ADMIN] } }, idp);
  try {
    const token = await adminToken(server.base);
    const saved = await putSettings(server.base, token, ssoPayload(idp, { allowedEmailDomains: ['corp.test'] }));
    assert.equal(saved.status, 200);

    const { callback } = await beginLogin(server.base, { next: '/' });
    assert.equal(callback.status, 302);
    assert.match(callback.headers.get('location'), /auth_error=not_allowed/);
  } finally {
    await server.stop();
    await idp.stop();
  }
});

test('本地同邮箱账号不会被 SSO 登录接管', async () => {
  const idp = await startMockIdp({
    clientId: CLIENT_ID, clientSecret: CLIENT_SECRET,
    claims: { sub: 'takeover-sub', email: 'victim@corp.test', email_verified: true },
  });
  const server = await firstServer({ OIDC_ALLOW_INSECURE_HTTP: '1', seed: { admins: [ROOT_ADMIN] } }, idp);
  try {
    // 先注册一个本地账号，account 与 SSO email 本地部分一致。
    const local = await fetch(`${server.base}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ account: 'victim@corp.test', nickname: 'Victim', password: 'victim-pass-1' }),
    });
    assert.equal(local.status, 201);
    const localUser = (await local.json()).user;

    const admin = await adminToken(server.base);
    await putSettings(server.base, admin, ssoPayload(idp, { adminSubjects: [] }));

    const { callback } = await beginLogin(server.base, { next: '/' });
    const code = /#sso_code=([A-Za-z0-9_-]+)/.exec(callback.headers.get('location'))[1];
    const exchanged = await fetch(`${server.base}/api/auth/sso/exchange`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }),
    });
    assert.equal(exchanged.status, 200);
    const ssoUser = (await exchanged.json()).user;

    // 新建独立 SSO 账号，绝不复用/覆盖本地同邮箱账号。
    assert.notEqual(ssoUser.id, localUser.id);
    assert.equal(ssoUser.source, 'sso');
    assert.equal(ssoUser.role, 'user');

    // 本地账号仍可用密码登录，令牌仍然有效（未被接管或改密）。
    const localLogin = await fetch(`${server.base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ account: 'victim@corp.test', password: 'victim-pass-1' }),
    });
    assert.equal(localLogin.status, 200);
    assert.equal((await localLogin.json()).user.id, localUser.id);
  } finally {
    await server.stop();
    await idp.stop();
  }
});

test('停用的 SSO 账号登录为 account_disabled', async () => {
  const idp = await startMockIdp({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  const server = await firstServer({ OIDC_ALLOW_INSECURE_HTTP: '1', seed: { admins: [ROOT_ADMIN] } }, idp);
  try {
    const token = await adminToken(server.base);
    await putSettings(server.base, token, ssoPayload(idp, { adminSubjects: [] }));

    // 先成功登录一次建号。
    const first = await beginLogin(server.base, { next: '/' });
    const firstCode = /#sso_code=([A-Za-z0-9_-]+)/.exec(first.callback.headers.get('location'))[1];
    const firstExchange = await fetch(`${server.base}/api/auth/sso/exchange`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: firstCode }),
    });
    const userId = (await firstExchange.json()).user.id;

    // 管理员停用该账号。
    const disabled = await fetch(`${server.base}/api/admin/users/${userId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ disabled: true }),
    });
    assert.equal(disabled.status, 200);

    const second = await beginLogin(server.base, { next: '/' });
    assert.equal(second.callback.status, 302);
    assert.match(second.callback.headers.get('location'), /auth_error=account_disabled/);
  } finally {
    await server.stop();
    await idp.stop();
  }
});

// ---------- 管理端 + 端到端锁定 ----------

test('任何响应、审计与数据库都不含 clientSecret 明文', async (t) => {
  if (!databaseOrSkip(t)) return;
  const idp = await startMockIdp({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  const server = await firstServer({ OIDC_ALLOW_INSECURE_HTTP: '1', seed: { admins: [ROOT_ADMIN] } }, idp);
  try {
    const token = await adminToken(server.base);
    const saved = await putSettings(server.base, token, ssoPayload(idp));
    assert.equal(saved.status, 200);
    const savedText = await saved.text();
    assert.ok(!savedText.includes(CLIENT_SECRET));

    const settings = await fetch(`${server.base}/api/admin/settings`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(settings.status, 200);
    const settingsText = await settings.text();
    assert.ok(!settingsText.includes(CLIENT_SECRET), 'GET /api/admin/settings must not leak the secret');
    const settingsBody = JSON.parse(settingsText);
    assert.equal(settingsBody.sso.hasClientSecret, true);
    assert.equal(settingsBody.sso.clientSecretEnc, undefined);

    // 走一遍真实登录，确认运行期日志与审计也不带 secret。
    const { callback } = await beginLogin(server.base, { next: '/' });
    assert.match(callback.headers.get('location'), /#sso_code=/);

    const events = await fetch(`${server.base}/api/admin/events`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(events.status, 200);
    const eventsText = await events.text();
    assert.ok(eventsText.includes('auth.sso_login'), 'sso login must be audited');
    assert.ok(!eventsText.includes(CLIENT_SECRET));

    // 数据库里只有密文（响应返回即已提交，无需等待）。
    const { openStore } = require('../src/store');
    const store = openStore(server.database);
    let raw;
    try {
      await store.connect({ timeoutMs: 5000, retryMs: 200 });
      raw = JSON.stringify(await store.readAll());
    } finally {
      await store.close();
    }
    assert.ok(!raw.includes(CLIENT_SECRET), 'the database must never store the plaintext secret');
    const { openStore: reopen } = require('../src/store');
    const verify = reopen(server.database);
    let storedSso;
    try {
      await verify.connect({ timeoutMs: 5000, retryMs: 200 });
      storedSso = (await verify.readAll()).settings.sso;
    } finally {
      await verify.close();
    }
    assert.equal(typeof storedSso.clientSecretEnc, 'string');
    assert.ok(storedSso.clientSecretEnc.startsWith('v1:'));
    assert.equal(storedSso.clientSecret, undefined);
  } finally {
    await server.stop();
    await idp.stop();
  }
});

test('丢失 master.key 时登录返回 discovery_failed 而不是崩溃', async () => {
  const idp = await startMockIdp({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  const server = await firstServer({ OIDC_ALLOW_INSECURE_HTTP: '1', seed: { admins: [ROOT_ADMIN] } }, idp);
  try {
    const token = await adminToken(server.base);
    assert.equal((await putSettings(server.base, token, ssoPayload(idp))).status, 200);
    // 等落盘后再换掉密钥文件，等价于运维丢了 master.key。
    await new Promise((resolve) => setTimeout(resolve, 300));
    fs.writeFileSync(path.join(server.dataDir, 'master.key'), crypto.randomBytes(32));

    const login = await fetch(`${server.base}/api/auth/oidc/login?next=/`, { redirect: 'manual' });
    assert.equal(login.status, 302);
    assert.match(login.headers.get('location'), /^\/\?auth_error=discovery_failed$/);

    // 服务仍然存活。
    const health = await fetch(`${server.base}/api/health`);
    assert.equal(health.status, 200);
  } finally {
    await server.stop();
    await idp.stop();
  }
});

async function adminToken(base, account = ROOT_ADMIN.account) {
  // 管理员已由 seed 预置，直接登录拿令牌。
  const login = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ account, password: 'root-pass-1' }),
  });
  assert.equal(login.status, 200);
  return (await login.json()).access_token;
}

function ssoPayload(idp, overrides = {}) {
  return {
    enabled: true,
    providerName: 'Mock IdP',
    issuer: idp.issuer,
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    scope: 'openid profile email',
    autoCreateUsers: true,
    allowedEmailDomains: [],
    adminSubjects: ['mock-subject'],
    adminEmails: [],
    ...overrides,
  };
}

async function putSettings(base, token, payload) {
  return fetch(`${base}/api/admin/settings/sso`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  });
}

test('管理端保存 SSO 设置、测试连接，并隐藏 secret', async () => {
  const idp = await startMockIdp({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  const server = await firstServer({ OIDC_ALLOW_INSECURE_HTTP: '1', seed: { admins: [ROOT_ADMIN] } }, idp);
  try {
    const token = await adminToken(server.base);

    const rejected = await putSettings(server.base, token, ssoPayload(idp, { scope: 'profile email' }));
    assert.equal(rejected.status, 400);
    assert.match((await rejected.json()).error_description, /openid/);

    const saved = await putSettings(server.base, token, ssoPayload(idp));
    assert.equal(saved.status, 200);
    const body = await saved.json();
    assert.equal(body.sso.enabled, true);
    assert.equal(body.sso.hasClientSecret, true);
    assert.equal(body.sso.configured, true);
    assert.ok(!JSON.stringify(body).includes(CLIENT_SECRET), 'response must not leak the client secret');

    const tested = await fetch(`${server.base}/api/admin/settings/sso/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ issuer: idp.issuer, clientId: CLIENT_ID }),
    });
    assert.equal(tested.status, 200);
    const probe = await tested.json();
    assert.equal(probe.ok, true);
    assert.equal(probe.issuer, idp.issuer);

    // 未认证 / 非管理员不得改设置。
    const anonymous = await fetch(`${server.base}/api/admin/settings/sso`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ssoPayload(idp)),
    });
    assert.equal(anonymous.status, 401);
  } finally {
    await server.stop();
    await idp.stop();
  }
});

test('域名白名单拒绝时回调返回 not_allowed', async () => {
  const idp = await startMockIdp({
    clientId: CLIENT_ID, clientSecret: CLIENT_SECRET,
    claims: { sub: 'outside-sub', email: 'user@blocked.test', email_verified: true },
  });
  const server = await firstServer({ OIDC_ALLOW_INSECURE_HTTP: '1', seed: { admins: [ROOT_ADMIN] } }, idp);
  try {
    const token = await adminToken(server.base);
    const saved = await putSettings(server.base, token, ssoPayload(idp, { allowedEmailDomains: ['corp.test'] }));
    assert.equal(saved.status, 200);

    const { callback } = await beginLogin(server.base, { next: '/' });
    assert.equal(callback.status, 302);
    assert.match(callback.headers.get('location'), /auth_error=not_allowed/);
  } finally {
    await server.stop();
    await idp.stop();
  }
});

test('只会 SSO 登录的端到端：adminSubjects 提权后关闭密码登录', async () => {
  const idp = await startMockIdp({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  const server = await firstServer({ OIDC_ALLOW_INSECURE_HTTP: '1', seed: { admins: [ROOT_ADMIN] } }, idp);
  try {
    const token = await adminToken(server.base);
    await putSettings(server.base, token, ssoPayload(idp, { adminSubjects: [] }));

    // 普通用户先登录一次，确认 SSO 账号落地。
    const first = await beginLogin(server.base, { next: '/' });
    const firstCode = /#sso_code=([A-Za-z0-9_-]+)/.exec(first.callback.headers.get('location'))[1];
    const firstExchange = await fetch(`${server.base}/api/auth/sso/exchange`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: firstCode }),
    });
    assert.equal(firstExchange.status, 200);
    const firstUser = (await firstExchange.json()).user;
    assert.equal(firstUser.source, 'sso');

    // 没有 SSO 管理员时关闭密码登录必须 409。
    const denied = await fetch(`${server.base}/api/admin/settings/login-methods`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ password: false, register: false, huawei: false }),
    });
    assert.equal(denied.status, 409);
    assert.equal((await denied.json()).error, 'lockout_risk');

    // 把该 SSO 用户提升为管理员（adminSubjects 命中），重新登录后成为 admin。
    await putSettings(server.base, token, ssoPayload(idp, { adminSubjects: ['mock-subject'] }));
    const second = await beginLogin(server.base, { next: '/' });
    const secondCode = /#sso_code=([A-Za-z0-9_-]+)/.exec(second.callback.headers.get('location'))[1];
    const adminExchange = await fetch(`${server.base}/api/auth/sso/exchange`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: secondCode }),
    });
    assert.equal(adminExchange.status, 200);
    assert.equal((await adminExchange.json()).user.id, firstUser.id);

    // 现在有 SSO 管理员，关闭密码登录成功。
    const closed = await fetch(`${server.base}/api/admin/settings/login-methods`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ password: false, register: false, huawei: false }),
    });
    assert.equal(closed.status, 200);

    // /api/auth/config 只剩 sso。
    const authConfig = await (await fetch(`${server.base}/api/auth/config`)).json();
    assert.deepEqual(authConfig.methods, { password: false, register: false, huawei: false, sso: true });
    assert.equal(authConfig.sso.loginUrl, '/api/auth/oidc/login');

    // 密码登录被拒。
    const passwordLogin = await fetch(`${server.base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ account: 'root@corp.test', password: 'root-pass-1' }),
    });
    assert.equal(passwordLogin.status, 403);
    assert.equal((await passwordLogin.json()).error, 'login_method_disabled');
  } finally {
    await server.stop();
    await idp.stop();
  }
});

test('上游 /token 等待期间管理员关闭 SSO：回调不得创建用户或签发 sso_code', async (t) => {
  if (!databaseOrSkip(t)) return;
  const idp = await startMockIdp({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  const server = await firstServer({ OIDC_ALLOW_INSECURE_HTTP: '1', seed: { admins: [ROOT_ADMIN] } }, idp);
  try {
    const token = await adminToken(server.base);
    assert.equal((await putSettings(server.base, token, ssoPayload(idp))).status, 200);

    // 发起登录并拿到 IdP 回调地址，先不回调。
    const login = await fetch(`${server.base}/api/auth/oidc/login?next=/admin`, { redirect: 'manual' });
    assert.equal(login.status, 302);
    const jar = cookieFrom(login);
    const authorize = await fetch(login.headers.get('location'), { redirect: 'manual' });
    const callbackUrl = authorize.headers.get('location');

    // 挂起上游 /token 响应，让回调停在 await 上（入口检查此时仍是 enabled）。
    const release = idp.blockTokenEndpoint();
    const callbackPromise = fetch(callbackUrl, { redirect: 'manual', headers: { cookie: jar } });
    callbackPromise.catch(() => {});

    // 等回调真正进入上游 /token 等待之后，再关闭 SSO。
    await waitFor(() => idp.tokenPending, 'callback should be parked on the upstream token exchange');
    assert.equal((await putSettings(server.base, token, ssoPayload(idp, { enabled: false }))).status, 200);

    // 释放上游响应：回调必须在用户映射与发码之前复核实时开关。
    release();
    const callback = await callbackPromise;
    assert.equal(callback.status, 302);
    const location = callback.headers.get('location');
    assert.match(location, /^\/admin\?auth_error=sso_disabled$/);
    assert.ok(!location.includes('sso_code='), 'callback must not mint an sso_code after SSO was disabled');
    assert.equal(idp.lastTokenRequest !== null, true, 'the upstream token endpoint must have been called');

    // 不创建、不提升任何 SSO 用户（响应返回即已提交，直接读库）。
    const { openStore } = require('../src/store');
    const store = openStore(server.database);
    let users;
    try {
      await store.connect({ timeoutMs: 5000, retryMs: 200 });
      users = (await store.readAll()).users;
    } finally {
      await store.close();
    }
    const ssoUsers = users.filter((item) => item.ssoIssuer || item.ssoSubject);
    assert.deepEqual(ssoUsers, [], 'disabled SSO must not create or promote SSO users');
  } finally {
    await server.stop();
    await idp.stop();
  }
});

/** 有界轮询直到 check() 为真，避免固定 sleep。 */
async function waitFor(check, message, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.fail(`timed out waiting: ${message}`);
}
