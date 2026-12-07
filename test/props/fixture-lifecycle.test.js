'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { startServer } = require('../helpers/server');
const { bailWithoutDatabase } = require('../helpers/db');
const { replay } = require('./helpers');
const { rejectMutant, throwMutant } = require('./mutants');

if (bailWithoutDatabase()) return;

const root = path.resolve(__dirname, '../..');

test('property: database configuration reflects injection after modules were loaded', async () => {
  async function rule(w) {
    const original = process.env.DATABASE_URL;
    try {
      for (const suffix of ['first', 'second', 'third']) {
        const url = new URL(original);
        url.pathname = `/injected-${suffix}`;
        process.env.DATABASE_URL = `  ${url}  `;
        assert.equal(w.config.databaseUrl, String(url));
      }
    } finally { process.env.DATABASE_URL = original; }
  }
  await replay({}, rule);
  await rejectMutant('3cb7e24-config', () => replay({}, rule, { mutant: {
    id: '3cb7e24-config', file: 'src/config.js',
    before: "  get databaseUrl() { return (process.env.DATABASE_URL || '').trim(); },",
    after: "  databaseUrl: (process.env.DATABASE_URL || '').trim(),",
  } }));
});

function skipRule(source) {
  let skipped = false;
  const noop = Object.assign(() => {}, { before() {}, after() {}, beforeEach() {} });
  const imports = (specifier) => {
    if (specifier === './helpers/db') return { bailWithoutDatabase() { skipped = true; return true; }, databaseOrSkip() {} };
    if (specifier === 'node:test') return noop;
    return {};
  };
  vm.runInNewContext(`(function (require) {\n${source}\n})`, {})(imports);
  assert.equal(skipped, true, 'database tests must import and call their skip helper');
}

test('property: database test entrypoints can skip without executing their fixtures', async () => {
  const files = ['admin', 'auth-legacy-data', 'catalog', 'grant-admin', 'login-methods', 'migration',
    'oidc-ttl', 'oidc', 'sso-config', 'sso-users'];
  for (const name of files) skipRule(fs.readFileSync(path.join(root, `test/${name}.test.js`), 'utf8'));
  const source = fs.readFileSync(path.join(root, 'test/admin.test.js'), 'utf8');
  await throwMutant('3cb7e24-import', () => skipRule(source.replace('databaseOrSkip, bailWithoutDatabase', 'databaseOrSkip')), { name: 'ReferenceError' });
});

test('property: server fixture disposal finishes shutdown before recycling its directory', async (t) => {
  const server = await startServer();
  t.after(() => server.stop());
  let exit;
  const exited = new Promise((resolve) => { exit = resolve; });
  const originalStop = server.stop;
  server.child.once('exit', () => exit());
  await originalStop();
  await exited;
  assert.ok(server.child.exitCode !== null || server.child.signalCode !== null);
  assert.equal(fs.existsSync(server.dataDir), false);
  await originalStop();

  // 原先的外部目录 after hook 已由 SQL 夹具取代。执行当前 stop 函数的真实函数体，
  // 只注入可观测的 halt/cleanup；这样没有 await 或先 cleanup 的回归都会被抓住。
  const probe = vm.runInNewContext(`(halt, cleanup) => (${server.stop.toString()})`);
  async function orderRule(dispose) {
    const steps = [];
    let release;
    let entered;
    const stopped = new Promise((resolve) => { release = resolve; });
    const observed = new Promise((resolve) => { entered = resolve; });
    const stop = async () => { entered(); await stopped; steps.push('stopped'); };
    const cleanup = async () => { steps.push('recycled'); };
    const pending = dispose(stop, cleanup);
    await observed;
    await Promise.resolve();
    try { assert.deepEqual(steps, [], 'recycle must follow awaited shutdown'); }
    finally { release(); await pending; }
    assert.deepEqual(steps, ['stopped', 'recycled']);
  }
  await orderRule((halt, cleanup) => probe(halt, cleanup)());
  const early = vm.runInNewContext(`(halt, cleanup) => (${server.stop.toString().replace('await halt();', 'halt();')})`);
  await rejectMutant('fe4e00c', () => orderRule((halt, cleanup) => early(halt, cleanup)()), /recycle must follow/);
});
