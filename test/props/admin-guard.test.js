'use strict';

/**
 * 厉史修复的属性测试 · 登录方式与管理员护栏
 *
 * 映射的 fix 提交（见 bug-map.md）：
 *   8f6bd94 应急开关 FORCE_PASSWORD_LOGIN 只影响有效值，不能用来绕过「谁还能登录」的判定
 *   434b379 同上（assertNotLockout 不再把 FORCE_PASSWORD_LOGIN 当免死金牌）
 *   60dfb85 password=false 时管理员护栏要求至少一个未停用且已绑 ssoSubject 的管理员
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { check, exhaust, gen } = require('../helpers/prop');
const { world, newDataDir, recycle, seed, readDb } = require('./helpers');

/** 用一个内存 ctx 直接调用路由处理函数（路由在 require 时绑定当前世界的 db）。 */
function adminRoutes() {
  const router = {
    handlers: {},
    add(method, path, ...handlers) { this.handlers[`${method} ${path}`] = handlers[handlers.length - 1]; },
    get(path, ...handlers) { this.add('GET', path, ...handlers); },
    post(path, ...handlers) { this.add('POST', path, ...handlers); },
    put(path, ...handlers) { this.add('PUT', path, ...handlers); },
    delete(path, ...handlers) { this.add('DELETE', path, ...handlers); },
  };
  require('../../src/routes/admin').registerRoutes(router);
  require('../../src/routes/admin-sso').registerRoutes(router);
  return router.handlers;
}

/** 打开一个世界：users / loginMethods 写入 db.json，路由处理函数绑定这个世界。 */
function open(dir, { users, loginMethods = { password: true, register: true, huawei: true }, env = {} }) {
  seed(dir, { users, settings: { loginMethods } });
  const w = world(dir, { env });
  w.router = adminRoutes();
  return w;
}

async function call(w, name, params, body, actor, direct) {
  const out = { status: null, body: null };
  const ctx = {
    params, body, query: {}, auth: { user: actor, sub: actor && actor.id },
    req: { headers: {}, socket: {} },
    res: { writableEnded: false, writeHead() {}, end() {} },
    json(status, payload) { out.status = status; out.body = payload; },
  };
  if (direct) {
    try {
      const saved = direct(body, actor);
      out.status = 200;
      out.body = saved;
    } catch (error) {
      out.status = error.status || 500;
      out.body = { error: error.code, error_description: error.message };
    }
    return out;
  }
  await w.router[name](ctx);
  return out;
}

const admin = (id, extra = {}) => ({
  id, account: `${id}@corp.test`, nickname: id, source: 'local', role: 'admin', disabled: false,
  ssoSubject: null, ...extra,
});
const ssoAdmin = (id) => admin(id, { source: 'sso', ssoSubject: `sub-${id}` });
const plainUser = (id) => ({ id, account: `${id}@corp.test`, nickname: id, source: 'local', role: 'user', disabled: false });

/** 「是否还有可登录路径」：持久 password 或未停用的 SSO 管理员，且至少一个可用管理员。 */
function reachable(w) {
  const storedPassword = w.db.load().settings.loginMethods.password === true;
  const admins = w.db.listUsers().filter((user) => w.auth.isAdmin(user));
  const ssoAdmins = admins.filter((user) => String(user.ssoSubject || '').trim());
  return {
    storedPassword, admins: admins.length, ssoAdmins: ssoAdmins.length,
    ok: admins.length > 0 && (storedPassword || ssoAdmins.length > 0),
  };
}

