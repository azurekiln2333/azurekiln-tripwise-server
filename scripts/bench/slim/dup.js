'use strict';
// 粗测重复代码：把每行规范化（去空白、去纯括号/空行），用 8 行滑动窗口哈希，统计出现 ≥2 次的窗口覆盖的行数。
// 用法：node scripts/bench/slim/dup.js [repo=.]
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const repo = process.argv[2] || '.';
const W = 8;
const dirs = ['src', 'web/assets', 'test', 'scripts'];
const files = [];
function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(js|css|sh)$/.test(e.name)) files.push(p); } }
for (const d of dirs) walk(path.join(repo, d));
const windows = new Map();
const perFile = new Map();
for (const f of files) {
  const lines = fs.readFileSync(f, 'utf8').split('\n').map((l, i) => ({ t: l.trim().replace(/\s+/g, ' '), i })).filter((l) => l.t && !/^[{}()\[\];,]*$/.test(l.t) && !l.t.startsWith('//'));
  perFile.set(f, { total: fs.readFileSync(f, 'utf8').split('\n').length, lines, dup: new Set() });
  for (let k = 0; k + W <= lines.length; k += 1) {
    const h = crypto.createHash('sha1').update(lines.slice(k, k + W).map((l) => l.t).join('\n')).digest('hex');
    if (!windows.has(h)) windows.set(h, []);
    windows.get(h).push([f, k]);
  }
}
for (const hits of windows.values()) {
  if (hits.length < 2) continue;
  for (const [f, k] of hits) { const pf = perFile.get(f); for (let j = k; j < k + W; j += 1) pf.dup.add(pf.lines[j].i); }
}
const byDir = {};
for (const [f, pf] of perFile) {
  const rel = path.relative(repo, f).replace(/\\/g, '/');
  const d = rel.startsWith('web/assets') ? 'web/assets' : rel.split('/')[0];
  byDir[d] = byDir[d] || { total: 0, dup: 0 };
  byDir[d].total += pf.total; byDir[d].dup += pf.dup.size;
}
for (const [d, v] of Object.entries(byDir)) console.log(`${d.padEnd(11)} ${String(v.total).padStart(5)} lines, ${String(v.dup).padStart(4)} in repeated 8-line windows (${(100 * v.dup / v.total).toFixed(1)}%)`);
const top = [...perFile].map(([f, pf]) => [path.relative(repo, f).replace(/\\/g, '/'), pf.dup.size]).sort((a, b) => b[1] - a[1]).slice(0, 8);
console.log('top: ' + top.map(([f, n]) => `${f} ${n}`).join(', '));
