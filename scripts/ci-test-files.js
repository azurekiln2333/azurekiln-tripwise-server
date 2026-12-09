'use strict';

/**
 * 逐个测试文件单独跑一遍，失败或超时就打印出来，最后按耗时列出每个文件。
 *
 * 整套 `node --test` 卡住时，日志里只有 ✖ 列表、没有汇总行，看不出卡在哪个文件。
 * 这个脚本让每个文件在自己的进程里跑并加超时，谁卡住一目了然。
 * 递归收集 test/ 下所有 *.test.js（含 test/props/、test/invariants/ 等子目录），跳过 helpers/。
 *
 * 用法：node scripts/ci-test-files.js [超时秒数]
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const repo = path.resolve(__dirname, '..');
const timeoutMs = Number(process.argv[2] || 180) * 1000;

function collect(dir) {
  const out = [];
  for (const entry of fs.readdirSync(path.join(repo, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      if (entry.name !== 'helpers' && entry.name !== 'node_modules') out.push(...collect(rel));
    } else if (entry.name.endsWith('.test.js')) {
      out.push(rel);
    }
  }
  return out;
}

const files = collect('test').sort();

const failed = [];
const timings = [];
for (const file of files) {
  const started = Date.now();
  const result = spawnSync(process.execPath, ['--test', '--test-timeout=120000', '--test-reporter=spec', file], {
    cwd: repo, encoding: 'utf8', timeout: timeoutMs, killSignal: 'SIGKILL',
  });
  const ms = Date.now() - started;
  const timedOut = Boolean(result.error);
  const ok = !timedOut && result.status === 0;
  timings.push({ file, ms, ok });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${file} ${(ms / 1000).toFixed(1)}s${timedOut ? ' (超时)' : ''}`);
  if (ok && file.startsWith('test/invariants/')) {
    for (const line of (result.stdout || '').split('\n').filter((value) => /^\s*ℹ \{"name":/.test(value))) {
      console.log(`  | ${line.trim()}`);
    }
  }
  if (ok) continue;
  failed.push({ file, timedOut });
  // 打印失败文件的关键行，方便在 CI 日志里直接定位。
  const lines = `${result.stdout || ''}${result.stderr || ''}`.split('\n')
    .filter((line) => /✖|Error|error:|expected|actual|assert|at /.test(line));
  for (const line of lines.slice(0, 40)) console.log(`  | ${line.trim()}`);
}

const total = timings.reduce((sum, item) => sum + item.ms, 0);
console.log(`\n按耗时排序（共 ${(total / 1000).toFixed(1)}s）：`);
for (const item of [...timings].sort((a, b) => b.ms - a.ms)) {
  console.log(`${(item.ms / 1000).toFixed(1).padStart(7)}s ${item.ok ? '' : 'FAIL '}${item.file}`);
}

if (failed.length) {
  console.log(`\n${failed.length} 个测试文件失败：${failed.map((item) => item.file).join(', ')}`);
  process.exit(1);
}
console.log(`\n${files.length} 个测试文件全部通过`);
