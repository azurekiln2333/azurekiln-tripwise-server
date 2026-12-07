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

async function grantRule(w, insecure = false) {
  const entered = gate();
  const pendingGrant = gate();
  const pending = retired.passwordGrant({ db: w.db, account: USER.account, insecure, grant: async () => {
    entered.release(); await pendingGrant.promise;
    return { access_token: 'test-only-retired-access' };
  } });
  await entered.promise;
  w.db.deleteUser(USER.id);
  await w.db.flush();
  pendingGrant.release();
  assert.equal(await pending, null, 'a grant completing after deletion must never recreate the account');
  assert.equal(w.db.findUserByAccount(USER.account), null);
}

test('property: a retired upstream password grant never recreates a user deleted during its await', async () => {
  await replay({ users: [USER] }, (w) => grantRule(w));
  await rejectMutant('694cd79', () => replay({ users: [USER] }, (w) => grantRule(w, true)), /must never recreate/);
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
    retired.registeredAccess(entry, user, now) && typeof entry.iat === 'number')));
});

test('property: gateway ownership aliases preserve reads and deletion cascades', async () => {
  async function rule(w) {
    const user = w.db.findUserById(USER.id);
    for (const ownerId of [user.id, user.gatewaySub]) {
      assert.equal(w.db.listTrips(ownerId).length, 2);
      assert.deepEqual(w.db.listFavorites(ownerId), ['kyoto', 'dali']);
    }
    w.db.deleteUser(user.id);
    await w.db.flush();
    const stored = await w.read();
    assert.deepEqual(stored.trips, []);
    assert.deepEqual(stored.favorites, {});
  }
  const data = { users: [{ ...USER, source: 'gateway', gatewaySub: 'upstream-owner' }],
    trips: [{ id: 'local-trip', userId: USER.id }, { id: 'upstream-trip', userId: 'upstream-owner' }],
    favorites: { [USER.id]: ['kyoto'], 'upstream-owner': ['dali'] } };
  await replay(data, rule);
  await rejectMutant('434b379-ownership', () => replay(data, rule, { mutant: {
    id: '434b379-ownership', file: 'src/db.js', before: 'function ownerIds(id) {', after: 'function ownerIds(id) { return [id];\n',
  } }));
});
