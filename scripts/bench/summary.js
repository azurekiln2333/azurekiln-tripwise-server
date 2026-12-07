'use strict';

// 汇总同一 runner 上的多轮测量（各轮指标的中位数）；绝不把 Windows 文件存储旧数与 SQL CI 相除。
const fs = require('node:fs');

function median(list) {
  const sorted = [...list].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function collect(file) {
  const results = new Map();
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line.startsWith('BENCH_METRIC ')) continue;
    const metric = JSON.parse(line.slice('BENCH_METRIC '.length));
    if (!results.has(metric.name)) results.set(metric.name, { ...metric, values: [] });
    results.get(metric.name).values.push(metric.value);
  }
  if (!results.size) throw new Error(`No benchmark metrics in ${file}`);
  for (const item of results.values()) item.median = median(item.values);
  return results;
}

const before = collect(process.argv[2]);
const after = collect(process.argv[3]);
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
  if (!previous || previous.unit !== current.unit || previous.dialect !== current.dialect) throw new Error(`Incomparable metric: ${name}`);
  if (previous.values.length !== current.values.length) throw new Error(`Unequal repeat counts: ${name}`);
  const factor = current.unit === 'ms' ? previous.median / current.median : current.median / previous.median;
  lines.push(`| ${name} (${current.dialect}) | ${previous.median.toFixed(3)} ${current.unit} | ${current.median.toFixed(3)} ${current.unit} | ${factor.toFixed(2)}x | ${current.values.length} |`);
}
lines.push('', `Baseline: \`${before.values().next().value.revision}\``, `Candidate: \`${after.values().next().value.revision}\``, '', 'Database commits are included in HTTP write/login responses; store verify mode is disabled for measurement (enabled in correctness CI).', 'CI test-job duration is reported separately from the regular CI run; the benchmark is never part of push CI.', '');
const output = lines.join('\n');
console.log(output);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, output);
