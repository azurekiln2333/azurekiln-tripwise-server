'use strict';
// 合并 NODE_V8_COVERAGE 原始数据（含测试 spawn 出来的服务进程），按函数统计每个文件里从未执行过的函数。
// 用 V8 的 block coverage：函数级 range 的 count 为 0 即从未调用。只用内置模块。
//
// 用法：
//   1) set NODE_V8_COVERAGE=<cov 目录>; set NODE_OPTIONS=--require <repo>/scripts/bench/slim/cov-preload.js
//   2) npm test
//   3) node scripts/bench/slim/cov-merge.js <cov 目录> [repo=.]
const fs = require('node:fs');
const path = require('node:path');
const { fileURLToPath } = require('node:url');

const [covDir, repo = '.'] = process.argv.slice(2);
const root = path.resolve(repo).toLowerCase();
const files = new Map(); // file -> Map(funcKey -> {name, start, end, hit})
let skipped = 0;

for (const name of fs.readdirSync(covDir)) {
  let data;
  // 进程被 kill 时可能留下半写的报告：跳过，并计数。
  try { data = JSON.parse(fs.readFileSync(path.join(covDir, name), 'utf8')); } catch (_) { skipped += 1; continue; }
  for (const script of data.result || []) {
    if (!script.url.startsWith('file:')) continue;
    let file;
    try { file = path.resolve(fileURLToPath(script.url)); } catch { continue; }
    const rel = path.relative(root, file.toLowerCase());
    if (rel.startsWith('..') || !/^(src|web[\\/]assets|scripts)[\\/].*\.js$/.test(rel) || /smoke|ci-/.test(rel)) continue;
    const key = rel.replace(/\\/g, '/');
    if (!files.has(key)) files.set(key, new Map());
    const funcs = files.get(key);
    for (const fn of script.functions) {
      const range = fn.ranges[0];
      if (!range || range.startOffset === 0) continue; // 模块顶层
      const id = `${range.startOffset}:${range.endOffset}`;
      const prev = funcs.get(id) || { name: fn.functionName || '(anonymous)', start: range.startOffset, end: range.endOffset, hit: false };
      prev.hit = prev.hit || range.count > 0;
      funcs.set(id, prev);
    }
  }
}

let totalFns = 0; let deadFns = 0; let deadBytes = 0; let totalBytes = 0;
const rows = [];
for (const [file, funcs] of [...files].sort()) {
  const source = fs.readFileSync(path.join(repo, file), 'utf8');
  // 只统计最外层未执行函数，避免嵌套重复计数。
  const dead = [...funcs.values()].filter((f) => !f.hit)
    .filter((f, _, all) => !all.some((o) => o !== f && o.start <= f.start && o.end >= f.end && !o.hit));
  const lineOf = (offset) => source.slice(0, offset).split('\n').length;
  const deadLines = dead.reduce((n, f) => n + (lineOf(f.end) - lineOf(f.start) + 1), 0);
  totalFns += funcs.size; deadFns += dead.length; deadBytes += deadLines; totalBytes += source.split('\n').length;
  if (dead.length) rows.push(`${file.padEnd(28)} never-run fns ${String(dead.length).padStart(3)}  ~${String(deadLines).padStart(4)} lines: ${dead.slice(0, 6).map((f) => f.name + '@' + lineOf(f.start)).join(', ')}${dead.length > 6 ? ', …' : ''}`);
}
console.log(rows.join('\n'));
console.log(`\ntotal functions ${totalFns}, never executed ${deadFns}; never-executed lines ~${deadBytes} of ${totalBytes} in measured files; skipped ${skipped} truncated reports`);
