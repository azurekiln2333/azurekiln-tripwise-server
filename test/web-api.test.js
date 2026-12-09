'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadApi, response } = require('./helpers/web-sandbox');

const healthy = () => response(200, { status: 'ok', service: 'tripwise', authMode: 'local' });
const user = { id: 'u-1', account: 'user@example.com', nickname: '旅人', source: 'sso', role: 'admin' };
const tokens = { access_token: 'test-access', refresh_token: 'test-refresh', expires_in: 120, user };

test('browser sandbox loads the client and connects to a healthy API', async () => {
  const { TW, requests } = loadApi({ fetchImpl: healthy });
  assert.equal((await TW.connect()).mode, 'remote');
  assert.equal(requests[0].url, 'http://localhost:17652/api/health');
  assert.equal(TW.session(), null);
  assert.equal(typeof TW.authConfig, 'function');
  assert.equal('sso' in TW, false, '浏览器端 SSO 入口存储已移除，改由管理设置与服务端配置');
});

test('http pages use their own origin and ignore a stale saved base', async () => {
  const { TW, requests, localStorage } = loadApi({ href: 'https://trip.example.com/', fetchImpl: healthy,
    storage: { 'tw.base': JSON.stringify('http://localhost:17652') } });
  const c = await TW.connect();
  assert.equal(c.base, 'https://trip.example.com');
  assert.equal(c.sameOrigin, true);
  assert.equal(c.explicitBase, false);
  assert.equal(requests[0].url, c.base + '/api/health');
  assert.equal(JSON.parse(localStorage.getItem('tw.base')), 'http://localhost:17652');
});

test('only an explicit api override is saved', async () => {
  const { TW, localStorage } = loadApi({ href: 'https://trip.example.com/?api=https%3A%2F%2Fapi.example.com%2F', fetchImpl: healthy });
  const c = await TW.connect();
  assert.equal(c.base, 'https://api.example.com');
  assert.equal(c.explicitBase, true);
  assert.equal(c.sameOrigin, false);
  assert.equal(JSON.parse(localStorage.getItem('tw.base')), c.base);
});

test('an unreachable http service stays offline without touching demo data', async () => {
  const { TW, localStorage } = loadApi({ href: 'https://trip.example.com/', fetchImpl: async () => { throw new Error('unreachable'); },
    storage: { 'tw.session.demo': JSON.stringify({ access_token: 'demo-old' }) } });
  const before = localStorage.snapshot();
  assert.equal((await TW.connect()).mode, 'offline');
  assert.equal(TW.session(), null);
  await assert.rejects(TW.get('/api/trips'), { code: 'offline', status: 0 });
  assert.deepEqual(localStorage.snapshot(), before);
});

test('demo requires a query or a tab-scoped explicit opt-in', async () => {
  const api = loadApi({ href: 'https://trip.example.com/?demo=1' });
  assert.equal((await api.TW.connect()).mode, 'demo');
  assert.equal(api.requests.length, 0);
  api.context.fetch = async () => healthy();
  assert.equal((await api.TW.leaveDemo()).mode, 'remote');
  assert.equal(api.location.search, '');
  assert.equal((await api.TW.useDemo()).mode, 'demo');
  assert.equal(api.sessionStorage.getItem('tw.demo.optin'), '1');
  assert.equal(api.localStorage.getItem('tw.demo.optin'), null);
  assert.equal((await api.TW.leaveDemo()).mode, 'remote');
});

test('a local file may enter demo when localhost is unreachable', async () => {
  const { TW, requests } = loadApi({ href: 'file:///C:/web/index.html' });
  assert.equal((await TW.connect()).mode, 'demo');
  assert.equal(requests[0].url, 'http://localhost:17652/api/health');
});

test('SSO code is captured synchronously, exchanged once without bearer, and persisted', async () => {
  const api = loadApi({ href: 'https://trip.example.com/?x=1#sso_code=one-time&keep=yes',
    fetchImpl: (url) => url.endsWith('/health') ? healthy() : response(200, tokens) });
  assert.equal(api.location.hash, '#keep=yes');
  assert.equal(api.location.search, '?x=1');
  assert.equal(api.replacements.length, 1);
  await api.TW.connect();
  const [a, b] = await Promise.all([api.TW.finishSsoReturn(), api.TW.finishSsoReturn()]);
  assert.equal(a.ok, true);
  assert.equal(b.user.id, user.id);
  assert.equal(api.TW.session().user.role, 'admin');
  const exchange = api.requests.filter((r) => r.url.endsWith('/sso/exchange'));
  assert.equal(exchange.length, 1);
  assert.equal(exchange[0].method, 'POST');
  assert.equal(exchange[0].body, JSON.stringify({ code: 'one-time' }));
  assert.equal(exchange[0].headers.Authorization, undefined);
  assert.equal(await api.TW.finishSsoReturn(), null);
  assert.equal(JSON.parse(api.localStorage.getItem('tw.session.remote@https://trip.example.com')).user.id, user.id);
});

