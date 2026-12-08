'use strict';
// 列出每个文件里最大的函数/对象块（按大括号配对粗算），并统计每个函数名在全仓库的引用次数，找候选死代码。
// 用法：node scripts/bench/slim/fnsizes.js [repo=.]
const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');
const repo = process.argv[2] || '.';
const files = execSync('git ls-files src web/assets scripts test', { cwd: repo, encoding: 'utf8' }).split('\n').filter((f) => f.endsWith('.js'));
const corpus = files.map((f) => fs.readFileSync(path.join(repo, f), 'utf8')).join('\n')
  + ['web/index.html', 'web/admin.html', 'web/share.html'].filter((f) => fs.existsSync(path.join(repo, f))).map((f) => fs.readFileSync(path.join(repo, f), 'utf8')).join('\n');
const rows = [];
for (const file of files.filter((f) => !f.startsWith('test/'))) {
  const lines = fs.readFileSync(path.join(repo, file), 'utf8').split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^\s{0,2}(?:async\s+)?function\s+(\w+)|^\s{0,2}(?:const|let)\s+(\w+)\s*=\s*(?:async\s*)?(?:\(|function|\{|\[)/.exec(lines[i]);
    if (!m) continue;
    const name = m[1] || m[2];
    let depth = 0; let started = false; let end = i;
    for (let j = i; j < lines.length; j += 1) {
      for (const ch of lines[j].replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g, '')) {
        if (ch === '{' || ch === '[') { depth += 1; started = true; }
        else if (ch === '}' || ch === ']') depth -= 1;
      }
      if (started && depth <= 0) { end = j; break; }
      if (!started && /;\s*$/.test(lines[j])) { end = j; break; }
    }
    const size = end - i + 1;
    const refs = (corpus.match(new RegExp(`\\b${name}\\b`, 'g')) || []).length;
    rows.push({ file, name, line: i + 1, size, refs });
  }
}
console.log('== largest blocks');
for (const r of [...rows].sort((a, b) => b.size - a.size).slice(0, 25)) console.log(`${String(r.size).padStart(5)}  ${r.file}:${r.line} ${r.name} (refs ${r.refs})`);
console.log('== referenced only once (definition) — dead-code candidates');
for (const r of rows.filter((x) => x.refs <= 1)) console.log(`${String(r.size).padStart(5)}  ${r.file}:${r.line} ${r.name}`);
