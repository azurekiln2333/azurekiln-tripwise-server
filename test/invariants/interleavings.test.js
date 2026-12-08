'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const databases = require('../helpers/db');
if (databases.bailWithoutDatabase()) return;

// config 按模块加载读取本地 OIDC 开关；必须在 harness 加载前设置。
process.env.OIDC_ALLOW_INSECURE_HTTP = '1';
const { db, call, workspace, gate, reached, deferred, evidence, counterexample, adapter } = require('./harness');
const { startMockIdp } = require('../helpers/mock-idp');
const oidc = require('../../src/oidc');
const oidcRoutes = require('../../src/routes/oidc');
const ssoConfig = require('../../src/sso-config');
const settings = require('../../src/settings');
const apps = require('../../src/app-settings');
const huawei = require('../../src/huawei');

async function oidcWorld(t) {
  const world = await workspace(t);
  const idp = await startMockIdp();
  t.after(() => idp.stop());
  oidc.resetCaches(); oidcRoutes.resetState();
  t.after(() => { oidc.resetCaches(); oidcRoutes.resetState(); });
  const store = ssoConfig.createSsoConfig(db, settings);
  store.save({
    enabled: true, issuer: idp.issuer, clientId: 'tripwise-test-client', clientSecret: 'mock-provider-secret',
    adminSubjects: ['mock-subject'], scope: 'openid profile email',
  });
  await db.flush();
  return { ...world, idp, store };
}

/** 真 PKCE / nonce / RSA 校验；只把即将恢复的 await 包装成可控 gate。 */
async function authorize() {
  const login = await call('GET', '/api/auth/oidc/login?next=/admin');
  assert.equal(login.status, 302);
  assert.ok(login.headers.location && !login.headers.location.includes('auth_error'), JSON.stringify(login));
  const cookie = login.headers['set-cookie'].map((item) => item.split(';')[0]).join('; ');
  const authorization = await fetch(login.headers.location, { redirect: 'manual' });
  assert.equal(authorization.status, 302);
  const target = new URL(authorization.headers.get('location'));
  return { pathname: target.pathname + target.search, cookie };
}

async function callback(grant) {
  return call('GET', grant.pathname, { headers: { cookie: grant.cookie } });
}

function codeOf(response) {
  return /#sso_code=([A-Za-z0-9_-]+)/.exec(response.headers.location || '')?.[1];
}

const awaits = ['discover', 'exchangeCode', 'verifyIdTokenForConfig', 'fetchUserInfo'];
for (const primitive of awaits) {
  for (const conflict of ['disable', 'issuer', 'admin-policy', 'domain-policy']) {
    test(`OIDC callback await ${primitive} vs ${conflict}`, async (t) => {
      const { store } = await oidcWorld(t);
      const grant = await authorize();
      const pause = gate(t, oidc, primitive);
      const pending = callback(grant);
      await reached(pause, pending);
      try {
        if (conflict === 'disable') store.save({ enabled: false });
        if (conflict === 'issuer') store.save({ issuer: 'https://new-issuer.example.test' });
        if (conflict === 'admin-policy') store.save({ adminSubjects: [], adminEmails: [] });
        if (conflict === 'domain-policy') store.save({ allowedEmailDomains: ['restricted.example.test'] });
        await db.flush();
      } finally { pause.release(); }
      const response = await pending;
      pause.restore();
      assert.equal(response.status, 302);
      // 事务必须在第一个 await 之前消费，即使随后失败也不可重用。
      const replay = await callback(grant);
      assert.match(replay.headers.location, /auth_error=transaction_expired/);
      const check = async () => {
        if (conflict === 'admin-policy') {
          assert.equal(db.listUsers().some((user) => user.role === 'admin'), false, 'removed admin policy cannot promote using its stale snapshot');
          const code = codeOf(response);
          if (code) {
            const exchange = await call('POST', '/api/auth/sso/exchange', { body: { code } });
            assert.equal(exchange.status, 200);
            assert.equal(exchange.body.user.role, 'user');
          }
        } else {
          assert.equal(codeOf(response), undefined, JSON.stringify(response));
          assert.equal(db.listUsers().length, 0, 'no user creation/promotion after the conflicting security change');
          if (conflict === 'disable') assert.match(response.headers.location, /auth_error=sso_disabled/);
        }
      };
      if (conflict === 'disable') await check();
      else await t.test('current issuer and policy control the resumed callback', {
        todo: `CE-OIDC-CONFIG: ${primitive}/${conflict}; coordinator assigns product fix`,
      }, () => counterexample(t, `CE-OIDC-CONFIG:${primitive}/${conflict}`, check));
      evidence(t, 'OIDC gate', { primitive, conflict, issuedCode: Boolean(codeOf(response)) });
    });
  }
}