test('SSO errors remove only callback parameters and map to safe Chinese copy', async () => {
  const api = loadApi({ href: 'https://trip.example.com/admin?auth_error=state_mismatch&x=1#/trips' });
  assert.equal(api.location.search, '?x=1');
  assert.equal(api.location.hash, '#/trips');
  const result = await api.TW.finishSsoReturn();
  assert.equal(result.message, api.TW.SSO_ERRORS.state_mismatch);
  assert.equal(await api.TW.finishSsoReturn(), null);
  const unknown = loadApi({ href: 'https://trip.example.com/?auth_error=__proto__' });
  assert.equal((await unknown.TW.finishSsoReturn()).message, 'SSO 登录失败，请重试或联系管理员');
});

test('SSO exchange failures never establish a session or retry the consumed code', async () => {
  const api = loadApi({ href: 'https://trip.example.com/#sso_code=expired', fetchImpl: (url) => url.endsWith('/health')
    ? healthy() : response(400, { error: 'invalid_grant', error_description: 'untrusted provider detail' }) });
  await api.TW.connect();
  assert.equal((await api.TW.finishSsoReturn()).message, api.TW.SSO_ERRORS.invalid_grant);
  assert.equal(api.TW.session(), null);
  assert.equal(await api.TW.finishSsoReturn(), null);
  const offline = loadApi({ href: 'https://trip.example.com/#sso_code=lost' });
  await offline.TW.connect();
  assert.equal((await offline.TW.finishSsoReturn()).code, 'offline');
  assert.equal(offline.requests.length, 1);
});

test('SSO navigation only accepts the two server-whitelisted destinations', async () => {
  const api = loadApi({ href: 'https://trip.example.com/', fetchImpl: healthy });
  await api.TW.connect();
  api.TW.ssoLogin('/admin');
  assert.equal(api.assignments[0], 'https://trip.example.com/api/auth/oidc/login?next=%2Fadmin');
  api.TW.ssoLogin('https://evil.example');
  assert.equal(api.assignments[1], 'https://trip.example.com/api/auth/oidc/login?next=%2F');
});

test('auth config caches, supports force and reconnect, and never falls back to hidden methods', async () => {
  let calls = 0;
  const api = loadApi({ href: 'https://trip.example.com/', fetchImpl: (url) => {
    if (url.endsWith('/health')) return healthy();
    calls++;
    return response(200, { authMode: 'local', methods: { password: true, register: false, huawei: true, sso: false }, sso: null });
  } });
  await api.TW.connect();
  assert.equal((await api.TW.authConfig()).methods.huawei, true);
  await api.TW.authConfig();
  assert.equal(calls, 1);
  await api.TW.authConfig({ force: true });
  assert.equal(calls, 2);
  await api.TW.connect();
  await api.TW.authConfig();
  assert.equal(calls, 3);
  api.context.fetch = async () => response(404, { error: 'not_found' });
  await assert.rejects(api.TW.authConfig({ force: true }), { code: 'not_found' });
  api.context.fetch = async () => response(503, { error: 'unavailable' });
  await assert.rejects(api.TW.authConfig({ force: true }), { code: 'unavailable' });
  await api.TW.useDemo();
  assert.equal((await api.TW.authConfig()).methods.huawei, false);
});

test('account_disabled clears sessions and notifies auth loss with the exact reason', async () => {
  const api = loadApi({ fetchImpl: (url) => url.endsWith('/health') ? healthy()
    : url.endsWith('/login') ? response(200, tokens)
      : response(403, { error: 'account_disabled' }) });
  await api.TW.connect();
  await api.TW.login('user@example.com', 'testing');
  const lost = [];
  api.TW.onAuthLost((e) => lost.push(e.code));
  await assert.rejects(api.TW.get('/api/me'), { status: 403, code: 'account_disabled', message: api.TW.SSO_ERRORS.account_disabled });
  assert.deepEqual(lost, ['account_disabled']);
  assert.equal(api.TW.session(), null);
});