test('property: the admin guard never leaves a state with no login path', async (t) => {
  const dir = newDataDir('prop-lockout-');
  t.after(() => recycle(dir));

  const actions = [
    'demote-other', 'disable-other', 'delete-other', 'demote-self', 'disable-self', 'delete-self',
    'enable-sso', 'disable-sso', 'drop-sso-subject', 'password-off', 'password-on',
  ];
  const checked = await exhaust('admin guard', actions, 3, async (sequence) => {
    const w = open(dir, {
      users: [admin('self'), ssoAdmin('sso'), plainUser('user')],
      env: { OIDC_ALLOW_INSECURE_HTTP: '1' },
    });
    try {
      // SSO 处于「已配置且启用」，这样 sso 开关与 ssoSubject 才有意义。
      Object.assign(w.db.load().settings.sso, { enabled: true, issuer: 'https://idp.example', clientId: 'client' });
      for (const action of sequence) {
        const self = w.db.findUserById('self');
        const actor = self || w.db.findUserById('sso') || w.db.listUsers()[0];
        if (!actor) break; // 最后一个管理员被删掉后，下面已经没有合法 actor 了
        try {
          if (action === 'demote-other') await call(w, 'PUT /api/admin/users/:id', { id: 'sso' }, { role: 'user' }, actor);
          else if (action === 'disable-other') await call(w, 'PUT /api/admin/users/:id', { id: 'sso' }, { disabled: true }, actor);
          else if (action === 'delete-other') await call(w, 'DELETE /api/admin/users/:id', { id: 'sso' }, {}, actor);
          else if (action === 'demote-self') await call(w, 'PUT /api/admin/users/:id', { id: actor.id }, { role: 'user' }, actor);
          else if (action === 'disable-self') await call(w, 'PUT /api/admin/users/:id', { id: actor.id }, { disabled: true }, actor);
          else if (action === 'delete-self') await call(w, 'DELETE /api/admin/users/:id', { id: actor.id }, {}, actor);
          else if (action === 'enable-sso') { w.db.load().settings.sso.enabled = true; w.db.scheduleSave(); }
          else if (action === 'disable-sso') {
            await call(w, 'PUT /api/admin/settings/sso', {}, { enabled: false }, actor);
            if (w.db.load().settings.sso.enabled !== false) w.db.load().settings.sso.enabled = false;
            w.db.scheduleSave();
          } else if (action === 'drop-sso-subject') {
            const target = w.db.findUserById('sso');
            if (target) { target.ssoSubject = null; w.db.saveUser(target); }
          } else if (action === 'password-off') {
            await call(w, 'PUT /api/admin/settings/login-methods', {}, { password: false, register: false, huawei: false }, actor);
          } else if (action === 'password-on') {
            await call(w, 'PUT /api/admin/settings/login-methods', {}, { password: true, register: true, huawei: true }, actor);
          }
        } catch (error) {
          assert.ok(error && typeof error.code === 'string', `unexpected throw for ${action}: ${error}`);
        }
      }
      const state = reachable(w);
      assert.equal(state.ok, true, `no usable login path after ${sequence.join('>') || 'no steps'}: ${JSON.stringify(state)}`);
    } finally {
      w.close();
      seed(dir, { users: [] });
    }
  });
  assert.equal(checked, 1 + actions.length + actions.length ** 2 + actions.length ** 3);
});

test('property: emergency password recovery never becomes a persisted lockout', async (t) => {
  const dir = newDataDir('prop-emergency-');
  t.after(() => recycle(dir));
  await check('emergency override', gen.bool(), async (force) => {
    const w = open(dir, {
      users: [admin('self'), plainUser('user')],
      loginMethods: { password: false, register: false, huawei: false },
      env: { FORCE_PASSWORD_LOGIN: force ? '1' : '' },
    });
    try {
      assert.equal(w.settings.getLoginMethods().password, force === true, 'the override only affects the effective value');
      assert.equal(w.db.load().settings.loginMethods.password, false, 'the override never rewrites stored settings');
      // 没有可用的 SSO 管理员：无论应急开关是否打开，锁死判定都必须为真。
      assert.throws(() => w.settings.assertNotLockout({ password: false, ssoEnabled: false }),
        (error) => error.code === 'lockout_risk');
      if (force) {
        // 应急开关不能把「持久 password=false」当成可用路径：传入 password:true 时仍必须拦下。
        assert.throws(() => w.settings.assertNotLockout({ password: true, ssoEnabled: false }),
          (error) => error.code === 'lockout_risk', 'emergency override must not bypass the lockout guard');
      } else {
        assert.doesNotThrow(() => w.settings.assertNotLockout({ password: true, ssoEnabled: false }),
          'without the override an explicit password path is a real login path');
      }
    } finally {
      w.close();
    }
  }, { runs: 4 });
});

