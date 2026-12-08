'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const databases = require('../helpers/db');
if (databases.bailWithoutDatabase()) return;

// workspace 捕获 openStore；只包装真实适配器的资源边界，不替换建库、连接或清理回调。
const stores = require('../../src/store');
const openStore = stores.openStore;
const adapters = [];
stores.openStore = (...args) => {
  const adapter = openStore(...args);
  adapters.push(adapter);
  return adapter;
};
let harness;
try { harness = require('./harness'); }
finally { stores.openStore = openStore; }
const { db, workspace, evidence } = harness;

for (const failures of [[], ['db'], ['fixture'], ['drop'], ['db', 'fixture', 'drop']]) {
  test(`workspace after attempts every cleanup and restores env: ${failures.join('+') || 'success'}`, async (t) => {
    const calls = [];
    const errors = Object.fromEntries(failures.map((name) => [name, new Error(`invariant cleanup ${name}`)]));
    const originalEnv = { DATABASE_URL: process.env.DATABASE_URL, TRIPWISE_STORE_VERIFY: process.env.TRIPWISE_STORE_VERIFY };
    const originalCreate = databases.createDatabase;
    const originalClose = db.close;
    let database;
    let cleanup;
    let fixture;
    let closeFixture;
    let drop;
    let world;
    // 有值与原来缺失两种环境都必须精确还原；这些 URL 只用于快照，不连接。
    process.env.DATABASE_URL = 'postgres://previous.invalid/invariant-lifecycle';
    delete process.env.TRIPWISE_STORE_VERIFY;
    const expectedEnv = { DATABASE_URL: process.env.DATABASE_URL, TRIPWISE_STORE_VERIFY: undefined };
    databases.createDatabase = async (...args) => {
      database = await originalCreate(...args);
      drop = database.drop.bind(database);
      database.drop = async () => {
        calls.push('drop');
        await drop();
        if (errors.drop) throw errors.drop;
      };
      return database;
    };
    // 失败注入发生在真实资源已释放之后，红例自身也不能泄漏连接或数据库。
    db.close = async () => {
      calls.push('db');
      await originalClose();
      if (errors.db) throw errors.db;
    };
    t.after(async () => {
      databases.createDatabase = originalCreate;
      db.close = originalClose;
      try { await originalClose(); }
      finally {
        try { if (closeFixture) await closeFixture(); }
        finally {
          try { if (drop) await drop(); }
          finally {
            for (const [key, value] of Object.entries(originalEnv)) {
              if (value === undefined) delete process.env[key]; else process.env[key] = value;
            }
          }
        }
      }
    });
    try {
      const firstAdapter = adapters.length;
      world = await workspace({ after(callback) {
        assert.equal(cleanup, undefined, 'workspace must register one owner callback');
        cleanup = callback;
      } });
      assert.equal(typeof cleanup, 'function');
      assert.equal(world.database, database, 'use the real workspace and isolated database');
      assert.equal(adapters.length, firstAdapter + 2, 'db adapter plus independent fixture reader');
      fixture = adapters.at(-1);
      const realFixtureClose = fixture.close.bind(fixture);
      let fixtureClosed = false;
      closeFixture = async () => {
        if (fixtureClosed) return;
        fixtureClosed = true;
        await realFixtureClose();
      };
      fixture.close = async () => {
        calls.push('fixture');
        await closeFixture();
        if (errors.fixture) throw errors.fixture;
      };
      assert.equal((await world.readAll()).settings.destinationsSeeded, true, 'setup must reach actual SQL');
      let caught;
      try { await cleanup(); } catch (error) { caught = error; }
      // 两个边界都会失败时，仍须执行后续关闭/drop；原错误不能被后一个错误覆盖。
      assert.deepEqual(calls, ['db', 'fixture', 'drop']);
      assert.deepEqual({ DATABASE_URL: process.env.DATABASE_URL, TRIPWISE_STORE_VERIFY: process.env.TRIPWISE_STORE_VERIFY }, expectedEnv);
      if (!failures.length) assert.equal(caught, undefined);
      else if (failures.length === 1) assert.equal(caught, errors[failures[0]], 'single failure keeps the original Error object');
      else {
        assert.ok(caught instanceof AggregateError);
        assert.deepEqual(caught.errors, failures.map((name) => errors[name]), 'keep each original error in cleanup order');
      }
      evidence(t, 'workspace lifecycle', { failures, calls, restoredEnvironment: true, originalErrorsPreserved: true });
    } finally {
      databases.createDatabase = originalCreate;
    }
  });
}
