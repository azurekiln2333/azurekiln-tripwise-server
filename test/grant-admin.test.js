'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const databases = require('./helpers/db');
const { databaseOrSkip, bailWithoutDatabase } = require('./helpers/db');

if (bailWithoutDatabase()) return;


const scriptPath = path.resolve(__dirname, '../scripts/grant-admin.js');
// 子进程超时：脚本异常时若占着实例锁连接不退出，整个测试文件会挂死。
const CHILD_TIMEOUT_MS = 90000;

async function withDatabase(fn) {
  const database = await databases.createDatabase();
  try {
    return await fn(database.url);
  } finally {
    await database.drop().catch(() => {});
  }
}

test('grant-admin promotes and re-enables an account directly in the database', async (t) => {
  if (!databaseOrSkip(t)) return;
  await withDatabase(async (url) => {
    await databases.seedDatabase(url, {
      users: [{ id: 'locked-user', account: 'admin@example.com', role: 'user', disabled: true }],
      events: [],
    });
    const result = spawnSync(process.execPath, [scriptPath, 'admin@example.com'], {
      env: { ...process.env, DATABASE_URL: url }, encoding: 'utf8',
      timeout: CHILD_TIMEOUT_MS, killSignal: 'SIGKILL',
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /已授予/);
    const { openStore } = require('../src/store');
    const store = openStore(url);
    try {
      await store.connect({ timeoutMs: 5000, retryMs: 200 });
      const data = await store.readAll();
      assert.equal(data.users[0].role, 'admin');
      assert.equal(data.users[0].disabled, false);
      assert.ok(data.users[0].tokensValidAfter);
      assert.equal(data.events.length, 1);
      assert.equal(data.events[0].actor.account, 'grant-admin');
      assert.equal(data.events[0].target.id, 'locked-user');
    } finally {
      await store.close();
    }
  });
});

test('grant-admin warns about stopping the service and rejects unknown accounts', async (t) => {
  if (!databaseOrSkip(t)) return;
  await withDatabase(async (url) => {
    await databases.seedDatabase(url, { users: [], events: [] });
    const missing = spawnSync(process.execPath, [scriptPath, 'missing@example.com'], {
      env: { ...process.env, DATABASE_URL: url }, encoding: 'utf8',
      timeout: CHILD_TIMEOUT_MS, killSignal: 'SIGKILL',
    });
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /用户不存在/);
    const help = spawnSync(process.execPath, [scriptPath], {
      encoding: 'utf8', timeout: CHILD_TIMEOUT_MS, killSignal: 'SIGKILL',
    });
    assert.equal(help.status, 2);
    assert.match(help.stderr, /停服务|先停/);
  });
});
