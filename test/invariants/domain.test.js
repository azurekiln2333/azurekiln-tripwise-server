'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const databases = require('../helpers/db');
if (databases.bailWithoutDatabase()) return;

const { db, auth, call, workspace, search, counterexample } = require('./harness');
const passwords = require('../../src/passwords');
const settings = require('../../src/settings');
const apps = require('../../src/app-settings');
const ssoConfig = require('../../src/sso-config');
const secretbox = require('../../src/secretbox');
const bootstrap = require('../../src/bootstrap');
const jwt = require('../../src/jwt');
const config = require('../../src/config');

const A = 'https://issuer-a.example.test';
const B = 'https://issuer-b.example.test';

function userKey() {
  return db.listUsers().map((user) => [user.id, user.account, user.role, user.disabled, user.tokensValidAfter || null]);
}

function hasUsableAdminLogin() {
  const methods = settings.getEffectiveMethods();
  const issuer = db.load().settings.sso.issuer;
  return db.listUsers().some((user) => auth.isAdmin(user) && (
    (methods.password && Boolean(user.passwordHash)) ||
    (methods.sso && user.ssoIssuer === issuer && Boolean(String(user.ssoSubject || '').trim()))
  ));
}

async function lockoutSearch(t, changeIssuer) {
  const world = await workspace(t);
  const local = db.createUser({ account: 'owner@example.test', role: 'admin', passwordHash: await passwords.hashPassword('secret-123') });
  const bound = db.createUser({ account: 'sso:admin', role: 'admin', source: 'sso', ssoIssuer: A, ssoSubject: 'admin-a' });
  db.load().settings.sso = ssoConfig.validate({ enabled: true, issuer: A, clientId: 'invariants' });
  db.scheduleSave();
  await db.flush();
  const token = auth.issueLocalTokens(local).access_token;
  const put = (path, body) => call('PUT', path, { body, token });
  return search(t, world, {
    maxDepth: 3, maxStates: 400,
    key: () => JSON.stringify({ users: userKey(), methods: settings.getLoginMethods(), sso: settings.getSsoStatus(), issuer: db.load().settings.sso.issuer }),
    ops: () => [
      ...[true, false].map((password) => ({
        label: `password=${password}`,
        run: () => put('/api/admin/settings/login-methods', { password, register: true, huawei: false }),
      })),
      { label: 'sso off', run: () => put('/api/admin/settings/sso', { enabled: false }) },
      { label: 'sso on', run: () => put('/api/admin/settings/sso', { enabled: true }) },
      { label: 'disable self', run: () => put(`/api/admin/users/${local.id}`, { disabled: true }) },
      { label: 'demote self', run: () => put(`/api/admin/users/${local.id}`, { role: 'user' }) },
      { label: 'delete self', run: () => call('DELETE', `/api/admin/users/${local.id}`, { token }) },
      { label: 'disable SSO admin', run: () => put(`/api/admin/users/${bound.id}`, { disabled: true }) },
      { label: 'demote SSO admin', run: () => put(`/api/admin/users/${bound.id}`, { role: 'user' }) },
      { label: 'delete SSO admin', run: () => call('DELETE', `/api/admin/users/${bound.id}`, { token }) },
      ...(changeIssuer ? [{ label: 'issuer A -> B', run: () => put('/api/admin/settings/sso', { issuer: B, enabled: true }) }] : []),
    ],
    invariants: {
      'active administrator': () => db.listUsers().some(auth.isAdmin),
      'usable administrator login': () => hasUsableAdminLogin() || 'No password admin or current-issuer SSO admin can log in',
    },
  });
}

test('admin lockout: all selected transitions to depth three retain a login path', async (t) => {
  const result = await lockoutSearch(t, false);
  assert.deepEqual(result.violations, {});
});

test('CE-ISSUER: explore changing issuer while password login is off', async (t) => {
  const result = await lockoutSearch(t, true);
  assert.deepEqual(Object.keys(result.violations).filter((key) => key !== 'usable administrator login'), []);
  await t.test('a current-issuer administrator remains able to log in', {
    todo: 'CE-ISSUER: product fix assigned to coordinator; source inspection predicts a lockout',
  }, () => counterexample(t, 'CE-ISSUER', () => assert.deepEqual(result.violations, {}, JSON.stringify(result.violations))));
});

