'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const databases = require('../helpers/db');
if (databases.bailWithoutDatabase()) return;

const { db, workspace, evidence } = require('./harness');
const users = require('../../src/sso-users');

const issuer = 'https://identity.example.test';
const identity = { issuer, subject: 'one', email: 'shared@example.test', emailVerified: true, name: 'Identity', username: 'shared' };

test('SSO identities use issuer/subject, never the local email or account', async (t) => {
  await workspace(t);
  const local = db.createUser({ account: 'shared@example.test', email: identity.email, role: 'admin' });
  const mapped = users.upsertSsoUser(identity, {});
  assert.notEqual(mapped.user.id, local.id);
  assert.equal(mapped.user.role, 'user');
  assert.equal(users.upsertSsoUser({ ...identity, email: 'changed@example.test' }, {}).user.id, mapped.user.id);
  const distinctSubject = users.upsertSsoUser({ ...identity, subject: 'two' }, {});
  const distinctIssuer = users.upsertSsoUser({ ...identity, issuer: 'https://other.example.test' }, {});
  assert.equal(new Set([local, mapped.user, distinctSubject.user, distinctIssuer.user].map((user) => user.id)).size, 4);
  assert.equal(new Set(db.listUsers().map((user) => user.account)).size, 4);
  await db.flush(); await db.reload(); await db.flush();
  assert.equal(users.findUserBySso(issuer, 'one').id, mapped.user.id);
  const disabled = db.findUserById(mapped.user.id);
  disabled.disabled = true; db.saveUser(disabled);
  assert.throws(() => users.upsertSsoUser(identity, {}), { reason: 'account_disabled' });
  assert.throws(() => users.upsertSsoUser({ ...identity, subject: 'new' }, { autoCreateUsers: false }), { reason: 'not_allowed' });
  await db.flush();
});

test('SSO verified-email policy enumerates booleans, strings, numbers and missing values', async (t) => {
  await workspace(t);
  const values = [true, false, 'true', 'false', 1, 0, null, undefined, {}, []];
  let combinations = 0;
  for (const emailVerified of values) {
    for (const allowed of [false, true]) {
      const subject = `subject-${combinations++}`;
      const current = { ...identity, subject, emailVerified };
      const cfg = { allowedEmailDomains: allowed ? ['example.test'] : [], adminEmails: ['SHARED@example.test'] };
      assert.equal(users.isSsoAdmin(current, cfg), emailVerified === true);
      assert.equal(users.isSsoAdmin(current, { ...cfg, adminSubjects: [subject] }), true, 'subject promotion is intentionally independent of email');
      if (allowed && emailVerified !== true) {
        assert.throws(() => users.upsertSsoUser(current, cfg), { reason: 'not_allowed' });
      } else {
        const result = users.upsertSsoUser(current, cfg);
        assert.equal(result.user.role, emailVerified === true ? 'admin' : 'user');
      }
    }
  }
  assert.throws(() => users.upsertSsoUser({ ...identity, subject: 'wrong-domain', email: 'x@other.test' }, {
    allowedEmailDomains: ['example.test'],
  }), { reason: 'not_allowed' });
  await db.flush();
  evidence(t, 'strict email verification', { combinations });
});
