'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { bailWithoutDatabase } = require('../helpers/db');
const { replay } = require('./helpers');
const { rejectMutant, throwMutant } = require('./mutants');
const retired = require('./retired-gateway');

if (bailWithoutDatabase()) return;

const USER = { id: 'retired-user', account: 'retired@example.test', nickname: '历史用户' };
const gate = () => {
  let release;
  const promise = new Promise((resolve) => { release = resolve; });
  return { promise, release };
};

async function grantRule(w, action, legacy = false) {
  const entered = gate();
  const pendingGrant = gate();
  const pending = retired.passwordGrant({ db: w.db, account: USER.account, legacy, grant: async () => {
    entered.release(); await pendingGrant.promise;
    return { access_token: 'test-only-retired-access' };
  } });
  await entered.promise;
  if (action === 'delete') w.db.deleteUser(USER.id);
  else {
    // 故意不递增会话版本：准确覆盖提交新增的独立 account 快照检查，不让版本检查掩盖它。
    const user = w.db.findUserById(USER.id);
    user.account = 'renamed@example.test';
    w.db.saveUser(user);
  }
  await w.db.flush();
  pendingGrant.release();
  const result = await pending;
  assert.equal(result.status, 401, 'a stale grant must fail as invalid_grant');
  assert.equal(result.error, 'invalid_grant');
  assert.equal(result.access_token, undefined);
  assert.equal(w.db.findUserByAccount(USER.account), null);
}

test('property: a retired upstream password grant rejects renamed or deleted users with invalid_grant', async () => {
  for (const action of ['delete', 'rename']) await replay({ users: [USER] }, (w) => grantRule(w, action));
  await rejectMutant('694cd79-rename', () => replay({ users: [USER] }, (w) => grantRule(w, 'rename', true)), /stale grant/);
  await rejectMutant('694cd79-delete-status', () => replay({ users: [USER] }, (w) => grantRule(w, 'delete', true)), /stale grant/);
});

function registryRule(access) {
  const now = Date.now();
  const user = { id: USER.id, tokensValidAfter: '2030-01-01T00:00:00.000Z' };
  const valid = { tokenType: 'access', userId: user.id, status: 'active', version: user.tokensValidAfter, expiresAt: now + 60000 };
  assert.equal(access(valid, user, now), true, 'a current registry entry needs no upstream iat');
  for (const patch of [{ status: 'revoked' }, { userId: 'other' }, { tokenType: 'refresh' }, { version: null }, { expiresAt: now }]) {
    assert.equal(access({ ...valid, ...patch }, user, now), false, JSON.stringify(patch));
  }
}

test('property: a retired gateway registry is authoritative over missing or newer upstream timestamps', async () => {
  registryRule(retired.registeredAccess);
  await throwMutant('64b21b0-registry', () => registryRule((entry, user, now) =>
    retired.registeredAccess(entry, user, now) && typeof entry.iat === 'number'));
});

test('property: retired gateway ownership aliases preserve reads and deletion cascades', async () => {
  function rule(store) {
    for (const ownerId of [USER.id, 'upstream-owner']) {
      assert.equal(store.listTrips(ownerId).length, 2);
      assert.deepEqual(store.listFavorites(ownerId), ['kyoto', 'dali']);
    }
    store.deleteUser(USER.id);
    assert.deepEqual(store.snapshot().trips, []);
    assert.deepEqual(store.snapshot().favorites, {});
  }
  const data = { users: [{ ...USER, source: 'gateway', gatewaySub: 'upstream-owner' }],
    trips: [{ id: 'local-trip', userId: USER.id }, { id: 'upstream-trip', userId: 'upstream-owner' }],
    favorites: { [USER.id]: ['kyoto'], 'upstream-owner': ['dali'] } };
  rule(retired.ownership(data));
  await throwMutant('434b379-ownership', () => rule(retired.ownership(data, true)));
});
