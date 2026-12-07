'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { bailWithoutDatabase } = require('../helpers/db');
const { exhaust } = require('../helpers/prop');
const { replay, routes, call } = require('./helpers');

if (bailWithoutDatabase()) return;

const admin = (id, extra = {}) => ({ id, account: `${id}@corp.test`, nickname: id,
  source: 'local', role: 'admin', disabled: false, ...extra });
const ssoAdmin = (id, extra = {}) => admin(id, { source: 'sso', ssoSubject: `sub-${id}`, ...extra });
const configured = { enabled: true, issuer: 'https://idp.example', clientId: 'client' };

function reachable(w) {
  const users = w.db.listUsers().filter(w.auth.isAdmin);
  const password = w.db.load().settings.loginMethods.password;
  const sso = w.settings.getSsoStatus();
  return users.length > 0 && (password || (sso.enabled && sso.configured && users.some((user) => user.ssoSubject)));
}

async function guardRule(w, sequence) {
  const handlers = routes(w, 'admin', 'admin-sso');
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
    assert.equal(reachable(w), true, `lost all login paths after ${sequence.join('>')}`);
  }
}

test('property: accepted admin and switch operations preserve a login path after every prefix', async () => {
  const actions = ['demote', 'disable', 'delete', 'password-off', 'password-on', 'sso-off'];
  const count = await exhaust('admin guard', actions, 2, (sequence) => replay({
    users: [admin('self'), ssoAdmin('sso')], settings: { sso: configured },
  }, (w) => guardRule(w, sequence)));
  assert.equal(count, 43);
});

test('property: emergency password access neither changes stored switches nor bypasses the SSO guard', async () => {
  for (const force of [false, true]) {
    await replay({ users: [admin('self')], settings: { loginMethods: { password: false, register: true, huawei: false } } }, async (w) => {
      assert.equal(w.settings.getLoginMethods().password, force);
      assert.equal(w.settings.getEffectiveMethods().register, force);
      assert.throws(() => w.settings.assertNotLockout({ password: false, ssoEnabled: false }), (error) => error.code === 'lockout_risk');
      if (force) assert.throws(() => w.settings.assertNotLockout({ password: true, ssoEnabled: false }), (error) => error.code === 'lockout_risk');
      else assert.doesNotThrow(() => w.settings.assertNotLockout({ password: true, ssoEnabled: false }));
      await w.db.flush();
      assert.deepEqual((await w.read()).settings.loginMethods, { password: false, register: true, huawei: false });
    }, { env: { FORCE_PASSWORD_LOGIN: force ? '1' : '' } });
  }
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