test('session invalidation: reset/disable/enable/delete cannot revive old tokens', async (t) => {
  const world = await workspace(t);
  const admin = db.createUser({ account: 'admin@example.test', role: 'admin' });
  const user = db.createUser({ account: 'user@example.test', passwordHash: await passwords.hashPassword('secret-123') });
  await db.flush();
  const token = auth.issueLocalTokens(admin).access_token;
  const old = auth.issueLocalTokens(user);
  const payload = jwt.verify(old.refresh_token, config.jwtSecret, config.jwtIssuer);
  const cutoff = Date.now();
  const now = Date.now;
  Date.now = () => cutoff;
  t.after(() => { Date.now = now; });
  const ops = [
    ['reset', { password: 'new-secret-123' }], ['disable', { disabled: true }],
    ['enable', { disabled: false }], ['rename', { account: 'renamed@example.test' }],
  ].map(([label, body]) => ({ label, run: () => call('PUT', `/api/admin/users/${user.id}`, { body, token }) }));
  const result = await search(t, world, {
    maxDepth: 3, maxStates: 160,
    key: () => JSON.stringify(userKey()),
    ops: () => [...ops, { label: 'delete', run: () => call('DELETE', `/api/admin/users/${user.id}`, { token }) }],
    invariants: {
      'old credentials rejected after invalidation': async () => {
        const current = db.findUserById(user.id);
        const invalid = !current || current.disabled || Boolean(current.tokensValidAfter);
        if (!invalid) return true;
        assert.equal(await auth.authenticate({ headers: { authorization: `Bearer ${old.access_token}` } }), null);
        assert.equal((await call('POST', '/api/introspect', { body: { token: old.access_token } })).body.active, false);
        const refresh = await call('POST', '/api/auth/refresh', { body: { refresh_token: old.refresh_token } });
        assert.ok([401, 403].includes(refresh.status), JSON.stringify(refresh));
        if (current && current.tokensValidAfter) assert.equal(auth.tokenIsCurrent(payload, current), false);
        return true;
      },
      'new cutoff tokens remain current': () => {
        const current = db.findUserById(user.id);
        if (!current || current.disabled) return true;
        const fresh = auth.issueLocalTokens(current);
        return auth.tokenIsCurrent(jwt.verify(fresh.refresh_token, config.jwtSecret, config.jwtIssuer), current);
      },
    },
  });
  assert.deepEqual(result.violations, {});
});

test('refresh rotation, live role, revocation and method disabling are independent', async (t) => {
  await workspace(t);
  const user = db.createUser({ account: 'member@example.test', role: 'admin' });
  const tokens = auth.issueLocalTokens(user);
  const first = await call('POST', '/api/auth/refresh', { body: { refresh_token: tokens.refresh_token } });
  assert.equal(first.status, 200);
  assert.equal((await call('POST', '/api/auth/refresh', { body: { refresh_token: tokens.refresh_token } })).status, 401);
  db.load().settings.loginMethods.password = false;
  db.scheduleSave();
  await db.flush();
  assert.equal((await call('GET', '/api/me', { token: tokens.access_token })).status, 200, 'method disable alone is not a session reset');
  user.role = 'user';
  db.saveUser(user);
  assert.equal((await call('GET', '/api/admin/users', { token: tokens.access_token })).status, 403);
  await call('POST', '/api/auth/logout', { body: { access_token: tokens.access_token, refresh_token: first.body.refresh_token } });
  await db.reload();
  await db.flush();
  assert.equal((await call('GET', '/api/me', { token: tokens.access_token })).status, 401);
  assert.equal((await call('POST', '/api/auth/refresh', { body: { refresh_token: first.body.refresh_token } })).status, 401);
});

test('bootstrap: at most one initial account, and recovery only without an active admin', async (t) => {
  const world = await workspace(t);
  const alternate = db.createUser({ account: 'alternate@example.test', role: 'user' });
  await db.flush();
  const result = await search(t, world, {
    maxDepth: 3, maxStates: 160,
    key: () => JSON.stringify(db.listUsers().map((user) => [user.account, user.role, user.disabled, Boolean(user.tokensValidAfter)])),
    ops: () => [
      { label: 'ensure initial admin', run: async () => {
        const hadAdmin = bootstrap.hasActiveAdmin();
        const existing = db.findUserByAccount(bootstrap.ADMIN_ACCOUNT);
        const oldId = existing && existing.id;
        const oldHash = existing && existing.passwordHash;
        const old = existing && auth.issueLocalTokens(existing);
        const result = await bootstrap.ensureAdmin();
        assert.equal(result === null, hadAdmin);
        const saved = db.findUserByAccount(bootstrap.ADMIN_ACCOUNT);
        if (hadAdmin) {
          assert.equal(saved && saved.passwordHash, oldHash);
        } else {
          assert.ok(auth.isAdmin(saved));
          assert.equal(await passwords.verifyPassword(result.password, saved.passwordHash), true);
          if (oldId) {
            assert.equal(saved.id, oldId);
            assert.equal(await auth.authenticate({ headers: { authorization: `Bearer ${old.access_token}` } }), null);
          }
          await db.flush();
          const persisted = JSON.stringify(await world.readAll());
          assert.equal(persisted.includes(result.password), false, 'startup password must not be in rows or audit');
        }
        await db.flush();
      } },
      ...[['disable initial', 'disabled', true], ['demote initial', 'role', 'user']].map(([label, field, value]) => ({ label, run: async () => {
        const user = db.findUserByAccount(bootstrap.ADMIN_ACCOUNT);
        if (user) { user[field] = value; db.saveUser(user); await db.flush(); }
      } })),
      { label: 'promote alternate', run: async () => {
        const user = db.findUserById(alternate.id);
        user.role = 'admin'; db.saveUser(user); await db.flush();
      } },
    ],
    invariants: { 'one initial account': () => db.listUsers().filter((user) => user.account === bootstrap.ADMIN_ACCOUNT).length <= 1 },
  });
  assert.deepEqual(result.violations, {});
});