test('OIDC login discovery may not create local credentials after a switch conflict', async (t) => {
  const { store } = await oidcWorld(t);
  const pause = gate(t, oidc, 'discover');
  const pending = call('GET', '/api/auth/oidc/login?next=/admin');
  await reached(pause, pending);
  try { store.save({ enabled: false }); await db.flush(); }
  finally { pause.release(); }
  const login = await pending;
  pause.restore();
  assert.equal(db.listUsers().length, 0);
  // 旧 metadata 的跳转不是本地凭据；即使继续回调也必须拒绝。
  if (!login.headers.location.includes('auth_error')) {
    const authorization = await fetch(login.headers.location, { redirect: 'manual' });
    const target = new URL(authorization.headers.get('location'));
    const cookie = login.headers['set-cookie'].map((item) => item.split(';')[0]).join('; ');
    const rejected = await call('GET', target.pathname + target.search, { headers: { cookie } });
    assert.match(rejected.headers.location, /auth_error=sso_disabled/);
    assert.equal(codeOf(rejected), undefined);
  }
});

for (const conflict of ['disable SSO', 'disable owner', 'delete owner']) {
  test(`OIDC one-time exchange rechecks ${conflict} and consumes the grant`, async (t) => {
    const { store } = await oidcWorld(t);
    const response = await callback(await authorize());
    const code = codeOf(response);
    assert.ok(code, JSON.stringify(response));
    const owner = db.listUsers().find((user) => user.ssoSubject === 'mock-subject');
    if (conflict === 'disable SSO') store.save({ enabled: false });
    if (conflict === 'disable owner') { owner.disabled = true; db.saveUser(owner); }
    if (conflict === 'delete owner') db.deleteUser(owner.id);
    await db.flush();
    const rejected = await call('POST', '/api/auth/sso/exchange', { body: { code } });
    assert.ok([400, 403].includes(rejected.status));
    assert.equal(rejected.body.access_token, undefined);
    const replay = await call('POST', '/api/auth/sso/exchange', { body: { code } });
    assert.equal(replay.status, 400);
    assert.equal(replay.body.error, 'invalid_grant');
  });
}

for (const conflict of ['disable method', 'disable owner']) {
  test(`Huawei exchange await vs ${conflict}`, async (t) => {
    await workspace(t);
    apps.save('huawei', { clientId: 'invariant-client', clientSecret: 'invariant-secret' });
    const identity = { unionId: 'invariant-union', openId: 'invariant-open', nickname: 'Awaited identity' };
    const owner = conflict === 'disable owner' ? db.createUser({
      account: 'huawei:existing', source: 'huawei', huaweiUnionId: identity.unionId, huaweiOpenId: identity.openId,
    }) : null;
    await db.flush();
    const provider = apps.huawei();
    const requests = [];
    // 只替换 HTTP 边界；真实 Huawei 兑换、响应解析与身份映射都先完成，再暂停路由 await。
    t.mock.method(globalThis, 'fetch', async (url, options) => {
      requests.push(url);
      if (url === provider.tokenUrl) {
        assert.equal(options.body.get('authorizationCode'), null);
        assert.equal(options.body.get('code'), 'upstream-code');
        assert.equal(options.body.get('client_id'), provider.clientId);
        return new Response(JSON.stringify({ access_token: 'invariant-upstream-access' }));
      }
      assert.equal(url, provider.userInfoUrl);
      assert.equal(options.headers.Authorization, 'Bearer invariant-upstream-access');
      return new Response(JSON.stringify({ union_id: identity.unionId, open_id: identity.openId, display_name: identity.nickname }));
    });
    const pause = gate(t, huawei, 'exchangeAuthorizationCode');
    const pending = call('POST', '/api/auth/huawei', { body: { authorizationCode: 'upstream-code' } });
    await reached(pause, pending);
    try {
      if (owner) { owner.disabled = true; db.saveUser(owner); }
      else { db.load().settings.loginMethods.huawei = false; db.scheduleSave(); }
      await db.flush();
    } finally { pause.release(); }
    const response = await pending;
    pause.restore();
    assert.deepEqual(requests, [provider.tokenUrl, provider.userInfoUrl]);
    assert.equal(response.status, 403);
    assert.equal(response.body.error, owner ? 'account_disabled' : 'login_method_disabled');
    assert.equal(response.body.access_token, undefined);
    assert.equal(response.body.refresh_token, undefined);
    if (!owner) assert.equal(db.listUsers().length, 0);
    evidence(t, 'Huawei gate', { conflict, status: response.status, issuedTokens: false, counterexampleResolvedBy: '98daf8f' });
  });
}

