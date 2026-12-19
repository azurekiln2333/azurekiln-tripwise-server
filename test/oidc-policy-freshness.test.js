'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const databases = require('./helpers/db');
if (databases.bailWithoutDatabase()) return;

process.env.OIDC_ALLOW_INSECURE_HTTP = '1';
const { Router } = require('../src/router');
const { openStore } = require('../src/store');
const db = require('../src/db');
const settings = require('../src/settings');
const oidc = require('../src/oidc');
const oidcRoutes = require('../src/routes/oidc');
const { createSsoConfig } = require('../src/sso-config');
const { startMockIdp } = require('./helpers/mock-idp');
const router = new Router();
oidcRoutes.registerRoutes(router);

// 调用真实路由和 SQL；本文件的响应容器不代替 server.js 的 HTTP 提交屏障测试。
async function call(method, target, body = {}, headers = {}) {
  const url = new URL(target, 'http://policy.test');
  const match = router.match(method, url.pathname);
  assert.ok(match, target);
  const response = { status: 0, headers: {}, body: undefined };
  const ctx = {
    req: { headers: { host: 'policy.test', ...headers }, socket: {} },
    query: Object.fromEntries(url.searchParams), params: match.params, body,
    res: {
      writableEnded: false,
      writeHead(status, values) { response.status = status; response.headers = values; },
      end() { this.writableEnded = true; },
    },
    json(status, value) { response.status = status; response.body = value; this.res.writableEnded = true; },
  };
  for (const handler of match.handlers) await handler(ctx);
  assert.equal(ctx.res.writableEnded, true);
  await db.flush();
  return response;
}

async function world(t) {
  const previous = { DATABASE_URL: process.env.DATABASE_URL, TRIPWISE_STORE_VERIFY: process.env.TRIPWISE_STORE_VERIFY };
  const database = await databases.createDatabase();
  let idp;
  t.after(async () => {
    const errors = [];
    try {
      for (const cleanup of [() => idp?.stop(), () => db.close(), () => database.drop()]) {
        try { await cleanup(); } catch (error) { errors.push(error); }
      }
    } finally {
      oidc.resetCaches();
      oidcRoutes.resetState();
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
    }
    if (errors.length) throw new AggregateError(errors, 'OIDC policy fixture cleanup failed');
  });
  process.env.DATABASE_URL = database.url;
  process.env.TRIPWISE_STORE_VERIFY = '1';
  await db.init();
  oidc.resetCaches();
  oidcRoutes.resetState();
  idp = await startMockIdp();
  const store = createSsoConfig(db, settings);
  store.save({
    enabled: true, issuer: idp.issuer, clientId: 'tripwise-test-client', clientSecret: 'mock-provider-secret',
    adminSubjects: ['mock-subject'], autoCreateUsers: true, allowedEmailDomains: [],
  });
  await db.flush();
  async function snapshot() {
    const reader = openStore(database.url);
    try {
      await reader.connect();
      const rows = await reader.readAll();
      return { users: rows.users, settings: rows.settings, events: rows.events };
    } finally { await reader.close(); }
  }
  return { store, idp, snapshot };
}

async function authorize(login = null) {
  const response = login || await call('GET', '/api/auth/oidc/login?next=/admin');
  assert.equal(response.status, 302);
  assert.doesNotMatch(response.headers.Location, /auth_error/);
  const cookie = response.headers['Set-Cookie'].map((item) => item.split(';')[0]).join('; ');
  const authorization = await fetch(response.headers.Location, { redirect: 'manual' });
  assert.equal(authorization.status, 302);
  const target = new URL(authorization.headers.get('location'));
  return { target: target.pathname + target.search, cookie };
}

const callback = (grant) => call('GET', grant.target, {}, { cookie: grant.cookie });
const codeOf = (response) => /#sso_code=([A-Za-z0-9_-]+)/.exec(response.headers.Location || '')?.[1];

function pause(t, name) {
  const original = oidc[name];
  let entered;
  let release;
  const reached = new Promise((resolve) => { entered = resolve; });
  const blocked = new Promise((resolve) => { release = resolve; });
  let used = false;
  t.mock.method(oidc, name, async function (...args) {
    const result = await original.apply(this, args);
    if (!used) { used = true; entered(); await blocked; }
    return result;
  });
  t.after(release);
  return { reached, release };
}

async function atPause(gate, pending, mutation) {
  try {
    await Promise.race([gate.reached, pending.then(() => { throw new Error('route ended before the real dependency gate'); })]);
    await mutation();
  } finally { gate.release(); }
  return pending;
}

const changes = {
  issuer: { issuer: 'https://new-issuer.example.test' },
  client: { clientId: 'replacement-client' },
  'admin policy': { adminSubjects: [], adminEmails: [] },
  'domain policy': { allowedEmailDomains: ['restricted.example.test'] },
  'auto-create policy': { autoCreateUsers: false },
};

