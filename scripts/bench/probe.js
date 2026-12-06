'use strict';
/**
 * 两个探针：
 *  (1) db.json 损坏一个字节时服务是否会用空库覆盖它；
 *  (2) 登录风暴（16 路并发登录）期间 GET /api/health 的延迟与登录吞吐。
 * 用于验证同步 scryptSync 阻塞事件循环这一历史问题；异步化后 (2) 的 p50 应回落到亚毫秒级。
 *
 * 用法：
 *   node scripts/bench/probe.js [repo=.]
 *
 * 只用内置模块；临时数据目录在 TEST_TMP_DIR（缺省为系统临时目录）下创建。
 */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const repo = process.argv[2] || '.';
const root = process.env.TEST_TMP_DIR || os.tmpdir();
fs.mkdirSync(root, { recursive: true });
const ms = (s) => Number(process.hrtime.bigint() - s) / 1e6;
const pct = (arr, q) => { const a = [...arr].sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(q * a.length))]; };

function start(dataDir) {
  const child = spawn(process.execPath, [path.join(repo, 'src/server.js')], {
    cwd: repo, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, HOST: '127.0.0.1', PORT: '0', DATA_DIR: dataDir, JWT_SECRET: 'probe-secret-0123456789abcdef' },
  });
  let err = '';
  child.stderr.on('data', (c) => { err += c; });
  return new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (c) => { out += c; const m = /listening on http:\/\/localhost:(\d+)/.exec(out); if (m) resolve({ child, base: `http://127.0.0.1:${m[1]}`, err: () => err }); });
    child.once('exit', (code) => reject(new Error(`exited ${code}: ${err}`)));
  });
}
const stop = (child) => new Promise((r) => { child.once('exit', r); child.kill(); });
const post = (base, url, body) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());

async function corruption() {
  const dir = fs.mkdtempSync(path.join(root, 'probe-corrupt-'));
  let { child, base } = await start(dir);
  await post(base, '/api/auth/register', { account: 'keep@example.com', nickname: 'keep', password: 'keep-pass-1' });
  await new Promise((r) => setTimeout(r, 200));
  await stop(child);
  const file = path.join(dir, 'db.json');
  const before = JSON.parse(fs.readFileSync(file, 'utf8')).users.length;
  fs.appendFileSync(file, 'x'); // 模拟一次截断/半写/手工误编辑：多一个字节
  ({ child, base } = await start(dir));
  await new Promise((r) => setTimeout(r, 300));
  await stop(child);
  const text = fs.readFileSync(file, 'utf8');
  let after = 'unparseable';
  try { after = JSON.parse(text).users.length; } catch (_) { /* 仍是损坏文件 */ }
  console.log(`corrupt db.json: users before=${before}, after restart=${after}, file ${text.endsWith('x') ? 'kept as-is' : 'REWRITTEN'}`);
}

async function loginStorm() {
  const dir = fs.mkdtempSync(path.join(root, 'probe-storm-'));
  const { child, base } = await start(dir);
  await post(base, '/api/auth/register', { account: 'storm@example.com', nickname: 'storm', password: 'storm-pass-1' });
  async function healthLatency(durationMs) {
    const lat = []; const until = Date.now() + durationMs;
    while (Date.now() < until) { const s = process.hrtime.bigint(); await fetch(base + '/api/health').then((r) => r.arrayBuffer()); lat.push(ms(s)); }
    return lat;
  }
  const idle = await healthLatency(1500);
  let logins = 0; let running = true;
  const workers = Array.from({ length: 16 }, async () => {
    while (running) { await post(base, '/api/auth/login', { account: 'storm@example.com', password: 'storm-pass-1' }); logins += 1; }
  });
  const t0 = Date.now();
  const busy = await healthLatency(3000);
  running = false; await Promise.all(workers);
  const secs = (Date.now() - t0) / 1000;
  await stop(child);
  const f = (l) => `p50 ${pct(l, 0.5).toFixed(2)}ms p99 ${pct(l, 0.99).toFixed(1)}ms max ${pct(l, 1).toFixed(1)}ms`;
  console.log(`GET /api/health idle:                ${f(idle)}`);
  console.log(`GET /api/health during 16 logins:   ${f(busy)}  | login throughput ${(logins / secs).toFixed(0)}/s`);
}

(async () => { await corruption(); await loginStorm(); })().catch((err) => { console.error(err); process.exit(1); });
