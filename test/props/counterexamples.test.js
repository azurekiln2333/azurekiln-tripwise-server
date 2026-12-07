'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { bailWithoutDatabase } = require('../helpers/db');
const { replay, routes, call } = require('./helpers');

if (bailWithoutDatabase()) return;

const USER = { id: 'counter-user', account: 'counter@example.test', role: 'user' };
const ADMIN = { id: 'counter-admin', account: 'admin@example.test', role: 'admin' };
const MAX = 4 * 1024 * 1024;

function trip(w, remaining = MAX) {
  const value = w.routes('trips').newTrip(USER.id, { title: '反例', destination: '京都',
    startDate: new Date('2030-01-01'), endDate: new Date('2030-01-02') });
  if (remaining < MAX) value.note = 'x'.repeat(MAX - Buffer.byteLength(JSON.stringify(value)) - remaining);
  w.db.insertTrip(value);
  return value;
}

test('counterexample: packing template expansion must stay within the trip byte cap', {
  todo: 'src/routes/trips.js:293 checks only the empty request body, not generated template records',
}, async () => {
  await replay({ users: [USER] }, async (w) => {
    const value = trip(w, 100);
    const before = JSON.stringify(value);
    const result = await call(w, routes(w, 'trips'), 'POST /api/trips/:id/packing/template', {
      actor: w.db.findUserById(USER.id), params: { id: value.id },
    });
    if (result.status === 413) assert.equal(JSON.stringify(w.db.findTrip(value.id)), before);
    else assert.ok(Buffer.byteLength(JSON.stringify(w.db.findTrip(value.id))) <= MAX,
      'a successful generated append exceeded the persisted trip byte cap');
  });
});

test('counterexample: malformed booking dates must return 400 rather than throw RangeError', {
  todo: 'src/routes/trips.js:380 serializes dates before checking their validity',
}, async () => {
  await replay({ users: [USER] }, async (w) => {
    const value = trip(w);
    for (const field of ['start', 'end']) {
      const result = await call(w, routes(w, 'trips'), 'POST /api/trips/:id/bookings', {
        actor: w.db.findUserById(USER.id), params: { id: value.id }, body: { title: '酒店', [field]: 'not-a-date' },
      });
      assert.equal(result.status, 400);
      assert.deepEqual(w.db.findTrip(value.id).bookings, []);
    }
  });
});

test('counterexample: changing the only SSO issuer with password disabled must preserve an admin login path', {
  todo: 'src/sso-config.js:277 guards disabling SSO but not replacing its issuer',
}, async () => {
  const oldIssuer = 'https://old.example.test';
  await replay({ users: [{ ...ADMIN, source: 'sso', ssoIssuer: oldIssuer, ssoSubject: 'only-admin' }],
    settings: { loginMethods: { password: false, register: false, huawei: false },
      sso: { enabled: true, issuer: oldIssuer, clientId: 'client' } } }, async (w) => {
    const result = await call(w, routes(w, 'admin-sso'), 'PUT /api/admin/settings/sso', {
      actor: w.db.findUserById(ADMIN.id), body: { issuer: 'https://new.example.test' },
    });
    assert.equal(result.status, 409, 'the new issuer has no bound administrator');
    assert.equal(w.db.load().settings.sso.issuer, oldIssuer);
  });
});

test('counterexample: Huawei disabled during token exchange must not establish a new session', {
  todo: 'src/routes/auth.js:86 does not recheck the live method switch after the upstream await',
}, async () => {
  await replay({ users: [ADMIN] }, async (w) => {
    w.appSettings.save('huawei', { clientId: 'counter-client', clientSecret: 'counter-secret' }, ADMIN);
    await w.db.flush();
    const huawei = require('../../src/huawei');
    const original = huawei.exchangeAuthorizationCode;
    let entered;
    let release;
    const observed = new Promise((resolve) => { entered = resolve; });
    const gate = new Promise((resolve) => { release = resolve; });
    huawei.exchangeAuthorizationCode = async () => {
      entered(); await gate;
      return { unionId: 'counter-union', openId: 'counter-open', nickname: '反例' };
    };
    try {
      const pending = call(w, routes(w, 'auth'), 'POST /api/auth/huawei', { body: { authorizationCode: 'counter-code' } });
      await observed;
      w.db.load().settings.loginMethods.huawei = false;
      w.db.scheduleSave();
      release();
      const result = await pending;
      assert.equal(result.status, 403);
      assert.equal(result.body.access_token, undefined);
    } finally { release(); huawei.exchangeAuthorizationCode = original; }
  });
});