for (const primitive of ['discover', 'exchangeCode', 'verifyIdTokenForConfig', 'fetchUserInfo']) {
  for (const [name, change] of Object.entries(changes)) {
    test(`resumed OIDC ${primitive} obeys current ${name}`, async (t) => {
      const env = await world(t);
      const grant = await authorize();
      const gate = pause(t, primitive);
      const pending = callback(grant);
      let before;
      const response = await atPause(gate, pending, async () => {
        env.store.save(change);
        await db.flush();
        before = await env.snapshot();
      });
      assert.equal(response.status, 302);
      if (name === 'admin policy') {
        assert.ok(codeOf(response), response.headers.Location);
        const exchanged = await call('POST', '/api/auth/sso/exchange', { code: codeOf(response) });
        assert.equal(exchanged.status, 200);
        assert.equal(exchanged.body.user.role, 'user', 'removed policy cannot promote with an old snapshot');
        assert.equal(db.listUsers().some((user) => user.role === 'admin'), false);
      } else {
        assert.equal(codeOf(response), undefined, 'changed trust or policy must not issue a grant');
        assert.match(response.headers.Location, /auth_error=not_allowed/);
        assert.deepEqual(await env.snapshot(), before, 'rejection must preserve users, settings and audit');
      }
      assert.match((await callback(grant)).headers.Location, /auth_error=transaction_expired/);
    });
  }
  test(`unchanged OIDC ${primitive} still completes verified authentication`, async (t) => {
    await world(t);
    const grant = await authorize();
    const gate = pause(t, primitive);
    const response = await atPause(gate, callback(grant), async () => {});
    const code = codeOf(response);
    assert.ok(code, response.headers.Location);
    const exchanged = await call('POST', '/api/auth/sso/exchange', { code });
    assert.equal(exchanged.status, 200);
    assert.equal(exchanged.body.user.role, 'admin');
    assert.equal(typeof exchanged.body.access_token, 'string');
    assert.equal((await call('POST', '/api/auth/sso/exchange', { code })).status, 400);
  });
}

for (const [name, change] of Object.entries(changes).filter(([name]) => name === 'issuer' || name === 'client')) {
  test(`OIDC login discovery cannot retain a stale ${name} transaction`, async (t) => {
    const env = await world(t);
    const gate = pause(t, 'discover');
    const pending = call('GET', '/api/auth/oidc/login?next=/admin');
    const response = await atPause(gate, pending, async () => { env.store.save(change); await db.flush(); });
    assert.match(response.headers.Location, /auth_error=not_allowed/);
    assert.equal(db.listUsers().length, 0);
  });
  test(`one-time OIDC grant rejects a changed ${name}`, async (t) => {
    const env = await world(t);
    const response = await callback(await authorize());
    const code = codeOf(response);
    assert.ok(code);
    env.store.save(change);
    await db.flush();
    const before = await env.snapshot();
    const exchanged = await call('POST', '/api/auth/sso/exchange', { code });
    assert.equal(exchanged.status, 400);
    assert.equal(exchanged.body.error, 'invalid_grant');
    assert.equal(exchanged.body.access_token, undefined);
    assert.deepEqual(await env.snapshot(), before);
    assert.equal((await call('POST', '/api/auth/sso/exchange', { code })).status, 400);
  });
}

test('display-name changes preserve an existing transaction and grant', async (t) => {
  const env = await world(t);
  const grant = await authorize();
  env.store.save({ providerName: 'New display name' });
  await db.flush();
  const response = await callback(grant);
  const code = codeOf(response);
  assert.ok(code);
  env.store.save({ providerName: 'Another display name' });
  await db.flush();
  assert.equal((await call('POST', '/api/auth/sso/exchange', { code })).status, 200);
});

for (const [name, change] of Object.entries(changes).filter(([name]) => name === 'issuer' || name === 'client')) {
  test(`callback rejects a transaction created before a ${name} change`, async (t) => {
    const env = await world(t);
    const grant = await authorize();
    env.store.save(change);
    await db.flush();
    const before = await env.snapshot();
    let discoveryCalls = 0;
    const original = oidc.discover;
    t.mock.method(oidc, 'discover', async (...args) => {
      discoveryCalls += 1;
      // 旧实现调用新 issuer 时即失败，避免测试访问公网；正确实现应在这里之前拒绝。
      if (args[0] !== env.idp.issuer) throw new oidc.OidcError('discovery_failed');
      return original(...args);
    });
    const response = await callback(grant);
    assert.equal(discoveryCalls, 0, 'a stale transaction must be rejected before provider access');
    assert.match(response.headers.Location, /auth_error=not_allowed/);
    assert.deepEqual(await env.snapshot(), before);
    assert.match((await callback(grant)).headers.Location, /auth_error=transaction_expired/);
  });
}

for (const change of ['disable', 'delete', 'demote']) {
  test(`one-time grant uses current account state after ${change}`, async (t) => {
    const env = await world(t);
    const response = await callback(await authorize());
    const code = codeOf(response);
    assert.ok(code);
    const owner = db.listUsers().find((user) => user.ssoSubject === 'mock-subject');
    if (change === 'delete') db.deleteUser(owner.id);
    else {
      if (change === 'disable') owner.disabled = true; else owner.role = 'user';
      db.saveUser(owner);
    }
    await db.flush();
    const before = await env.snapshot();
    const exchanged = await call('POST', '/api/auth/sso/exchange', { code });
    if (change === 'demote') {
      assert.equal(exchanged.status, 200);
      assert.equal(exchanged.body.user.role, 'user');
    } else {
      assert.equal(exchanged.status, change === 'disable' ? 403 : 400);
      assert.equal(exchanged.body.access_token, undefined);
      assert.deepEqual(await env.snapshot(), before);
    }
    assert.equal((await call('POST', '/api/auth/sso/exchange', { code })).status, 400);
  });
}

test('removing promotion policy does not demote an existing administrator', async (t) => {
  const env = await world(t);
  assert.ok(codeOf(await callback(await authorize())));
  const owner = db.listUsers().find((user) => user.ssoSubject === 'mock-subject');
  const grant = await authorize();
  const gate = pause(t, 'fetchUserInfo');
  const response = await atPause(gate, callback(grant), async () => {
    env.store.save({ adminSubjects: [], adminEmails: [] });
    await db.flush();
  });
  const exchanged = await call('POST', '/api/auth/sso/exchange', { code: codeOf(response) });
  assert.equal(exchanged.status, 200);
  assert.equal(exchanged.body.user.id, owner.id);
  assert.equal(exchanged.body.user.role, 'admin');
});
