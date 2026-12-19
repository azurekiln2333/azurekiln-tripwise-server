'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { bailWithoutDatabase } = require('../helpers/db');
const { check, gen } = require('../helpers/prop');
const { startMockIdp } = require('../helpers/mock-idp');
const { replay, routes, call } = require('./helpers');
const { rejectMutant } = require('./mutants');

if (bailWithoutDatabase()) return;

const CLIENT_ID = 'prop-client';
const CLIENT_SECRET = 'prop-secret';
const ROOT = { id: 'u-root', account: 'root@corp.test', nickname: 'Root', source: 'local', role: 'admin' };

async function ssoWorld(idp, fn, options = {}) {
  return replay({ users: [ROOT] }, async (w) => {
    w.db.load().settings.sso = w.ssoConfig.validate({ enabled: true, issuer: idp.issuer,
      clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, autoCreateUsers: true }, w.ssoConfig.emptyStored());
    w.db.scheduleSave();
    await w.db.flush();
    return fn(w, routes(w, 'oidc'));
  }, { ...options, env: { ...options.env, OIDC_ALLOW_INSECURE_HTTP: '1' } });
}

async function startLogin(w, handlers) {
  const first = await call(w, handlers, 'GET /api/auth/oidc/login', { query: { next: '/admin' } });
  assert.equal(first.status, 302);
  assert.match(first.location, /^http:/);
  const authorized = await fetch(first.location, { redirect: 'manual' });
  const url = new URL(authorized.headers.get('location'));
  return { cookie: first.cookies.map((value) => value.split(';')[0]).join('; '), query: Object.fromEntries(url.searchParams) };
}