for (const invalidation of ['logout', 'new login', 'service switch']) {
  test(`a delayed refresh cannot restore or overwrite the session after ${invalidation}`, async () => {
    let releaseRefresh;
    let refreshStarted;
    const refreshObserved = new Promise((resolve) => { refreshStarted = resolve; });
    const api = loadApi({ href: 'https://trip.example.com/', fetchImpl: async (url, options = {}) => {
      if (url.endsWith('/health')) return healthy();
      if (url.endsWith('/login')) return response(200, tokens);
      if (url.endsWith('/refresh')) {
        refreshStarted();
        return new Promise((resolve) => { releaseRefresh = resolve; });
      }
      if (url.endsWith('/me')) return response(401, { error: 'invalid_token' });
      if (url.endsWith('/logout')) return response(200, { ok: true });
      if (url.startsWith('https://other.example.com/api/health')) return healthy();
      throw new Error(`Unexpected request: ${url} ${options.method || 'GET'}`);
    } });
    await api.TW.connect();
    await api.TW.login('user@example.com', 'testing');
    const pendingRequest = api.TW.get('/api/me');
    await refreshObserved;

    if (invalidation === 'logout') {
      await api.TW.logout();
    } else if (invalidation === 'new login') {
      await api.TW.login('user@example.com', 'new-password');
    } else {
      await api.TW.connect('https://other.example.com');
    }
    const current = api.TW.session();
    releaseRefresh(response(200, { ...tokens, access_token: 'stale-refresh-access', refresh_token: 'stale-refresh-token' }));
    await assert.rejects(pendingRequest, { code: 'session_changed', status: 0 });

    if (invalidation === 'logout') {
      assert.equal(api.TW.session(), null);
      assert.equal(api.localStorage.getItem('tw.session.remote@https://trip.example.com'), null);
    } else if (invalidation === 'new login') {
      assert.equal(api.TW.session().access_token, current.access_token);
      assert.equal(api.TW.session().access_token, tokens.access_token);
      assert.equal(JSON.parse(api.localStorage.getItem('tw.session.remote@https://trip.example.com')).refresh_token, tokens.refresh_token);
    } else {
      assert.equal(api.TW.conn().base, 'https://other.example.com');
      assert.equal(api.TW.session(), null);
      assert.equal(JSON.parse(api.localStorage.getItem('tw.session.remote@https://trip.example.com')).access_token, tokens.access_token);
    }
  });
}

test('a 401 that lands after the shared refresh retries once with the rotated token', async () => {
  const rotated = { ...tokens, access_token: 'rotated-access', refresh_token: 'rotated-refresh' };
  let releaseLate;
  let lateStarted;
  const lateObserved = new Promise((resolve) => { lateStarted = resolve; });
  const api = loadApi({ href: 'https://trip.example.com/', fetchImpl: async (url, options = {}) => {
    const auth = (options.headers || {}).Authorization;
    if (url.endsWith('/health')) return healthy();
    if (url.endsWith('/login')) return response(200, tokens);
    if (url.endsWith('/refresh')) return response(200, rotated);
    if (url.endsWith('/me')) return auth === 'Bearer rotated-access' ? response(200, { user }) : response(401, { error: 'invalid_token' });
    if (url.endsWith('/trips/slow')) {
      if (auth === 'Bearer rotated-access') return response(200, { trips: [{ id: 't-1' }] });
      lateStarted();
      return new Promise((resolve) => { releaseLate = resolve; });
    }
    throw new Error(`Unexpected request: ${url} ${options.method || 'GET'}`);
  } });
  await api.TW.connect();
  await api.TW.login('user@example.com', 'testing');
  const lost = [];
  api.TW.onAuthLost((e) => lost.push(e.code));
  // A 与 B 同时带旧令牌发出，同一身份共享一次 refresh
  const a = api.TW.get('/api/me');
  const b = api.TW.get('/api/trips/slow');
  await lateObserved;
  assert.equal((await a).user.id, user.id);
  assert.equal(api.TW.session().access_token, 'rotated-access');
  // B 的 401 在刷新完成后才到达：用当前令牌重试一次，不得判为过期或会话变更
  releaseLate(response(401, { error: 'invalid_token' }));
  assert.deepEqual(await b, { trips: [{ id: 't-1' }] });
  const refreshCalls = api.requests.filter((r) => r.url.endsWith('/api/auth/refresh'));
  const slowCalls = api.requests.filter((r) => r.url.endsWith('/api/trips/slow'));
  assert.equal(refreshCalls.length, 1);
  assert.equal(slowCalls.length, 2);
  assert.equal(slowCalls.at(-1).headers.Authorization, 'Bearer rotated-access');
  assert.deepEqual(lost, []);
  assert.equal(api.TW.session().access_token, 'rotated-access');
  assert.equal(JSON.parse(api.localStorage.getItem('tw.session.remote@https://trip.example.com')).access_token, 'rotated-access');
});

