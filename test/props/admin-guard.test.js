'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { bailWithoutDatabase } = require('../helpers/db');
const { exhaust } = require('../helpers/prop');
const { replay, routes, call } = require('./helpers');
const { rejectMutant } = require('./mutants');

if (bailWithoutDatabase()) return;

const PASSWORD = 'fixture-admin-password';
let passwordHash;
test.before(async () => { passwordHash = await require('../../src/passwords').hashPassword(PASSWORD); });
const configured = { enabled: true, issuer: 'https://idp.example', clientId: 'client' };
const admin = (id, extra = {}) => ({ id, account: `${id}@corp.test`, nickname: id,
  source: 'local', role: 'admin', disabled: false, passwordHash, ...extra });
const ssoAdmin = (id, extra = {}) => admin(id, { source: 'sso', passwordHash: null,
  ssoIssuer: configured.issuer, ssoSubject: `sub-${id}`, ...extra });

async function reachable(w) {
  const users = w.db.listUsers().filter(w.auth.isAdmin);
  if (w.db.load().settings.loginMethods.password) {
    for (const user of users.filter((item) => item.passwordHash)) {
      const login = await call(w, routes(w, 'auth'), 'POST /api/auth/login', { body: { account: user.account, password: PASSWORD } });
      if (login.status === 200 && login.body.user.role === 'admin') return true;
    }
  }
  const sso = w.settings.getSsoStatus();
  const stored = w.db.load().settings.sso;
  if (!sso.enabled || !sso.configured) return false;
  for (const user of users.filter((item) => item.ssoIssuer === stored.issuer && String(item.ssoSubject || '').trim())) {
    // 给定 IdP 的有效身份必须确实映射回这个管理员，不能只凭 subject 非空宣称能登录。
    const mapped = w.ssoUsers.upsertSsoUser({ issuer: stored.issuer, subject: user.ssoSubject, name: user.nickname }, stored).user;
    if (mapped.id !== user.id || !w.auth.isAdmin(mapped)) continue;
    const token = w.auth.issueLocalTokens(mapped).access_token;
    const identity = await w.auth.authenticate({ headers: { authorization: `Bearer ${token}` } });
    if (identity && identity.role === 'admin') return true;
  }
  return false;
}

async function guardRule(w, sequence) {
  const handlers = routes(w, 'admin', 'admin-sso');
  assert.equal(await reachable(w), true, 'the initial world must have a login-capable administrator');
  for (const action of sequence) {
    const actor = w.db.findUserById('self');
    if (action === 'password-off' || action === 'password-on') {
      await call(w, handlers, 'PUT /api/admin/settings/login-methods', {
        actor, body: { password: action === 'password-on', register: false, huawei: false },
      });
    } else if (action === 'sso-off') {
      await call(w, handlers, 'PUT /api/admin/settings/sso', { actor, body: { enabled: false } });
    } else {
      const remove = action === 'delete';
      await call(w, handlers, `${remove ? 'DELETE' : 'PUT'} /api/admin/users/:id`, {
        actor, params: { id: 'sso' }, body: action === 'disable' ? { disabled: true } : { role: 'user' },
      });
    }
    assert.equal(await reachable(w), true, `lost all login paths after ${sequence.join('>')}`);
  }
}

test('property: accepted admin and switch operations preserve a login path after every prefix', async () => {
  const actions = ['demote', 'disable', 'delete', 'password-off', 'password-on', 'sso-off'];
  const count = await exhaust('admin guard', actions, 2, (sequence) => replay({
    users: [admin('self'), ssoAdmin('sso')], settings: { sso: configured },
  }, (w) => guardRule(w, sequence)));
  assert.equal(count, 43);
  await rejectMutant('60dfb85-admin', () => replay({
    users: [admin('self'), ssoAdmin('sso')], settings: { sso: configured },
  }, (w) => guardRule(w, ['password-off', 'delete']), { mutant: {
    id: '60dfb85-admin', file: 'src/routes/admin.js',
    before: '  if (settings.isPasswordLoginDisabled() &&', after: '  if (false &&',
  } }));
});

async function emergencyRule(w, force) {
  assert.equal(w.settings.getLoginMethods().password, force);
  assert.equal(w.settings.getEffectiveMethods().register, force);
  assert.throws(() => w.settings.assertNotLockout({ password: false, ssoEnabled: false }), (error) => error.code === 'lockout_risk');
  if (force) assert.throws(() => w.settings.assertNotLockout({ password: true, ssoEnabled: false }), (error) => error.code === 'lockout_risk');
  else assert.doesNotThrow(() => w.settings.assertNotLockout({ password: true, ssoEnabled: false }));
  await w.db.flush();
  assert.deepEqual((await w.read()).settings.loginMethods, { password: false, register: true, huawei: false });
}

test('property: emergency password access neither changes stored switches nor bypasses the SSO guard', async () => {
  const initial = { users: [admin('self')], settings: { loginMethods: { password: false, register: true, huawei: false } } };
  for (const force of [false, true]) {
    await replay(initial, (w) => emergencyRule(w, force), { env: { FORCE_PASSWORD_LOGIN: force ? '1' : '' } });
  }
  await rejectMutant('434b379-emergency', () => replay(initial, (w) => emergencyRule(w, true), {
    env: { FORCE_PASSWORD_LOGIN: '1' }, mutant: {
      id: '434b379-emergency', file: 'src/settings.js',
      before: 'function assertNotLockout({ password, ssoEnabled, sso = db.load().settings.sso }) {',
      after: 'function assertNotLockout({ password, ssoEnabled, sso = db.load().settings.sso }) { if (config.forcePasswordLogin) return;\n',
    },
  }));
  await rejectMutant('8f6bd94-emergency', () => replay(initial, (w) => emergencyRule(w, true), {
    env: { FORCE_PASSWORD_LOGIN: '1' }, mutant: {
      id: '8f6bd94-emergency', file: 'src/settings.js',
      before: '  if (password && !(config.forcePasswordLogin && !storedPassword)) return;',
      after: '  if (password) return;',
    },
  }));
});

test('property: password-off needs a configured enabled SSO provider and an active bound admin', async () => {
  const shapes = [ssoAdmin('other'), ssoAdmin('other', { disabled: true }), ssoAdmin('other', { role: 'user' }),
    ssoAdmin('other', { ssoSubject: '' }), admin('other')];
  for (const other of shapes) {
    await replay({ users: [admin('self'), other], settings: { sso: configured } }, async (w) => {
      const result = await call(w, routes(w, 'admin'), 'PUT /api/admin/settings/login-methods', {
        actor: w.db.findUserById('self'), body: { password: false, register: false, huawei: false },
      });
      const usable = other.role === 'admin' && !other.disabled && Boolean(other.ssoSubject);
      assert.equal(result.status, usable ? 200 : 409);
      assert.equal((await w.read()).settings.loginMethods.password, !usable);
      if (!usable) assert.equal(result.body.error, 'lockout_risk');
    });
  }
});

test('property: no admin can delete, disable or demote their own identity', async () => {
  await replay({ users: [admin('self'), admin('other')] }, async (w) => {
    const actor = w.db.findUserById('self');
    const handlers = routes(w, 'admin');
    for (const [method, body] of [['DELETE', {}], ['PUT', { role: 'user' }], ['PUT', { disabled: true }]]) {
      const result = await call(w, handlers, `${method} /api/admin/users/:id`, { actor, params: { id: actor.id }, body });
      assert.equal(result.status, 409);
      assert.equal(w.auth.isAdmin(w.db.findUserById(actor.id)), true);
    }
  });
});
