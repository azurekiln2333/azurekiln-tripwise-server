'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const passwords = require('../src/passwords');

test('async scrypt preserves parameters, format and legacy hashes', async () => {
  const pending = passwords.hashPassword('p@ssw0rd-中文');
  assert.equal(typeof pending.then, 'function');
  const hash = await pending;
  assert.match(hash, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
  assert.equal(await passwords.verifyPassword('p@ssw0rd-中文', hash), true);
  assert.equal(await passwords.verifyPassword('wrong', hash), false);
  const salt = crypto.randomBytes(16);
  const legacy = `scrypt$${salt.toString('hex')}$${crypto.scryptSync('legacy-pass', salt, 32, { N: 16384 }).toString('hex')}`;
  assert.equal(await passwords.verifyPassword('legacy-pass', legacy), true);
});

test('malformed stored scrypt hashes never authenticate', async () => {
  for (const stored of [null, {}, 'plain-text', 'scrypt$$', 'scrypt$ff$', 'scrypt$ff$ff',
    `scrypt$${'00'.repeat(16)}$`, `scrypt$${'00'.repeat(16)}$zz`,
    `scrypt$${'00'.repeat(16)}$${'00'.repeat(31)}`, `scrypt$${'00'.repeat(16)}$${'00'.repeat(32)}extra`]) {
    assert.equal(await passwords.verifyPassword('anything', stored), false, JSON.stringify(stored));
  }
});
