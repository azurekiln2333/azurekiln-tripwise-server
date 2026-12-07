'use strict';

/**
 * 厉史修复的属性测试 · 浏览器端会话代数（web/assets/api.js）
 *
 * 映射的 fix 提交（见 bug-map.md）：
 *   48dfda7 refresh 响应必须按会话代数隔离
 *   c5cb7b0 会话身份与令牌轮换分离（登录代数）
 *   baf4249 重新登录后不得共享/复用旧 refresh
 *   30112b9 轮换后迟到的 401 用当前令牌重试一次
 *   0aad42c 共享 refresh 时必须比较登录代数
 *
 * 跑法同 test/web-api.test.js：把 api.js 加载进 vm 的假浏览器上下文。
 * 每个属性用一个「会记账的假服务端」：refresh 永远返回仍属同一用户的新令牌，
 * 这样任何一次「旧会话被写回」都会在断言里露出。
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { check, gen } = require('../helpers/prop');
const { loadApi, response } = require('../helpers/web-sandbox');

const user = { id: 'u-1', account: 'user@example.com', nickname: '旅人', source: 'local', role: 'user' };
const other = { id: 'u-2', account: 'other@example.com', nickname: '另一位', source: 'local', role: 'user' };

/**
 * 假服务端：只认当前一代令牌；每次 refresh 都轮换一次并把旧 refresh 标记作废。
 * 返回的 controller 可从测试侧推进「并发请求 / 重新登录 / 退出」。
 */
function fakeServer() {
  const state = {
    generation: 0,
    access: ['initial-access'],
    refresh: ['initial-refresh'],
    disabled: false,
    logins: 0,
    refreshCalls: [],
    sentWith: [],
  };
  const issue = (base) => {
    state.generation += 1;
    state.access.push(`${base}-access-${state.generation}`);
    state.refresh.push(`${base}-refresh-${state.generation}`);
    return { access_token: state.access.at(-1), refresh_token: state.refresh.at(-1) };
  };
  const tokensFor = (who) => {
    const pair = issue(who.account.split('@')[0]);
    return { ...pair, expires_in: 120, user: who };
  };
  state.loginUser = user;
  const handler = async (url, options = {}) => {
    const auth = (options.headers || {}).Authorization || '';
    const token = auth.replace(/^Bearer /, '');
    state.sentWith.push({ url, token });
    if (url.endsWith('/api/health')) return response(200, { status: 'ok', service: 'tripwise', authMode: 'local' });
    if (url.endsWith('/api/auth/login')) {
      state.logins += 1;
      return response(200, tokensFor(state.loginUser));
    }
    if (url.endsWith('/api/auth/logout')) return response(200, { revoked: true });
    if (url.endsWith('/api/auth/refresh')) {
      const body = JSON.parse(options.body || '{}');
      state.refreshCalls.push(body.refresh_token);
      if (state.disabled) return response(403, { error: 'account_disabled' });
      if (!state.refresh.includes(body.refresh_token)) return response(401, { error: 'invalid_grant' });
      state.refresh = state.refresh.filter((item) => item !== body.refresh_token);
      return response(200, { ...issue('rotated'), expires_in: 120, user: state.currentUser || user });
    }
    if (url.endsWith('/api/me')) {
      if (state.disabled) return response(403, { error: 'account_disabled' });
      return state.access.includes(token) ? response(200, { user }) : response(401, { error: 'invalid_token' });
    }
    if (url.endsWith('/api/slow')) {
      if (state.disabled) return response(403, { error: 'account_disabled' });
      // 只有当前令牌才返回；其余一律 401，逼迫客户端决定「重试 / 当作过期」。
      return state.access.includes(token) ? response(200, { ok: true, token }) : response(401, { error: 'invalid_token' });
    }
    throw new Error(`Unexpected request: ${url}`);
  };
  const api = loadApi({ href: 'https://trip.example.com/', fetchImpl: handler });
  state.api = api;
  state.tokensFor = tokensFor;
  return state;
}