for (const phase of ['before SQL', 'after SQL']) {
  test(`flush await ${phase}: new dirty rows survive the in-flight write`, async (t) => {
    const world = await workspace(t);
    const first = db.createUser({ account: 'first@example.test', nickname: 'before' });
    const entered = deferred();
    const release = deferred();
    let writes = 0;
    const restore = db.__wrapAdapterForTests((write) => async (changes) => {
      writes += 1;
      if (writes !== 1) return write(changes);
      if (phase === 'after SQL') await write(changes);
      entered.resolve(); await release.promise;
      if (phase === 'before SQL') await write(changes);
    });
    t.after(() => { release.resolve(); restore(); });
    const pending = db.flush();
    await reached({ entered: entered.promise }, pending);
    let queued;
    try {
      first.nickname = 'during await'; db.saveUser(first);
      db.createUser({ account: 'second@example.test' });
      queued = db.flush();
    } finally { release.resolve(); }
    await Promise.all([pending, queued]);
    restore();
    assert.equal(writes, 2);
    const remote = await world.readAll();
    assert.deepEqual(remote.users, JSON.parse(JSON.stringify(db.listUsers())));
    await db.close(); await db.init();
    assert.deepEqual(db.listUsers().map((user) => user.account), ['first@example.test', 'second@example.test']);
    assert.equal(db.listUsers()[0].nickname, 'during await');
  });
}

for (const [index, delay] of [200, 500, 1000].entries()) {
  test(`flush retry backoff ${delay}ms await retains concurrent dirty rows`, async (t) => {
    const world = await workspace(t);
    db.createUser({ account: 'retry@example.test' });
    const entered = deferred();
    const release = deferred();
    const failures = index + 1;
    let attempts = 0;
    const restore = db.__wrapAdapterForTests((write) => async (changes) => {
      attempts += 1;
      if (attempts <= failures) throw new Error('injected retry');
      return write(changes);
    });
    const timer = globalThis.setTimeout;
    globalThis.setTimeout = (callback, ms, ...args) => {
      if (ms !== delay || attempts !== failures) return timer(callback, ms, ...args);
      entered.resolve();
      const handle = timer(() => {}, 60000);
      release.promise.then(() => { clearTimeout(handle); callback(...args); });
      return handle;
    };
    t.after(() => { globalThis.setTimeout = timer; release.resolve(); restore(); });
    const pending = db.flush();
    await reached({ entered: entered.promise }, pending);
    try { db.createUser({ account: 'during-retry@example.test' }); }
    finally { globalThis.setTimeout = timer; release.resolve(); }
    await pending;
    await db.flush();
    restore();
    assert.equal(attempts, failures + 2, 'failed attempts, their retry, then the newly dirty batch');
    assert.deepEqual((await world.readAll()).users, JSON.parse(JSON.stringify(db.listUsers())));
    assert.equal(db.isFailed(), false);
  });
}

test('flush verify readAll await: concurrent mutation invalidates the comparison, not the process', async (t) => {
  const world = await workspace(t);
  db.createUser({ account: 'read-race@example.test' });
  const pause = gate(t, adapter(), 'readAll');
  const pending = db.flush();
  await reached(pause, pending);
  try { db.createUser({ account: 'during-read@example.test' }); }
  finally { pause.release(); }
  await pending;
  pause.restore();
  await db.flush();
  assert.equal(db.isFailed(), false);
  assert.deepEqual((await world.readAll()).users, JSON.parse(JSON.stringify(db.listUsers())));
});

test('terminal flush failure poisons queued flushes instead of reporting success', async (t) => {
  const world = await workspace(t);
  db.createUser({ account: 'failed@example.test' });
  let attempts = 0;
  const restore = db.__wrapAdapterForTests(() => async () => { attempts += 1; throw new Error('permanent injected failure'); });
  t.after(restore);
  const first = db.flush();
  const queued = db.flush();
  const results = await Promise.allSettled([first, queued]);
  assert.deepEqual(results.map((result) => result.status), ['rejected', 'rejected']);
  assert.equal(attempts, 4);
  assert.equal(db.isFailed(), true);
  assert.equal((await world.readAll()).users.length, 0);
  restore();
  // 重启从 SQL 读回，而不是从有失败写入的内存中恢复。
  await db.close(); await db.init();
  assert.equal(db.isFailed(), false);
  assert.equal(db.listUsers().length, 0);
});
