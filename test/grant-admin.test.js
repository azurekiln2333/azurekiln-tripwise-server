'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { makeTempDir, recycleTempDir } = require('./helpers/server');

const scriptPath = path.resolve(__dirname, '../scripts/grant-admin.js');

test('grant-admin performs an offline atomic recovery and records an audit event', (t) => {
  const directory = makeTempDir('grant-admin-');
  t.after(() => recycleTempDir(directory));
  const dbFile = path.join(directory, 'db.json');
  fs.writeFileSync(dbFile, JSON.stringify({
    users: [{ id: 'locked-user', account: 'Admin@example.com', role: 'user', disabled: true }],
    events: [],
  }));
  const result = spawnSync(process.execPath, [scriptPath, 'admin@example.com'], {
    env: { ...process.env, DATA_DIR: directory }, encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  const data = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
  assert.equal(data.users[0].role, 'admin');
  assert.equal(data.users[0].disabled, false);
  assert.ok(data.users[0].tokensValidAfter);
  assert.equal(data.events.length, 1);
  assert.equal(data.events[0].actor.account, 'grant-admin');
  assert.equal(data.events[0].target.id, 'locked-user');
  assert.match(result.stdout, /离线授予/);
});

test('grant-admin warns about stopping service and rejects unknown accounts', (t) => {
  const directory = makeTempDir('grant-admin-invalid-');
  t.after(() => recycleTempDir(directory));
  fs.writeFileSync(path.join(directory, 'db.json'), JSON.stringify({ users: [], events: [] }));
  const missing = spawnSync(process.execPath, [scriptPath, 'missing@example.com'], {
    env: { ...process.env, DATA_DIR: directory }, encoding: 'utf8',
  });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /用户不存在/);
  const help = spawnSync(process.execPath, [scriptPath], { encoding: 'utf8' });
  assert.equal(help.status, 2);
  assert.match(help.stderr, /必须先停止/);
});
