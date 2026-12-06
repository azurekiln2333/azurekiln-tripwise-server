'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { startServer, makeTempDir, recycleTempDir } = require('./helpers/server');

async function configuredServer(t, loginMethods, sso = {}, extra = {}) {
  const directory = makeTempDir('login-methods-');
  t.after(() => recycleTempDir(directory));
  fs.writeFileSync(path.join(directory, 'db.json'), JSON.stringify({ settings: { loginMethods, sso } }));
  const server = await startServer({ DATA_DIR: directory, FORCE_PASSWORD_LOGIN: '', ...extra });
  t.after(() => server.stop());
  return server;
}

async function post(server, endpoint, body = {}) {
  const response = await fetch(server.base + endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

test('public config and server enforce effective disabled login methods before validation', async (t) => {
  const server = await configuredServer(t, { password: false, register: true, huawei: false }, {
    enabled: true, issuer: 'https://idp.example', clientId: 'client', providerName: '测试 SSO',
  });
  const config = await (await fetch(server.base + '/api/auth/config')).json();
  assert.deepEqual(config, {
    authMode: 'local', methods: { password: false, register: false, huawei: false, sso: true },
    sso: { providerName: '测试 SSO', loginUrl: '/api/auth/oidc/login' },
    // 该 DATA_DIR 里没有管理员，所以初始化码入口开放。
    bootstrapOpen: true,
  });
  for (const endpoint of ['login', 'register', 'huawei']) {
    const response = await post(server, '/api/auth/' + endpoint);
    assert.equal(response.status, 403);
    assert.equal(response.body.error, 'login_method_disabled');
  }
});

test('unconfigured Huawei and gateway registration are unavailable in public config', async (t) => {
  const server = await configuredServer(t, { password: true, register: true, huawei: true }, {}, {
    OAUTH2_TOKEN_URL: 'http://127.0.0.1:1/token', OAUTH2_REGISTER_URL: '',
  });
  const config = await (await fetch(server.base + '/api/auth/config')).json();
  assert.equal(config.authMode, 'gateway');
  assert.deepEqual(config.methods, { password: true, register: false, huawei: false, sso: false });
  assert.equal(config.sso, null);
  assert.equal((await post(server, '/api/auth/register')).status, 403);
});

test('FORCE_PASSWORD_LOGIN recovers password login without changing persisted switches', async (t) => {
  const server = await configuredServer(t, { password: false, register: false, huawei: false }, {}, { FORCE_PASSWORD_LOGIN: '1' });
  const config = await (await fetch(server.base + '/api/auth/config')).json();
  assert.equal(config.methods.password, true);
  assert.equal(config.methods.register, false);
  const response = await post(server, '/api/auth/login', { account: 'nobody@example.com', password: '123456' });
  assert.equal(response.status, 401);
  assert.equal(response.body.error, 'invalid_grant');
});

test('emergency password recovery cannot persist a lockout-producing switch change', (t) => {
  const directory = makeTempDir('forced-password-lockout-');
  t.after(() => recycleTempDir(directory));
  const script = `
    const assert = require('node:assert/strict');
    const db = require('./src/db');
    const settings = require('./src/settings');
    assert.equal(settings.getLoginMethods().password, true);
    const actor = { id: 'admin', account: 'admin@example.com' };
    const disabled = { password: false, register: false, huawei: false };
    assert.throws(() => settings.updateLoginMethods(disabled, actor), (err) => err.code === 'lockout_risk');
    Object.assign(db.load().settings.sso, { enabled: true, issuer: 'https://idp.example', clientId: 'client' });
    db.createUser({ account: actor.account, nickname: '管理', role: 'admin', ssoSubject: 'subject' });
    settings.updateLoginMethods(disabled, actor);
    assert.equal(db.load().settings.loginMethods.password, false);
    assert.equal(settings.getLoginMethods().password, true);
    assert.throws(() => settings.assertNotLockout({ password: settings.getLoginMethods().password, ssoEnabled: false }), (err) => err.code === 'lockout_risk');
    const saved = settings.updateLoginMethods({ ...disabled, password: true }, actor);
    assert.equal(saved.loginMethods.password, true);
    assert.equal(db.load().settings.loginMethods.password, true);
    settings.assertNotLockout({ password: settings.getLoginMethods().password, ssoEnabled: false });
    db.saveNow();
  `;
  const result = spawnSync(process.execPath, ['-e', script], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, DATA_DIR: directory, FORCE_PASSWORD_LOGIN: '1' }, encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
});

test('object-signature lockout guard requires configured SSO and a usable SSO admin', (t) => {
  const directory = makeTempDir('lockout-');
  t.after(() => recycleTempDir(directory));
  const script = `
    const assert = require('node:assert/strict');
    const db = require('./src/db');
    const settings = require('./src/settings');
    const actor = { id: 'admin', account: 'admin@example.com' };
    const next = { password: false, register: false, huawei: false };
    const blocked = () => assert.throws(() => settings.updateLoginMethods(next, actor), (err) => err.status === 409 && err.code === 'lockout_risk');
    blocked();
    Object.assign(db.load().settings.sso, { enabled: true, issuer: 'https://idp.example', clientId: 'client' });
    blocked();
    const user = db.createUser({ account: actor.account, nickname: '管理', role: 'admin', ssoSubject: 'subject' });
    user.disabled = true;
    blocked();
    user.disabled = false;
    const saved = settings.updateLoginMethods(next, actor);
    assert.equal(saved.effectiveMethods.password, false);
    assert.equal(saved.effectiveMethods.sso, true);
    assert.equal(db.listEvents({ limit: 1 })[0].action, 'settings.login_methods');
    assert.throws(() => settings.assertNotLockout({ password: false, ssoEnabled: false }), (err) => err.status === 409);
    settings.assertNotLockout({ password: true, ssoEnabled: false });
    assert.throws(() => settings.updateLoginMethods({ ...next, huawei: 'false' }, actor), (err) => err.status === 400);
    assert.equal(db.load().settings.loginMethods.huawei, false);
    db.saveNow();
  `;
  const result = spawnSync(process.execPath, ['-e', script], {
    cwd: path.resolve(__dirname, '..'), env: { ...process.env, DATA_DIR: directory, FORCE_PASSWORD_LOGIN: '' }, encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
});