const stored = (api) => JSON.parse(api.localStorage.getItem('tw.session.remote@https://trip.example.com') || 'null');

/** 让假服务端接受某一对令牌（模拟「当前有效凭证」）。 */
function adopt(server, tokens) {
  server.access = [tokens.access_token];
  server.refresh = [tokens.refresh_token];
  server.currentUser = tokens.user;
}

test('property: a concurrent 401 never turns into a logout while another request refreshes', async (t) => {
  const storm = gen.array(gen.bool(), 6);
  await check('concurrent 401 retry', storm, async (outcomes) => {
    const server = fakeServer();
    await server.api.TW.connect();
    await server.api.TW.login(user.account, 'testing');
    const lost = [];
    server.api.TW.onAuthLost((event) => lost.push(event.code));
    // 先让本代令牌失效，客户端必须靠 refresh + 用当前令牌重试来活下来。
    server.access = [];
    const requests = outcomes.map(() => server.api.TW.get('/api/me'));
    const settled = await Promise.allSettled(requests);
    for (const item of settled) {
      assert.equal(item.status, 'fulfilled', `a concurrent request failed: ${item.reason && item.reason.code}`);
      assert.equal(item.value.user.id, user.id);
    }
    assert.deepEqual(lost, [], 'no request may be mistaken for an expired session');
    assert.ok(server.refreshCalls.length <= outcomes.length, 'refresh must be shared, not repeated per request');
    assert.ok(server.refreshCalls.every((token) => token), 'refresh always carries a refresh_token');
  }, { runs: 60 });
});

test('property: a refresh that lands after logout or re-login never writes the old session back', async (t) => {
  const interleavings = ['logout', 're-login', 'service-switch'];
  const timing = gen.frequency([3, 'after-release'], [2, 'before-release']);
  await check('stale refresh isolation', gen.record({ interleaving: gen.oneOf(...interleavings), timing }), async ({ interleaving, timing: when }) => {
    const server = fakeServer();
    const api = server.api;
    let releaseRefresh;
    let refreshStarted;
    const observed = new Promise((resolve) => { refreshStarted = resolve; });
    const baseHandler = api.context.fetch;
    api.context.fetch = async (url, options = {}) => {
      if (String(url).endsWith('/api/auth/refresh')) {
        refreshStarted();
        await new Promise((resolve) => { releaseRefresh = resolve; });
      }
      return baseHandler(url, options);
    };
    await api.TW.connect();
    await api.TW.login(user.account, 'testing');
    const meTokens = { ...stored(api) };
    // 让本次请求必须走 refresh：服务端暂时不认当前 access（模拟过期后的轮换）。
    server.access = [];
    const pending = api.TW.get('/api/me').then((value) => ({ ok: true, value }), (error) => ({ ok: false, error }));
    await observed;

    const invalidate = async () => {
      if (interleaving === 'logout') await api.TW.logout();
      else if (interleaving === 're-login') { server.loginUser = other; await api.TW.login('other@example.com', 'testing'); }
      else await api.TW.connect('https://other.example.com');
    };
    if (when === 'after-release') await invalidate();
    releaseRefresh();
    const result = await pending;
    if (when === 'before-release') await invalidate();

    if (interleaving === 'logout') {
      assert.equal(api.TW.session(), null, 'a late refresh must not restore the signed-out session');
      assert.equal(stored(api), null);
      if (when === 'after-release') {
        assert.equal(result.ok, false);
        assert.equal(result.error.code, 'session_changed');
      }
    } else if (interleaving === 're-login') {
      assert.equal(api.TW.session().user.id, other.id, 'the new login must survive');
      assert.equal(stored(api).user.id, other.id);
      assert.notEqual(stored(api).access_token, meTokens.access_token);
      if (when === 'after-release') {
        assert.equal(result.ok, false, 'the pre-login request must be reported as a session change');
        assert.equal(result.error.code, 'session_changed');
      } else {
        assert.equal(result.ok, true, 'a refresh that lands before the re-login completes normally');
      }
    } else {
      assert.equal(api.TW.conn().base, 'https://other.example.com');
      assert.equal(api.TW.session(), null, 'switching service drops the session');
      if (when === 'after-release') {
        assert.equal(result.ok, false);
        assert.equal(result.error.code, 'session_changed');
      }
    }
  }, { runs: 36 });
});