async function callbackCode(w, handlers) {
  const request = await startLogin(w, handlers);
  const result = await call(w, handlers, 'GET /api/auth/oidc/callback', request);
  assert.equal(result.status, 302);
  assert.match(result.location, /#sso_code=/);
  return new URL(result.location, 'http://localhost').hash.slice('#sso_code='.length);
}

async function awaitRule(idp, clearIssuer, options) {
  return ssoWorld(idp, async (w, handlers) => {
    const request = await startLogin(w, handlers);
    let entered;
    let release;
    const observed = new Promise((resolve) => { entered = resolve; });
    const gate = new Promise((resolve) => { release = resolve; });
    const exchange = w.oidc.exchangeCode;
    w.oidc.exchangeCode = async (...args) => { entered(); await gate; return exchange(...args); };
    const pending = call(w, handlers, 'GET /api/auth/oidc/callback', request);
    try {
      await observed;
      w.db.load().settings.sso.enabled = false;
      if (clearIssuer) w.db.load().settings.sso.issuer = '';
      w.db.scheduleSave();
    } finally { release(); }
    const result = await pending;
    assert.match(result.location, /auth_error=sso_disabled/);
    assert.doesNotMatch(result.location, /sso_code=/);
    assert.deepEqual(w.db.listUsers().filter((user) => user.ssoSubject), []);
    assert.deepEqual((await w.read()).users.filter((user) => user.ssoSubject), []);
  }, options);
}

test('property: an SSO switch changed during upstream await prevents user creation and credentials', async (t) => {
  const idp = await startMockIdp({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  t.after(() => idp.stop());
  for (const clearIssuer of [false, true]) await awaitRule(idp, clearIssuer);
  await rejectMutant('42b1d12', () => awaitRule(idp, false, { mutant: {
    id: '42b1d12', file: 'src/routes/oidc.js',
    before: "  if (!current.enabled || !current.configured) return failure(ctx, next, 'sso_disabled', secure);\n  const policy = store.getStored();",
    after: '  const policy = store.getStored();',
  } }));
});

async function exchangeRule(idp, mutation, options) {
  return ssoWorld(idp, async (w, handlers) => {
    const code = await callbackCode(w, handlers);
    const created = w.db.listUsers().find((user) => user.ssoSubject);
    assert.ok(created);
    if (mutation === 'switch') { w.db.load().settings.sso.enabled = false; w.db.scheduleSave(); }
    else if (mutation === 'delete') w.db.deleteUser(created.id);
    else if (mutation === 'disable') { created.disabled = true; w.db.saveUser(created); }
    const result = await call(w, handlers, 'POST /api/auth/sso/exchange', { body: { code } });
    assert.equal(result.status, mutation === 'none' ? 200 : mutation === 'delete' ? 400 : 403);
    assert.equal(Boolean(result.body.access_token), mutation === 'none');
    const replayed = await call(w, handlers, 'POST /api/auth/sso/exchange', { body: { code } });
    assert.equal(replayed.status, 400, 'failed as well as successful exchanges consume their code');
  }, options);
}

test('property: a one-time SSO code rechecks switch, disabled state and user existence', async (t) => {
  const idp = await startMockIdp({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  t.after(() => idp.stop());
  for (const mutation of ['switch', 'delete', 'disable', 'none']) await exchangeRule(idp, mutation);
  await rejectMutant('0608828-switch', () => exchangeRule(idp, 'switch', { mutant: {
    id: '0608828-switch', file: 'src/routes/oidc.js',
    before: '  if (!status.enabled || !status.configured) {', after: '  if (false) {',
  } }));
});

async function cookieRule(w) {
  const handlers = routes(w, 'oidc');
  for (const cookie of ['tw_oidc=%E0%A4%A', 'tw_oidc=%', 'tw_oidc=%ff']) {
    const result = await call(w, handlers, 'GET /api/auth/oidc/callback', { cookie });
    assert.equal(result.status, 302);
    assert.match(result.location, /auth_error=transaction_expired/);
  }
  await check('cookie decoding', gen.array(gen.int(0, 255), 24), async (bytes) => {
    const result = await call(w, handlers, 'GET /api/auth/oidc/callback', {
      cookie: `tw_oidc=%${Buffer.from(bytes).toString('hex')}%E0%A4%A`,
    });
    assert.equal(result.status, 302);
    assert.match(result.location, /auth_error=/);
    assert.doesNotMatch(result.location, /sso_code=/);
  }, { runs: 12 });
}

test('property: malformed cookies yield a controlled redirect, never URIError', async () => {
  await replay({ users: [ROOT] }, cookieRule);
  await rejectMutant('0608828-cookie', () => replay({ users: [ROOT] }, cookieRule, { mutant: {
    id: '0608828-cookie', file: 'src/routes/oidc.js',
    before: '    try {\n      value = decodeURIComponent(value);',
    after: '    value = decodeURIComponent(value);\n    try {\n      value = decodeURIComponent(value);',
  } }), { name: 'URIError' });
});

async function emailRule(w) {
  for (const value of [true, false, 'true', 'false', 1, 0, null, undefined, {}, []]) {
    assert.equal(w.ssoUsers.isSsoAdmin({ subject: 'sub-1', issuer: 'https://idp.example',
      email: 'Admin@Corp.Test', emailVerified: value }, { adminEmails: ['admin@corp.test'], adminSubjects: [] }), value === true);
  }
}

test('property: only email_verified boolean true permits email-based administrator promotion', async () => {
  await replay({ users: [ROOT] }, emailRule);
  await rejectMutant('d6c57ac', () => replay({ users: [ROOT] }, emailRule, { mutant: {
    id: 'd6c57ac', file: 'src/sso-users.js', before: 'identity.emailVerified !== true || !identity.email',
    after: '!identity.emailVerified || !identity.email',
  } }));
});

async function tokenShapeRule(w) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'prop-key', use: 'sig', alg: 'RS256' };
  const sign = (payload) => {
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const input = `${encode({ alg: 'RS256', kid: 'prop-key' })}.${encode(payload)}`;
    return `${input}.${crypto.sign('RSA-SHA256', Buffer.from(input), privateKey).toString('base64url')}`;
  };
  const rule = (payload) => {
    const verify = () => w.oidc.verifyIdToken(sign(payload), { issuer: 'https://idp.example', clientId: CLIENT_ID,
      jwks: { keys: [jwk] }, now: Date.now() });
    if (payload !== null && typeof payload === 'object' && !Array.isArray(payload)) {
      try { verify(); } catch (error) { assert.ok(error instanceof w.oidc.OidcError); }
    } else assert.throws(verify, (error) => error instanceof w.oidc.OidcError && error.reason === 'invalid_id_token');
  };
  for (const payload of [null, [], 'token', 42, true]) rule(payload);
  await check('id-token shape', gen.json(2), rule, { runs: 30 });
}

test('property: signed non-object id-token payloads fail as invalid_id_token, not TypeError', async () => {
  await replay({ users: [ROOT] }, tokenShapeRule);
  await rejectMutant('91a51f1', () => replay({ users: [ROOT] }, tokenShapeRule, { mutant: {
    id: '91a51f1', file: 'src/oidc.js',
    before: "  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new OidcError('invalid_id_token');", after: '',
  } }));
});
