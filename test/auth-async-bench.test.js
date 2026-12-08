'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { makeTempDir, recycleTempDir } = require('./helpers/tmp');

const summary = path.resolve(__dirname, '../scripts/bench/summary.js');
const metric = (name, value, extra = {}) => ({
  name, value, unit: name.endsWith('throughput') ? 'ops/s' : 'ms',
  dialect: 'postgres', revision: 'before-revision', ...extra,
});

function compare(t, before, after) {
  const directory = makeTempDir('bench-summary-');
  t.after(() => recycleTempDir(directory));
  const files = ['before', 'after'].map((name, index) => {
    const file = path.join(directory, name + '.txt');
    fs.writeFileSync(file, [before, after][index].map((item) => 'BENCH_METRIC ' + JSON.stringify(item)).join('\n'));
    return file;
  });
  return spawnSync(process.execPath, [summary, ...files], {
    encoding: 'utf8', timeout: 10000,
    env: { ...process.env, GITHUB_STEP_SUMMARY: '' },
  });
}

test('bench workflow compares explicit before_ref and after_ref revisions with one script set', () => {
  const workflow = fs.readFileSync(path.resolve(__dirname, '../.github/workflows/bench.yml'), 'utf8');
  assert.match(workflow, /before_ref:/);
  assert.match(workflow, /after_ref:/);
  assert.doesNotMatch(workflow, /baseline_ref:/);
  assert.match(workflow, /ref: \$\{\{ inputs\.before_ref \}\}[\s\S]*path: before/);
  assert.match(workflow, /ref: \$\{\{ inputs\.after_ref \}\}[\s\S]*path: after/);
  assert.match(workflow, /after\/scripts\/bench\/run\.js[\s\S]*before[\s\S]*bench-before\.txt/);
  assert.match(workflow, /after\/scripts\/bench\/run\.js[\s\S]*after[\s\S]*bench-after\.txt/);
});

test('benchmark summary reports latency and throughput factors in the correct directions', (t) => {
  const result = compare(t, [
    metric('health.login_storm.p50', 100, { workers: 16, samples: 50 }),
    metric('login.throughput', 20, { workers: 16 }),
  ], [
    metric('health.login_storm.p50', 1, { revision: 'after-revision', workers: 16, samples: 1000 }),
    metric('login.throughput', 40, { revision: 'after-revision', workers: 16 }),
  ]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /health\.login_storm\.p50.*100\.00x/);
  assert.match(result.stdout, /login\.throughput.*2\.00x/);
  assert.match(result.stdout, /before-revision/);
  assert.match(result.stdout, /after-revision/);
});

test('benchmark summary rejects an omitted candidate metric instead of hiding it', (t) => {
  const result = compare(t, [metric('health.login_storm.p50', 100), metric('write.scale.p50', 10)], [
    metric('health.login_storm.p50', 1, { revision: 'after-revision' }),
  ]);
  assert.notEqual(result.status, 0, 'a missing write metric must not produce a successful speed report');
});

for (const dimension of ['workers', 'concurrency', 'trips', 'users']) {
  test(`benchmark summary rejects incomparable ${dimension} dimensions`, (t) => {
    const result = compare(t, [metric('trips.scale.p50', 100, { [dimension]: 1 })], [
      metric('trips.scale.p50', 1, { [dimension]: 16, revision: 'after-revision' }),
    ]);
    assert.notEqual(result.status, 0, 'different workloads cannot be reported as a speedup');
  });
}

for (const dimension of ['revision', 'dialect', 'workers']) {
  test(`benchmark summary rejects mixed ${dimension} values across repeats`, (t) => {
    const first = metric('health.login_storm.p50', 100, { workers: 16 });
    const result = compare(t, [first, { ...first, [dimension]: dimension === 'workers' ? 8 : 'different' }], [
      { ...first, revision: 'after-revision', value: 1 }, { ...first, revision: 'after-revision', value: 2 },
    ]);
    assert.notEqual(result.status, 0, 'mixed revisions or workloads cannot be combined into one median');
  });
}

for (const value of [0, -1, null, '1']) {
  test(`benchmark summary rejects an invalid measurement ${JSON.stringify(value)}`, (t) => {
    const result = compare(t, [metric('write.scale.p50', value)], [metric('write.scale.p50', 1, { revision: 'after-revision' })]);
    assert.notEqual(result.status, 0, 'invalid measurements must not become Infinity/NaN or misleading factors');
  });
}

test('benchmark measurement executes every sample once with bounded concurrency', async () => {
  const { measure, positive } = require('../scripts/bench/lib');
  let active = 0;
  let maximum = 0;
  let calls = 0;
  const result = await measure(async () => {
    calls += 1;
    active += 1;
    maximum = Math.max(maximum, active);
    await new Promise((resolve) => setImmediate(resolve));
    active -= 1;
  }, { samples: 17, concurrency: 3, warmup: 2 });
  assert.equal(calls, 19);
  assert.equal(result.samples, 17);
  assert.equal(result.concurrency, 3);
  assert.equal(maximum, 3);
  assert.ok(result.p50 > 0 && result.p99 >= result.p50 && result.perSecond > 0);
  for (const value of [0, -1, 1.5, 'no']) assert.throws(() => positive(value, 1, 'samples'), /positive integer/);
});
