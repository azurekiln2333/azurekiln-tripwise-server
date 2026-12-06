'use strict';
/**
 * 测几个“上限”：裸 HTTP 往返地板、10 万行程下扫描 vs 索引、整库重写 vs 追加一行、口令哈希成本。
 * 输出直接给出新存储层（append-only log）相对整库重写的理论收益，以及异步 scrypt 的单次成本。
 *
 * 用法：
 *   node scripts/bench/ceilings.js [repo=.]
 *
 * 只用内置模块；临时文件在 TEST_TMP_DIR（缺省为系统临时目录）下创建并回收。
 */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const repo = path.resolve(process.argv[2] || '.');
const ms = (s) => Number(process.hrtime.bigint() - s) / 1e6;
const pct = (arr, q) => { const a = [...arr].sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(q * a.length))]; };

async function floor() {
  const child = spawn(process.execPath, ['-e', "require('http').createServer((q,r)=>{r.setHeader('Content-Type','application/json');r.end('{\"status\":\"ok\"}')}).listen(0,'127.0.0.1',function(){console.log('port '+this.address().port)})"], { stdio: ['ignore', 'pipe', 'inherit'] });
  const port = await new Promise((resolve) => child.stdout.on('data', (c) => { const m = /port (\d+)/.exec(String(c)); if (m) resolve(m[1]); }));
  const base = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 50; i += 1) await fetch(base).then((r) => r.arrayBuffer());
  const lat = []; const t0 = process.hrtime.bigint();
  for (let i = 0; i < 1000; i += 1) { const s = process.hrtime.bigint(); await fetch(base).then((r) => r.arrayBuffer()); lat.push(ms(s)); }
  const secs = ms(t0) / 1000;
  child.kill();
  const body = Buffer.byteLength('{\"status\":\"ok\"}');
  console.log(`bare node http (c=1): ${(1000 / secs).toFixed(0)} req/s p50 ${pct(lat, 0.5).toFixed(2)}ms p99 ${pct(lat, 0.99).toFixed(2)}ms`);
  // 客户端 fetch(p50) 与 body 大小换算的“每核上限”（仅供参考，受 loopback 与 Node fetch 开销限制）。
  console.log(`  note: fetch overhead dominates; body ${body} bytes`);
}

function scanVsIndex() {
  const users = Array.from({ length: 5000 }, () => crypto.randomUUID());
  const trips = Array.from({ length: 100000 }, (_, i) => ({ id: crypto.randomUUID(), userId: users[i % users.length], title: 'trip ' + i }));
  const target = users[17];
  for (let i = 0; i < 20; i += 1) trips.filter((t) => t.userId === target); // 预热 JIT
  let s = process.hrtime.bigint(); let n = 0;
  for (let i = 0; i < 200; i += 1) n += trips.filter((t) => t.userId === target).length;
  const scan = ms(s) / 200;
  s = process.hrtime.bigint();
  for (let i = 0; i < 200; i += 1) trips.filter((t) => t.userId === target).length; // 第二组重复测，减少首轮 JIT 抖动
  const scan2 = ms(s) / 200;
  const index = new Map();
  for (const t of trips) { if (!index.has(t.userId)) index.set(t.userId, []); index.get(t.userId).push(t); }
  s = process.hrtime.bigint();
  for (let i = 0; i < 200000; i += 1) n += index.get(target).length;
  const idx = ms(s) / 200000;
  console.log(`list own trips at 100k trips: filter ${scan.toFixed(3)}ms/${scan2.toFixed(3)}ms vs Map index ${(idx * 1000).toFixed(2)}us (${((scan + scan2) / 2 / idx).toFixed(0)}x) [${n}]`);
}

function rewriteVsAppend() {
  const dir = fs.mkdtempSync(path.join(process.env.TEST_TMP_DIR || os.tmpdir(), 'ceil-'));
  const pad = 'x'.repeat(260);
  const state = { users: [], trips: Array.from({ length: 100000 }, (_, i) => ({ id: crypto.randomUUID(), userId: 'u' + (i % 5000), title: 'trip ' + i, notes: pad })) };
  const file = path.join(dir, 'db.json');
  const runs = [];
  for (let i = 0; i < 5; i += 1) { const s = process.hrtime.bigint(); fs.writeFileSync(file + '.tmp', JSON.stringify(state, null, 1)); fs.renameSync(file + '.tmp', file); runs.push(ms(s)); }
  const size = fs.statSync(file).size;
  const log = path.join(dir, 'db.log');
  const fd = fs.openSync(log, 'a');
  const app = []; const appSync = [];
  for (let i = 0; i < 200; i += 1) fs.writeSync(fd, JSON.stringify({ op: 'put', c: 'trips', v: state.trips[i] }) + '\n'); // 预热
  for (let i = 0; i < 2000; i += 1) { const s = process.hrtime.bigint(); fs.writeSync(fd, JSON.stringify({ op: 'put', c: 'trips', v: state.trips[i] }) + '\n'); app.push(ms(s)); }
  for (let i = 0; i < 200; i += 1) { const s = process.hrtime.bigint(); fs.writeSync(fd, JSON.stringify({ op: 'put', c: 'trips', v: state.trips[i] }) + '\n'); fs.fsyncSync(fd); appSync.push(ms(s)); }
  fs.closeSync(fd);
  const full = pct(runs, 0.5);
  console.log(`persist one change at ${(size / 1048576).toFixed(1)} MiB: full rewrite p50 ${full.toFixed(0)}ms | append p50 ${pct(app, 0.5).toFixed(3)}ms (${(full / pct(app, 0.5)).toFixed(0)}x) | append+fsync p50 ${pct(appSync, 0.5).toFixed(2)}ms (${(full / pct(appSync, 0.5)).toFixed(0)}x)`);
  fs.rmSync(dir, { recursive: true, force: true });
}

async function kdf() {
  const passwords = require(path.join(repo, 'src/passwords'));
  const s = process.hrtime.bigint();
  for (let i = 0; i < 5; i += 1) await passwords.hashPassword('bench-pass-1');
  console.log(`passwords.hashPassword: ${(ms(s) / 5).toFixed(1)}ms each`);
}

(async () => {
  await floor();
  scanVsIndex();
  rewriteVsAppend();
  await kdf();
})().catch((err) => { console.error(err); process.exit(1); });