test('a retried request still fails as a session change when the identity moved on', async () => {
  const rotated = { ...tokens, access_token: 'rotated-access', refresh_token: 'rotated-refresh' };
  const other = { id: 'u-2', account: 'other@example.com', nickname: '另一位', source: 'local' };
  const otherTokens = { access_token: 'other-access', refresh_token: 'other-refresh', expires_in: 120, user: other };
  let releaseLate;
  let lateStarted;
  const lateObserved = new Promise((resolve) => { lateStarted = resolve; });
  let logins = 0;
  const api = loadApi({ href: 'https://trip.example.com/', fetchImpl: async (url, options = {}) => {
    const auth = (options.headers || {}).Authorization;
    if (url.endsWith('/health')) return healthy();
    if (url.endsWith('/login')) return response(200, logins++ === 0 ? tokens : otherTokens);
    if (url.endsWith('/refresh')) return response(200, rotated);
    if (url.endsWith('/me')) return auth === 'Bearer rotated-access' ? response(200, { user }) : response(401, { error: 'invalid_token' });
    if (url.endsWith('/trips/slow')) {
      lateStarted();
      return new Promise((resolve) => { releaseLate = resolve; });
    }
    throw new Error(`Unexpected request: ${url} ${options.method || 'GET'}`);
  } });
  await api.TW.connect();
  await api.TW.login('user@example.com', 'testing');
  const lost = [];
  api.TW.onAuthLost((e) => lost.push(e.code));
  const a = api.TW.get('/api/me');
  const b = api.TW.get('/api/trips/slow');
  await lateObserved;
  assert.equal((await a).user.id, user.id);
  // 令牌轮换后重新登录了另一个账号：旧请求的 401 不得用新账号令牌重放
  await api.TW.login('other@example.com', 'testing');
  assert.equal(api.TW.session().user.id, other.id);
  releaseLate(response(401, { error: 'invalid_token' }));
  await assert.rejects(b, { code: 'session_changed', status: 0 });
  assert.equal(api.requests.filter((r) => r.url.endsWith('/api/trips/slow')).length, 1);
  assert.deepEqual(lost, []);
  assert.equal(api.TW.session().user.id, other.id);
  assert.equal(JSON.parse(api.localStorage.getItem('tw.session.remote@https://trip.example.com')).access_token, 'other-access');
});

test('a body delayed past the token rotation is not reported as a session change', async () => {
  const rotated = { ...tokens, access_token: 'rotated-access', refresh_token: 'rotated-refresh' };
  let releaseSlow;
  let slowStarted;
  const slowObserved = new Promise((resolve) => { slowStarted = resolve; });
  const api = loadApi({ href: 'https://trip.example.com/', fetchImpl: async (url, options = {}) => {
    if (url.endsWith('/health')) return healthy();
    if (url.endsWith('/login')) return response(200, tokens);
    if (url.endsWith('/refresh')) return response(200, rotated);
    if (url.endsWith('/me')) {
      const auth = (options.headers || {}).Authorization;
      return auth === 'Bearer rotated-access'
        ? response(200, { user })
        : response(401, { error: 'invalid_token' });
    }
    if (url.endsWith('/trips/slow')) {
      slowStarted();
      return new Promise((resolve) => { releaseSlow = resolve; });
    }
    throw new Error(`Unexpected request: ${url} ${options.method || 'GET'}`);
  } });
  await api.TW.connect();
  await api.TW.login('user@example.com', 'testing');
  const slow = api.TW.get('/trips/slow');
  await slowObserved;
  assert.equal((await api.TW.get('/api/me')).user.id, user.id);
  assert.equal(api.TW.session().access_token, 'rotated-access');
  releaseSlow(response(200, { trips: [] }));
  assert.deepEqual(await slow, { trips: [] });
  assert.equal(api.requests.filter((r) => r.url.endsWith('/api/auth/refresh')).length, 1);
});

