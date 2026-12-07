'use strict';

/**
 * 诊断用：逐个测试文件单独跑一遍，失败或超时就打印出来。
 *
 * 整套 `node --test` 卡住时，日志里只有 ✖ 列表、没有汇总行，看不出卡在哪个文件。
 * 这个脚本让每个文件在自己的进程里跑并加超时，谁卡住一目了然。
 *
 * 用法：node scripts/ci-test-files.js [超时秒数]
 */
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const repo = path.resolve(__dirname, '..');
const timeoutMs = Number(process.argv[2] || 180) * 1000;
const files = require('node:fs').readdirSync(path.join(repo, 'test'))
  .filter((name) => name.endsWith('.test.js'))
  .map((name) => `test/${name}`)
  .sort();

const failed = [];
for (const file of files) {
  const started = Date.now();
  const result = spawnSync(process.execPath, ['--test', '--test-timeout=120000', '--test-reporter=spec', file], {
    cwd: repo, encoding: 'utf8', timeout: timeoutMs, killSignal: 'SIGKILL',
  });
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  const timedOut = Boolean(result.error);
  const ok = !timedOut && result.status === 0;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${file} ${seconds}s${timedOut ? ' (超时)' : ''}`);
  if (ok) continue;
  failed.push({ file, timedOut, output: `${result.stdout || ''}${result.stderr || ''}` });
  // 打印失败文件的关键行，方便在 CI 日志里直接定位。
  const lines = `${result.stdout || ''}${result.stderr || ''}`.split('\n')
    .filter((line) => /✖|Error|error:|expected|actual|assert|at /.test(line));
  for (const line of lines.slice(0, 40)) console.log(`  | ${line.trim()}`);
}

if (failed.length) {
  console.log(`\n${failed.length} 个测试文件失败：${failed.map((item) => item.file).join(', ')}`);
  process.exit(1);
}
console.log(`\n${files.length} 个测试文件全部通过`);
