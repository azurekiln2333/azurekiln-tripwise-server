'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { bailWithoutDatabase } = require('../helpers/db');
const { exhaust } = require('../helpers/prop');
const { replay, routes, call } = require('./helpers');

if (bailWithoutDatabase()) return;

const USER = { id: 'u-target', account: 'target@example.com', nickname: '目标', source: 'local', role: 'user' };
const ADMIN = { id: 'u-admin', account: 'admin@example.com', nickname: '管理员', source: 'local', role: 'admin' };
const data = () => ({ users: [ADMIN, USER] });
const bearer = (token) => ({ headers: { authorization: `Bearer ${token}` } });

async function usability(w, tokens) {
  const handlers = routes(w, 'auth');
  const access = await w.auth.authenticate(bearer(tokens.access_token));
  const refresh = await call(w, handlers, 'POST /api/auth/refresh', { body: { refresh_token: tokens.refresh_token } });
  return { access: Boolean(access), refresh: refresh.status === 200 };
}

async function invalidate(w, action) {
  const handlers = routes(w, 'admin');
  const actor = w.db.findUserById(ADMIN.id);
  const user = w.db.findUserByAccount(USER.account);
  if (!user) return;
  if (action === 'delete-recreate') {
    const deleted = await call(w, handlers, 'DELETE /api/admin/users/:id', { actor, params: { id: user.id } });
    assert.equal(deleted.status, 200);
    const recreated = w.db.createUser({ account: USER.account, nickname: '新账号', source: 'local' });
    assert.notEqual(recreated.id, user.id);
  } else {
    const body = action === 'password' ? { password: 'new-secret-123' } : { disabled: true };
    const changed = await call(w, handlers, 'PUT /api/admin/users/:id', { actor, params: { id: user.id }, body });
    assert.equal(changed.status, 200);
    if (action === 'disable-reenable') {
      const enabled = await call(w, handlers, 'PUT /api/admin/users/:id', {
        actor, params: { id: user.id }, body: { disabled: false },
      });
      assert.equal(enabled.status, 200);
    }
  }
}

async function sessionRule(w, sequence) {
  const old = w.auth.issueLocalTokens(w.db.findUserById(USER.id));
  assert.ok(await w.auth.authenticate(bearer(old.access_token)));
  for (const action of sequence) await invalidate(w, action);
  await w.restart();
  assert.deepEqual(await usability(w, old), sequence.length ? { access: false, refresh: false } : { access: true, refresh: true });
}

test('property: old access and refresh never revive after any administrative session change and restart', async () => {
  const ops = ['password', 'disable-reenable', 'delete-recreate'];
  const count = await exhaust('session changes survive restart', ops, 2, (sequence) =>
    replay(data(), (w) => sessionRule(w, sequence)));
  assert.equal(count, 13);
  await assert.rejects(() => replay(data(), (w) => sessionRule(w, ['password']), { mutant: {
    id: '54d6230/64b21b0', file: 'src/auth.js', before: 'function tokenIsCurrent(payload, user) {',
    after: 'function tokenIsCurrent(payload, user) { return true;\n',
  } }), { code: 'ERR_ASSERTION' });
  console.log('mutant killed: 54d6230/64b21b0 ignoring the authoritative local session version');
});

test('property: every consumed refresh stays revoked through rotation, logout and restart', async () => {
  const count = await exhaust('refresh single use', ['refresh', 'logout'], 3, async (sequence) => {
    await replay(data(), async (w) => {
      const handlers = routes(w, 'auth');
      let tokens = w.auth.issueLocalTokens(w.db.findUserById(USER.id));
      const consumed = [];
      for (const action of sequence) {
        consumed.push(tokens.refresh_token);
        const result = await call(w, handlers, `POST /api/auth/${action}`, { body: { refresh_token: tokens.refresh_token } });
        assert.equal(result.status, 200);
        if (action === 'refresh') tokens = result.body;
        else tokens = w.auth.issueLocalTokens(w.db.findUserById(USER.id));
      }
      await w.restart();
      for (const token of consumed) {
        const result = await call(w, handlers, 'POST /api/auth/refresh', { body: { refresh_token: token } });
        assert.equal(result.status, 401);
      }
    });
  });
  assert.equal(count, 15);
});

test('property: disabled users cannot use access, refresh or password credentials', async () => {
  await replay(data(), async (w) => {
    const user = w.db.findUserById(USER.id);
    user.passwordHash = await w.passwords.hashPassword('secret-123');
    w.db.saveUser(user);
    const tokens = w.auth.issueLocalTokens(user);
    await invalidate(w, 'disable-reenable');
    user.disabled = true;
    w.db.saveUser(user);
    const handlers = routes(w, 'auth');
    assert.deepEqual(await usability(w, tokens), { access: false, refresh: false });
    const login = await call(w, handlers, 'POST /api/auth/login', { body: { account: USER.account, password: 'secret-123' } });
    assert.equal(login.status, 403);
    assert.equal(login.body.error, 'account_disabled');
  });
});

test('property: repeated resets in one millisecond monotonically advance the session version', async () => {
  await replay(data(), async (w) => {
    const user = w.db.findUserById(USER.id);
    const old = w.auth.issueLocalTokens(user);
    const realNow = Date.now;
    const frozen = realNow();
    const versions = [];
    try {
      Date.now = () => frozen;
      for (let index = 0; index < 4; index += 1) {
        w.auth.invalidateSessions(user);
        versions.push(Date.parse(user.tokensValidAfter));
      }
    } finally { Date.now = realNow; }
    for (let index = 1; index < versions.length; index += 1) assert.ok(versions[index] > versions[index - 1]);
    assert.deepEqual(await usability(w, old), { access: false, refresh: false });
    const fresh = w.auth.issueLocalTokens(user);
    assert.ok(await w.auth.authenticate(bearer(fresh.access_token)));
  });
});

test('property: even a correctly signed expired refresh cannot mint credentials', async () => {
  await replay(data(), async (w) => {
    const handlers = routes(w, 'auth');
    for (const secondsAgo of [0, 1, 60, 3600]) {
      const token = w.jwt.sign({ sub: USER.id, typ: 'refresh', jti: `expired-${secondsAgo}`,
        exp: Math.floor(Date.now() / 1000) - secondsAgo }, w.config.jwtSecret, w.config.jwtIssuer);
      const result = await call(w, handlers, 'POST /api/auth/refresh', { body: { refresh_token: token } });
      assert.equal(result.status, 401);
      assert.equal(result.body.access_token, undefined);
    }
  });
});
