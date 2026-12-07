'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { check, gen } = require('../helpers/prop');
const { response } = require('../helpers/web-sandbox');
const { browser } = require('./browser');
const { rejectMutant } = require('./mutants');

const USER = { id: 'u-1', account: 'user@example.test', role: 'user' };
const OTHER = { id: 'u-2', account: 'other@example.test', role: 'user' };
const gate = () => {
  let release;
  const promise = new Promise((resolve) => { release = resolve; });
  return { promise, release };
};

function fakeServer(mutant) {
  const state = { generation: 0, access: '', refresh: '', user: USER, calls: [], pauses: [], late: null };
  const issue = () => {
    state.generation += 1;
    state.access = `access-${state.generation}`;
    state.refresh = `refresh-${state.generation}`;
    return { access_token: state.access, refresh_token: state.refresh, expires_in: 120, user: state.user };
  };
  const api = browser({ href: 'https://trip.example.com/', fetchImpl: async (url, options = {}) => {
    if (url.endsWith('/api/health')) return response(200, { status: 'ok', authMode: 'local' });
    if (url.endsWith('/api/auth/login')) return response(200, issue());
    if (url.endsWith('/api/auth/logout')) return response(200, { revoked: true });
    if (url.endsWith('/api/auth/refresh')) {
      const supplied = JSON.parse(options.body).refresh_token;
      state.calls.push(supplied);
      // 在暂停之前捕获响应，模拟旧会话的成功响应晚于重新登录抵达。
      const result = supplied === state.refresh ? response(200, issue()) : response(401, { error: 'invalid_grant' });
      const pause = state.pauses.shift();
      if (pause) { pause.entered.release(); await pause.release.promise; }
      return result;
    }
    const token = (options.headers.Authorization || '').replace('Bearer ', '');
    if (state.late && url.endsWith('/api/late')) {
      const pause = state.late;
      state.late = null;
      pause.entered.release();
      await pause.release.promise;
      return response(401, { error: 'invalid_token' });
    }
    return token && token === state.access ? response(200, { user: state.user }) : response(401, { error: 'invalid_token' });
  } }, mutant);
  function pauseRefresh() {
    const pause = { entered: gate(), release: gate() };
    state.pauses.push(pause);
    return pause;
  }
  return { state, api, pauseRefresh };
}

async function concurrentRule(mutant) {
  const server = fakeServer(mutant);
  await server.api.TW.connect();
  await server.api.TW.login(USER.account, 'secret123');
  const lost = [];
  server.api.TW.onAuthLost((error) => lost.push(error.code));
  await check('concurrent refresh', gen.int(2, 6), async (count) => {
    server.state.access = '';
    const result = await Promise.all(Array.from({ length: count }, () => server.api.TW.get('/api/me')));
    assert.ok(result.every((item) => item.user.id === USER.id));
    assert.deepEqual(lost, []);
  }, { runs: 5 });
}

test('property: concurrent expired requests all reuse the rotated credentials without losing identity', async () => {
  await concurrentRule();
  await rejectMutant('c5cb7b0', () => concurrentRule({ id: 'c5cb7b0', before: '  function setSession(data) {',
    after: '  function setSession(data) { sessionGeneration++;' }), /session_changed|登录状态已改变/);
  console.log('mutant killed: c5cb7b0 treating rotation as an identity change');
});

async function staleRule(action, mutant) {
  const server = fakeServer(mutant);
  await server.api.TW.connect();
  await server.api.TW.login(USER.account, 'secret123');
  const pause = server.pauseRefresh();
  server.state.access = '';
  const old = server.api.TW.get('/api/me').then((value) => ({ value }), (error) => ({ error }));
  await pause.entered.promise;
  if (action === 'logout') await server.api.TW.logout();
  else if (action === 'switch') await server.api.TW.connect('https://other.example.test');
  else { server.state.user = OTHER; await server.api.TW.login(OTHER.account, 'secret123'); }
  pause.release.release();
  const result = await old;
  assert.equal(result.error && result.error.code, 'session_changed');
  const session = server.api.TW.session();
  assert.equal(session && session.user.id, action === 'relogin' ? OTHER.id : null, 'late refresh resurrected an obsolete session');
}

test('property: refresh responses after logout, re-login or service switch never restore the old session', async () => {
  for (const action of ['logout', 'relogin', 'switch']) await staleRule(action);
  await rejectMutant('48dfda7', () => staleRule('logout', { id: '48dfda7',
    before: '        if (!sameIdentity(expectedSession, expectedSessionGeneration, expectedConnectionGeneration, expectedAuthGeneration)) return false;', after: '' }),
  /late refresh resurrected/);
  console.log('mutant killed: 48dfda7 accepting a stale successful refresh');
});

async function delayed401Rule(mutant) {
  const server = fakeServer(mutant);
  await server.api.TW.connect();
  await server.api.TW.login(USER.account, 'secret123');
  const pause = { entered: gate(), release: gate() };
  server.state.late = pause;
  const delayed = server.api.TW.get('/api/late');
  await pause.entered.promise;
  server.state.access = '';
  await server.api.TW.get('/api/me');
  const count = server.state.calls.length;
  pause.release.release();
  const result = await delayed;
  assert.equal(result.user.id, USER.id);
  assert.equal(server.state.calls.length, count, 'a late 401 must retry the current token without another refresh');
}

test('property: a 401 arriving after another rotation retries the current token exactly once', async () => {
  await delayed401Rule();
  await rejectMutant('30112b9', () => delayed401Rule({ id: '30112b9',
    before: '      const rotated = session && session.access_token !== requestSession.access_token;', after: '      const rotated = false;' }),
  (error) => error.code === 'session_expired' || (error.code === 'ERR_ASSERTION' && /without another refresh/.test(error.message)));
  console.log('mutant killed: 30112b9 refreshing again instead of retrying the current token');
});

async function reloginRule(mutant) {
  const server = fakeServer(mutant);
  await server.api.TW.connect();
  await server.api.TW.login(USER.account, 'secret123');
  const oldPause = server.pauseRefresh();
  server.state.access = '';
  const old = server.api.TW.get('/api/me').catch((error) => error);
  await oldPause.entered.promise;
  await server.api.TW.login(USER.account, 'secret123');
  server.state.access = '';
  const next = server.api.TW.get('/api/me').then((value) => ({ value }), (error) => ({ error }));
  // 放行旧请求前先让新请求经过共享刷新分支；不依赖毫秒 sleep。
  await new Promise((resolve) => setImmediate(resolve));
  oldPause.release.release();
  const [oldResult, nextResult] = await Promise.all([old, next]);
  assert.equal(oldResult.code, 'session_changed');
  assert.ok(nextResult.value, 'a new login must not share an obsolete in-flight refresh');
  assert.equal(nextResult.value.user.id, USER.id);
  assert.equal(server.state.calls.length, 2);
}

test('property: re-login to the same account starts its own refresh generation', async () => {
  await reloginRule();
  await rejectMutant('baf4249/0aad42c', () => reloginRule([
    { id: 'baf4249', before: '        && refreshing.authGeneration === expectedAuthGeneration\n', after: '' },
    { id: '0aad42c', before: '        && sameIdentity(refreshing.session, expectedSessionGeneration, expectedConnectionGeneration, expectedAuthGeneration)) {',
      after: '        && sameIdentity(refreshing.session, expectedSessionGeneration, expectedConnectionGeneration)) {' },
  ]), /must not share an obsolete/);
  console.log('mutant killed: baf4249/0aad42c sharing refresh across login generations (combined equivalent mutant)');
});
