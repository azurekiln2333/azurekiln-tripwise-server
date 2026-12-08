'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./helpers/server');
const { bailWithoutDatabase } = require('./helpers/db');

if (bailWithoutDatabase()) return;

const { openStore } = require('../src/store');
const ISSUER_A = 'https://issuer-a.example.test';
const ISSUER_B = 'https://issuer-b.example.test';
const disabledMethods = { password: false, register: false, huawei: false };

function ssoAdmin(id, issuer, disabled = false) {
  return {
    id, account: `${id}@example.test`, nickname: id, source: 'sso', role: 'admin',
    disabled, ssoIssuer: issuer, ssoSubject: `subject-${id}`,
  };
}

async function setup(t, users, { password = true, force = false } = {}) {
  const server = await startServer({
    FORCE_PASSWORD_LOGIN: force ? '1' : '',
    seed: { admins: [{ account: 'recovery@example.test', password: '123456' }] },
  }, {
    users,
    settings: {
      loginMethods: { ...disabledMethods, password },
      sso: { enabled: true, issuer: ISSUER_A, clientId: 'tripwise-web' },
    },
  });
  t.after(() => server.stop());
  let token;
  async function api(method, endpoint, body) {
    const response = await fetch(server.base + endpoint, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }
  const login = await api('POST', '/api/auth/login', { account: 'recovery@example.test', password: '123456' });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  token = login.body.access_token;
  assert.equal(typeof token, 'string');
  async function snapshot() {
    const store = openStore(server.database);
    try {
      await store.connect();
      const rows = await store.readAll();
      return { users: rows.users, settings: rows.settings, events: rows.events };
    } finally {
      await store.close();
    }
  }
  async function rejectUnchanged(method, endpoint, body, error) {
    const before = await snapshot();
    const response = await api(method, endpoint, body);
    assert.equal(response.status, 409, JSON.stringify(response.body));
    assert.equal(response.body.error, error);
    assert.deepEqual(await snapshot(), before, 'rejected mutation must not change SQL rows or audit');
    await server.restart();
    assert.deepEqual(await snapshot(), before, 'rejected mutation must remain absent after restart');
    assert.equal((await api('GET', '/api/admin/settings')).status, 200);
  }
  return { server, api, snapshot, rejectUnchanged };
}

for (const force of [false, true]) {
  test(`issuer switch rejects an unrelated or disabled administrator (force=${force})`, async (t) => {
    const env = await setup(t, [ssoAdmin('admin-a', ISSUER_A), ssoAdmin('disabled-b', ISSUER_B, true)], { force });
    assert.equal((await env.api('PUT', '/api/admin/settings/login-methods', disabledMethods)).status, 200);
    await env.rejectUnchanged('PUT', '/api/admin/settings/sso', { issuer: ISSUER_B }, 'lockout_risk');
    const cosmetic = await env.api('PUT', '/api/admin/settings/sso', { issuer: `${ISSUER_A}/`, providerName: 'Renamed provider' });
    assert.equal(cosmetic.status, 200, JSON.stringify(cosmetic.body));
    assert.equal(cosmetic.body.sso.issuer, ISSUER_A);
    assert.equal(cosmetic.body.sso.providerName, 'Renamed provider');
    const publicConfig = await env.api('GET', '/api/auth/config');
    assert.equal(publicConfig.body.methods.password, force);
    assert.equal((await env.snapshot()).settings.loginMethods.password, false);
  });
}

for (const candidate of [
  { name: 'wrong issuer', users: [ssoAdmin('other', ISSUER_B)] },
  { name: 'disabled matching issuer', users: [ssoAdmin('other', ISSUER_B), ssoAdmin('disabled', ISSUER_A, true)] },
  { name: 'missing issuer', users: [ssoAdmin('missing', '')] },
]) {
  test(`password disable rejects ${candidate.name}`, async (t) => {
    const env = await setup(t, candidate.users);
    await env.rejectUnchanged('PUT', '/api/admin/settings/login-methods', disabledMethods, 'lockout_risk');
  });
}

for (const action of [
  { name: 'disable', method: 'PUT', body: { disabled: true } },
  { name: 'demote', method: 'PUT', body: { role: 'user' } },
  { name: 'delete', method: 'DELETE' },
]) {
  test(`last usable issuer administrator cannot be removed by ${action.name}`, async (t) => {
    const env = await setup(t, [
      ssoAdmin('target', ISSUER_A), ssoAdmin('other', ISSUER_B), ssoAdmin('disabled', ISSUER_A, true),
    ], { password: false, force: true });
    await env.rejectUnchanged(action.method, '/api/admin/users/target', action.body, 'conflict');
  });
}

test('matching issuer administrator allows password disable and issuer handover', async (t) => {
  const env = await setup(t, [ssoAdmin('admin-a', ISSUER_A), ssoAdmin('admin-b', ISSUER_B)]);
  assert.equal((await env.api('PUT', '/api/admin/settings/login-methods', disabledMethods)).status, 200);
  const changed = await env.api('PUT', '/api/admin/settings/sso', { issuer: ISSUER_B });
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  assert.equal(changed.body.sso.issuer, ISSUER_B);
  // A 不再是可用入口，删除它仍保留绑定当前 B 的管理员。
  assert.equal((await env.api('DELETE', '/api/admin/users/admin-a')).status, 200);
  const before = await env.snapshot();
  await env.server.restart();
  assert.deepEqual(await env.snapshot(), before);
  assert.equal((await env.api('GET', '/api/auth/config')).body.methods.sso, true);
});

test('persisted password login still permits issuer change and SSO disable', async (t) => {
  const env = await setup(t, []);
  assert.equal((await env.api('PUT', '/api/admin/settings/sso', { issuer: ISSUER_B })).status, 200);
  assert.equal((await env.api('PUT', '/api/admin/settings/sso', { enabled: false })).status, 200);
  assert.equal((await env.snapshot()).settings.loginMethods.password, true);
  assert.equal((await env.api('GET', '/api/auth/config')).body.methods.password, true);
});