test('a refresh started before a re-login is not shared with the new session', async () => {
  const relogin = { ...tokens, access_token: 'new-access', refresh_token: 'new-refresh' };
  let releaseOldRefresh;
  let oldRefreshStarted;
  const oldRefreshSeen = new Promise((resolve) => { oldRefreshStarted = resolve; });
  let logins = 0;
  const api = loadApi({ href: 'https://trip.example.com/', fetchImpl: async (url, options = {}) => {
    const auth = (options.headers || {}).Authorization;
    if (url.endsWith('/health')) return healthy();
    if (url.endsWith('/login')) return response(200, logins++ === 0 ? tokens : relogin);
    if (url.endsWith('/refresh')) {
      const body = JSON.parse(options.body || '{}');
      // 旧 refresh 令牌挂起：期间用户用同一账号重新登录，旧 rt 因而作废
      if (body.refresh_token === tokens.refresh_token) {
        oldRefreshStarted();
        return new Promise((resolve) => { releaseOldRefresh = resolve; });
      }
      if (body.refresh_token === 'new-refresh') {
        return response(200, { ...relogin, access_token: 'rotated-after-relogin' });
      }
      return response(401, { error: 'invalid_grant' });
    }
    if (url.endsWith('/me')) {
      return auth === 'Bearer new-access' ? response(200, { user }) : response(401, { error: 'invalid_token' });
    }
    if (url.endsWith('/trips/slow')) {
      // B 在重登后发起；rotated-after-relogin 才是当前有效令牌
      if (auth === 'Bearer rotated-after-relogin') return response(200, { trips: [{ id: 't-1' }] });
      return response(401, { error: 'invalid_token' });
    }
    throw new Error(`Unexpected request: ${url} ${options.method || 'GET'}`);
  } });
  await api.TW.connect();
  await api.TW.login('user@example.com', 'testing');
  const lost = [];
  api.TW.onAuthLost((e) => lost.push(e.code));

  // A 用旧凭证刷新，服务端一直没回
  const a = api.TW.get('/api/me');
  await oldRefreshSeen;

  // 期间同一账号交互式重登，拿到 new-rt
  await api.TW.login('user@example.com', 'testing');
  assert.equal(api.TW.session().access_token, 'new-access');

  // B 在重登后发起，其令牌也已失效：必须用 new-rt 重新刷新一次，不得复用挂起的旧 refresh
  assert.deepEqual(await api.TW.get('/api/trips/slow'), { trips: [{ id: 't-1' }] });
  assert.equal(api.TW.session().access_token, 'rotated-after-relogin');

  // 迟到的旧 refresh 返回：不得覆盖或清除新会话
  releaseOldRefresh(response(200, { ...tokens, access_token: 'stale-access', refresh_token: 'stale-refresh' }));
  await assert.rejects(a, { code: 'session_changed' });

  const refreshBodies = api.requests
    .filter((r) => r.url.endsWith('/api/auth/refresh'))
    .map((r) => JSON.parse(r.body || '{}').refresh_token);
  assert.equal(refreshBodies.filter((t) => t === 'new-refresh').length, 1);
  assert.equal(refreshBodies.filter((t) => t === 'stale-refresh').length, 0);
  assert.equal(api.TW.session().access_token, 'rotated-after-relogin');
  assert.deepEqual(lost, []);
  assert.equal(JSON.parse(api.localStorage.getItem('tw.session.remote@https://trip.example.com')).access_token, 'rotated-after-relogin');
});

test('a disabled refresh preserves account_disabled instead of masking it as expiry', async () => {
  const api = loadApi({ fetchImpl: (url) => url.endsWith('/health') ? healthy()
    : url.endsWith('/login') ? response(200, tokens)
      : url.endsWith('/refresh') ? response(403, { error: 'account_disabled' }) : response(401, { error: 'invalid_token' }) });
  await api.TW.connect();
  await api.TW.login('user@example.com', 'testing');
  const lost = [];
  api.TW.onAuthLost((e) => lost.push(e.code));
  await assert.rejects(api.TW.me(), { code: 'account_disabled' });
  assert.deepEqual(lost, ['account_disabled']);
  assert.equal(api.TW.session(), null);
});