test('property: password-off is accepted only when a usable SSO admin exists', async (t) => {
  const dir = newDataDir('prop-password-off-');
  t.after(() => recycle(dir));
  const shapes = gen.array(gen.frequency(
    [3, 'sso-admin'], [2, 'local-admin'], [2, 'disabled-sso-admin'], [2, 'user'], [1, 'sso-admin-no-subject'],
  ), 5);
  await check('password-off guard', shapes, async (list) => {
    const w = open(dir, {
      users: list.map((kind, index) => (kind === 'user' ? plainUser(`u${index}`)
        : kind === 'local-admin' ? admin(`u${index}`)
          : kind === 'disabled-sso-admin' ? admin(`u${index}`, { source: 'sso', ssoSubject: `sub-${index}`, disabled: true })
            : kind === 'sso-admin-no-subject' ? admin(`u${index}`, { source: 'sso', ssoSubject: null }) : ssoAdmin(`u${index}`))),
      env: { OIDC_ALLOW_INSECURE_HTTP: '1' },
    });
    try {
      Object.assign(w.db.load().settings.sso, { enabled: true, issuer: 'https://idp.example', clientId: 'client' });
      const usableSsoAdmin = w.db.listUsers().some((user) => w.auth.isAdmin(user) && String(user.ssoSubject || '').trim());
      const actor = w.db.listUsers().find((user) => user.role === 'admin') || admin('nobody');
      // 直接走服务端的开关处理函数，避开 requireAdmin 的 Authorization 中间件。
      const response = await call(w, 'PUT /api/admin/settings/login-methods', {},
        { password: false, register: false, huawei: false }, actor, w.settings.updateLoginMethods);
      w.db.saveNow();
      if (usableSsoAdmin) {
        assert.equal(response.status, 200, `accepted when an SSO admin exists: ${JSON.stringify(list)}`);
        assert.equal(readDb(dir).settings.loginMethods.password, false);
      } else {
        assert.equal(response.status, 409, `must refuse without a usable SSO admin: ${JSON.stringify(list)}`);
        assert.equal(response.body.error, 'lockout_risk');
        assert.equal(readDb(dir).settings.loginMethods.password, true, 'a refused change must not be persisted');
      }
    } finally {
      w.close();
    }
  }, { runs: 60 });
});

test('property: FORCE_PASSWORD_LOGIN never rewrites the stored switches', async (t) => {
  const dir = newDataDir('prop-force-');
  t.after(() => recycle(dir));
  const w = open(dir, { users: [admin('self')], loginMethods: { password: false, register: true, huawei: false },
    env: { FORCE_PASSWORD_LOGIN: '1' } });
  try {
    assert.deepEqual(w.settings.getLoginMethods(), { password: true, register: true, huawei: false });
    assert.equal(w.settings.getEffectiveMethods().register, true, 'the emergency override also re-enables registration');
    w.settings.getLoginMethods();
    w.db.saveNow();
  } finally {
    w.close();
  }
  assert.deepEqual(readDb(dir).settings.loginMethods, { password: false, register: true, huawei: false });
});

test('property: without the emergency override registration follows the stored password switch', async (t) => {
  const dir = newDataDir('prop-force-off-');
  t.after(() => recycle(dir));
  const w = open(dir, { users: [ssoAdmin('sso')], loginMethods: { password: false, register: true, huawei: false } });
  try {
    assert.deepEqual(w.settings.getEffectiveMethods(), { password: false, register: false, huawei: false, sso: false });
  } finally {
    w.close();
  }
});