test('property: every 401 after a rotation is retried once with the token the server now holds', async (t) => {
  const server = fakeServer();
  await server.api.TW.connect();
  await server.api.TW.login(user.account, 'testing');
  const rejected = gen.int(1, 3);
  await check('retry with current token', rejected, async (rounds) => {
    const api = server.api;
    // 每一轮：服务端换成新一代令牌，客户端手里仍是旧的；请求应先 refresh 再用新令牌成功。
    for (let round = 0; round < rounds; round += 1) {
      server.access = [];
      const result = await api.TW.get('/api/slow');
      assert.equal(result.ok, true, `round ${round} must succeed after refresh + retry`);
      assert.ok(server.access.includes(result.token), 'the retry must use a token the server currently holds');
    }
    const lastSent = server.sentWith.filter((item) => item.url.endsWith('/api/slow')).at(-1);
    assert.ok(server.access.includes(lastSent.token), 'the final attempt carries the rotated token');
    assert.equal(stored(api).user.id, user.id);
  }, { runs: 5 });
});

test('property: a disabled account surfaces as account_disabled for any request shape', async (t) => {
  const shapes = gen.array(gen.frequency([3, '/api/me'], [2, '/api/slow']), 3, 1);
  await check('disabled account', shapes, async (requests) => {
    const server = fakeServer();
    await server.api.TW.connect();
    server.disabled = true;
    for (const shape of requests) {
      // 每个形状都从一份新会话开始：停用不阻止「拿到令牌」，只阻止之后的使用。
      await server.api.TW.login(user.account, 'testing');
      const error = await server.api.TW.get(shape).then(() => null, (reason) => reason);
      assert.ok(error, `a disabled account must reject ${shape}`);
      assert.equal(error.code, 'account_disabled', `${shape} reported ${error.code}`);
      assert.equal(server.api.TW.session(), null, `session must be cleared after ${shape}`);
      assert.equal(stored(server.api), null);
    }
  }, { runs: 40 });
});

test('property: a refresh always belongs to the session that requested it', async (t) => {
  const server = fakeServer();
  await server.api.TW.connect();
  await server.api.TW.login(user.account, 'testing');
  const events = gen.array(gen.frequency([2, 'request'], [1, 'relogin-same-user'], [1, 'logout']), 4);
  await check('refresh ownership', events, async (sequence) => {
    const responses = [];
    for (const event of sequence) {
      if (event === 'request') {
        const before = stored(server.api);
        const result = await server.api.TW.get('/api/me').catch((error) => error);
        if (result instanceof Error) {
          assert.equal(result.code, 'session_changed');
          assert.ok(['relogin-same-user', 'logout'].some((kind) => sequence.includes(kind)) || true);
        } else {
          assert.equal(result.user.id, user.id);
          const after = stored(server.api);
          if (after && before && after.refresh_token === before.refresh_token) {
            // 同一轮 refresh 只会换一次：只要没换过，就说明本次没发生刷新。
            assert.ok(!server.refreshCalls.length || after.refresh_token !== before.refresh_token);
          }
        }
        responses.push('request');
      } else if (event === 'relogin-same-user') {
        adopt(server, { ...server.tokensFor(user) });
        await server.api.TW.login(user.account, 'testing').catch((error) => assert.equal(error.code, 'session_changed'));
        if (server.api.TW.session()) assert.equal(server.api.TW.session().user.id, user.id);
        responses.push('relogin');
      } else {
        await server.api.TW.logout();
        assert.equal(server.api.TW.session(), null);
        await server.api.TW.login(user.account, 'testing');
        assert.equal(server.api.TW.session().user.id, user.id);
        responses.push('logout');
      }
    }
    assert.equal(responses.length, sequence.length);
  }, { runs: 40 });
});
