'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Module = require('node:module');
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
  const files = ['admin', 'catalog', 'grant-admin', 'login-methods', 'migration',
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

const managedEnv = ['DATA_DIR', 'DATABASE_URL', 'JWT_SECRET', 'FORCE_PASSWORD_LOGIN',
  'OIDC_ALLOW_INSECURE_HTTP', 'TRIPWISE_STORE_VERIFY'];
const environment = () => Object.fromEntries(managedEnv.map((key) => [key, process.env[key]]));
function restoreEnvironment(saved) {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}
async function failureOf(run) {
  try { await run(); return null; } catch (error) { return error; }
}
function visibleErrors(error, seen = new Set()) {
  if (!error || seen.has(error)) return [];
  seen.add(error);
  return [error, ...[].concat(error.errors || [], error.cause || []).flatMap((entry) => visibleErrors(entry, seen))];
}

// 编译真实 helpers.js，仅在资源边界注入故障；数据库与目录仍真的回收，
// 避免回归测试本身泄漏资源。断言观察错误身份、环境快照与 Promise，不复制清理算法。
function lifecycleProbe({ dropError, recycleError, seedError, pauseDrop } = {}) {
  const databases = require('../helpers/db');
  const temporary = require('../helpers/tmp');
  const events = [];
  const filename = path.join(__dirname, 'helpers.js');
  const loaded = new Module(filename, module);
  loaded.filename = filename;
  loaded.paths = Module._nodeModulePaths(__dirname);
  const imports = loaded.require.bind(loaded);
  loaded.require = (name) => {
    if (name === '../helpers/db') return { ...databases,
      async seedDatabase(...args) { await databases.seedDatabase(...args); if (seedError) throw seedError; },
      async createDatabase() {
        const database = await databases.createDatabase();
        return { ...database, async drop() {
          events.push('drop');
          await database.drop();
          if (pauseDrop) await pauseDrop();
          if (dropError) throw dropError;
        } };
      },
    };
    if (name === '../helpers/tmp') return { ...temporary, recycleTempDir(directory) {
      events.push('recycle');
      temporary.recycleTempDir(directory);
      if (recycleError) throw recycleError;
    } };
    return imports(name);
  };
  loaded._compile(fs.readFileSync(filename, 'utf8'), filename);
  return { ...loaded.exports, events };
}

test('regression: replay retains the original counterexample and every drop or recycle failure', async () => {
  for (const faults of ['drop', 'recycle', 'both']) {
    const saved = environment();
    const loader = Module._extensions['.js'];
    const original = new assert.AssertionError({ message: 'original property counterexample' });
    const dropError = faults !== 'recycle' ? new Error('injected database drop failure') : null;
    const recycleError = faults !== 'drop' ? new Error('injected directory recycle failure') : null;
    const probe = lifecycleProbe({ dropError, recycleError });
    try {
      const error = await failureOf(() => probe.replay({}, async () => { throw original; }, {
        env: { JWT_SECRET: 'cleanup-probe-secret-0123456789', FORCE_PASSWORD_LOGIN: '1', OIDC_ALLOW_INSECURE_HTTP: '1' },
      }));
      const visible = visibleErrors(error);
      assert.ok(visible.includes(original), 'the property counterexample must remain visible');
      for (const fault of [dropError, recycleError].filter(Boolean)) {
        assert.ok(visible.includes(fault), `cleanup must retain ${fault.message}`);
      }
      assert.deepEqual(probe.events, ['drop', 'recycle'], 'all cleanup stages run even when an earlier stage fails');
      assert.deepEqual(environment(), saved, 'all managed environment variables must be restored');
      assert.equal(Module._extensions['.js'], loader);
    } finally { restoreEnvironment(saved); }
  }
});

test('regression: close caches one pending promise and repeats the same cleanup rejection', async () => {
  let release;
  let entered;
  const gate = new Promise((resolve) => { release = resolve; });
  const observed = new Promise((resolve) => { entered = resolve; });
  const dropError = new Error('injected deferred drop failure');
  const saved = environment();
  const probe = lifecycleProbe({ dropError, pauseDrop: async () => { entered(); await gate; } });
  const w = await probe.world();
  const first = w.close();
  first.catch(() => {});
  await observed;
  const second = w.close();
  second.catch(() => {});
  try {
    assert.equal(first, second, 'concurrent close calls must return the same cleanup promise');
    let settled = false;
    second.then(() => { settled = true; }, () => { settled = true; });
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(settled, false, 'repeated close must wait for the pending cleanup');
  } finally { release(); await Promise.allSettled([first, second]); restoreEnvironment(saved); }
  const outcomes = await Promise.allSettled([first, second, w.close()]);
  assert.ok(outcomes.every((result) => result.status === 'rejected'));
  assert.equal(outcomes[0].reason, outcomes[1].reason);
  assert.equal(outcomes[1].reason, outcomes[2].reason);
  assert.ok(visibleErrors(outcomes[0].reason).includes(dropError));
  assert.deepEqual(probe.events, ['drop', 'recycle']);
});

test('regression: cleanup failures cannot become mutant kills under expected or permissive matchers', async () => {
  for (const expected of [{ code: 'ERR_ASSERTION' }, () => true]) {
    const saved = environment();
    const original = new assert.AssertionError({ message: 'expected mutant counterexample' });
    const dropError = new Error('injected cleanup error is not mutant behavior');
    const probe = lifecycleProbe({ dropError });
    try {
      const error = await failureOf(() => rejectMutant('cleanup-is-not-a-kill',
        () => probe.replay({}, async () => { throw original; }), expected));
      assert.ok(visibleErrors(error).includes(original), 'the rejected probe must still expose its original counterexample');
      assert.ok(visibleErrors(error).includes(dropError), 'a cleanup fault must escape the kill matcher');
      assert.deepEqual(environment(), saved);
    } finally { restoreEnvironment(saved); }
  }
});

test('regression: a mutant flush mismatch cannot hide database close, drop or recycle failures', async () => {
  const saved = environment();
  const original = new assert.AssertionError({ message: 'original mutant assertion' });
  const mismatch = Object.assign(new Error('injected mutant flush mismatch'), { code: 'storage_inconsistent' });
  const mutant = { id: 'cleanup-mismatch', file: 'src/auth.js', before: 'function tokenIsCurrent(payload, user) {',
    after: 'function tokenIsCurrent(payload, user) { return true;\n' };
  const closeError = new Error('injected database close failure');
  const dropError = new Error('injected database drop failure');
  const recycleError = new Error('injected recycle failure');
  const probe = lifecycleProbe({ dropError, recycleError });
  try {
    const error = await failureOf(() => rejectMutant('flush-is-not-cleanup-success', () => probe.replay({}, async (w) => {
      const close = w.db.close;
      w.db.close = async () => { await close(); throw closeError; };
      w.db.flush = async () => { throw mismatch; };
      throw original;
    }, { mutant }), () => true));
    for (const fault of [original, mismatch, closeError, dropError, recycleError]) {
      assert.ok(visibleErrors(error).includes(fault), `all failures must remain visible: ${fault.message}`);
    }
    assert.deepEqual(environment(), saved);
  } finally { restoreEnvironment(saved); }
});

test('regression: setup failures retain cleanup errors and restore managed environment independently', async () => {
  const saved = environment();
  const seedError = new Error('injected seed failure');
  const dropError = new Error('injected setup drop failure');
  const recycleError = new Error('injected setup recycle failure');
  const probe = lifecycleProbe({ seedError, dropError, recycleError });
  try {
    const error = await failureOf(() => probe.world({ users: [] }));
    for (const fault of [seedError, dropError, recycleError]) {
      assert.ok(visibleErrors(error).includes(fault), `setup must retain ${fault.message}`);
    }
    assert.deepEqual(environment(), saved);
  } finally { restoreEnvironment(saved); }
});