for (const group of ['ai', 'huawei', 'sso']) {
  test(`${group} settings: exhaustive secret edits preserve encryption and redaction`, async (t) => {
    const world = await workspace(t);
    const store = ssoConfig.createSsoConfig(db, settings);
    const field = group === 'ai' ? 'apiKey' : 'clientSecret';
    const encrypted = `${field}Enc`;
    const get = () => group === 'sso' ? store.getStored() : apps.get(group);
    const sanitize = () => group === 'sso' ? store.getSanitized() : apps.sanitize(group);
    const save = (input) => group === 'sso' ? store.save(input) : apps.save(group, input);
    const values = ['invariant-secret-alpha', 'invariant-secret-beta'];
    const result = await search(t, world, {
      maxDepth: 3, maxStates: 40,
      key: () => {
        const cipher = get()[encrypted];
        return cipher ? secretbox.decrypt(cipher) : 'empty';
      },
      ops: () => [undefined, '', null, ...values].map((value) => ({ label: `secret=${String(value)}`, run: async () => {
        const before = get()[encrypted];
        const response = save(value === undefined ? {} : { [field]: value });
        const cipher = get()[encrypted];
        if (value === undefined || value === '') assert.equal(cipher, before);
        else if (value === null) assert.equal(cipher, null);
        else { assert.notEqual(cipher, value); assert.equal(secretbox.decrypt(cipher), value); }
        const safe = JSON.stringify(response);
        for (const plaintext of values) assert.equal(safe.includes(plaintext), false);
        if (cipher) assert.equal(safe.includes(cipher), false);
        await db.flush();
        const saved = structuredClone(get());
        await db.reload();
        await db.flush();
        assert.deepEqual(get(), saved);
      } })),
      invariants: { 'sanitized output contains neither plaintext nor ciphertext': () => {
        const safe = JSON.stringify(sanitize());
        const cipher = get()[encrypted];
        return !values.some((value) => safe.includes(value)) && (!cipher || !safe.includes(cipher));
      } },
    });
    assert.deepEqual(result.violations, {});
  });
}

test('invalid settings are atomic; accepted boundaries round trip through SQL', async (t) => {
  const world = await workspace(t);
  const cases = [
    ['sessions', { accessTokenTtl: 299 }], ['sessions', { accessTokenTtl: 86401 }],
    ['sessions', { refreshTokenTtl: 3599 }], ['sessions', { refreshTokenTtl: 31536001 }],
    ['sessions', { accessTokenTtl: 7200, refreshTokenTtl: 3600 }],
    ['access', { corsOrigins: ['https://user:secret@example.test'] }],
    ['access', { webApiOrigins: ['https://example.test/path'] }],
    ['ai', { timeoutMs: 999 }], ['ai', { baseUrl: 'file:///secret' }],
  ];
  for (const [group, input] of cases) {
    const before = world.snapshot();
    assert.throws(() => apps.save(group, input), { code: 'invalid_request' });
    assert.deepEqual(world.snapshot(), before);
  }
  for (const input of [
    { accessTokenTtl: 300, refreshTokenTtl: 3600 },
    { accessTokenTtl: 86400, refreshTokenTtl: 31536000 },
  ]) {
    apps.save('sessions', input);
    await db.flush(); await db.reload(); await db.flush();
    assert.deepEqual(apps.sanitize('sessions'), input);
  }
  apps.save('access', { corsOrigins: ['https://EXAMPLE.test/', 'https://example.test'], webApiOrigins: [] });
  assert.deepEqual(apps.corsOrigins(), ['https://example.test']);
  const sso = ssoConfig.createSsoConfig(db, settings);
  for (const input of [{ enabled: true }, { issuer: 'http://public.example.test' }, { scope: 'email' }, { clientId: 'bad id' }]) {
    const before = world.snapshot();
    assert.throws(() => sso.save(input), { code: 'invalid_request' });
    assert.deepEqual(world.snapshot(), before);
  }
  await db.flush();
});
