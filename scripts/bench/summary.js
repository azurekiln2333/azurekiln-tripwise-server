'use strict';

// 汇总同一 runner 上的多轮测量（各轮指标的中位数）；绝不把 Windows 文件存储旧数与 SQL CI 相除。
const fs = require('node:fs');
const DIMENSIONS = ['unit', 'dialect', 'workers', 'concurrency', 'trips', 'users'];

function median(list) {
  const sorted = [...list].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function collect(file) {
  const results = new Map();
  let revision;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line.startsWith('BENCH_METRIC ')) continue;
    const metric = JSON.parse(line.slice('BENCH_METRIC '.length));
    if (!metric || typeof metric.name !== 'string' || !metric.name
      || !['ms', 'ops/s'].includes(metric.unit) || typeof metric.dialect !== 'string'
      || typeof metric.revision !== 'string' || !metric.revision
      || !Number.isFinite(metric.value) || metric.value <= 0) throw new Error(`Invalid benchmark metric in ${file}`);
    if (revision !== undefined && revision !== metric.revision) throw new Error(`Mixed revisions in ${file}`);
    revision = metric.revision;
    if (!results.has(metric.name)) results.set(metric.name, { ...metric, values: [] });
    const previous = results.get(metric.name);
    if (DIMENSIONS.some((key) => previous[key] !== metric[key])) throw new Error(`Mixed workload dimensions: ${metric.name}`);
    previous.values.push(metric.value);
  }
  if (!results.size) throw new Error(`No benchmark metrics in ${file}`);
  for (const item of results.values()) item.median = median(item.values);
  return results;
}

const before = collect(process.argv[2]);
const after = collect(process.argv[3]);
if (before.size !== after.size || [...before.keys()].some((name) => !after.has(name))) {
  throw new Error('Baseline and candidate must contain the same benchmark metrics');
}
const lines = [
  '## SQL speed measurements',
  '',
  'Same runner, Node version, fixture, requests and measurement scripts; independent database per sample group.',
  'Median across repeats, not a statistical confidence interval. Latency factors are before/after; throughput factors are after/before.',
  '',
  '| Metric | Before | After | Factor | Rounds |',
  '|---|---:|---:|---:|---:|',
];
for (const [name, current] of after) {
  const previous = before.get(name);
  if (!previous || DIMENSIONS.some((key) => previous[key] !== current[key])) throw new Error(`Incomparable metric: ${name}`);
  if (previous.values.length !== current.values.length) throw new Error(`Unequal repeat counts: ${name}`);
  const factor = current.unit === 'ms' ? previous.median / current.median : current.median / previous.median;
  lines.push(`| ${name} (${current.dialect}) | ${previous.median.toFixed(3)} ${current.unit} | ${current.median.toFixed(3)} ${current.unit} | ${factor.toFixed(2)}x | ${current.values.length} |`);
}
lines.push('', `Baseline: \`${before.values().next().value.revision}\``, `Candidate: \`${after.values().next().value.revision}\``, '', 'Database commits are included in HTTP write/login responses; store verify mode is disabled for measurement (enabled in correctness CI).', 'CI test-job duration is reported separately from the regular CI run; the benchmark is never part of push CI.', '');
const output = lines.join('\n');
console.log(output);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, output);
