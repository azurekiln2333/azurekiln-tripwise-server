'use strict';

/**
 * 基线压测：对真实服务进程打 N 个请求，测几条典型路径的吞吐与延迟。
 * 并发固定 32，覆盖“读/带鉴权的读/写/静态文件”四类路径。
 *
 * 用法：
 *   node scripts/bench/bench.js [repo=.] [N=2000]
 *   npm run bench
 *
 * 只用内置模块；临时数据目录在 TEST_TMP_DIR（缺省为系统临时目录）下自动创建和回收。
 */

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const repo = process.argv[2] || '.';
const N = Number(process.argv[3] || 2000);
const CONCURRENCY = 32;

async function main() {
  const root = process.env.TEST_TMP_DIR || os.tmpdir();
  fs.mkdirSync(root, { recursive: true });
  const dataDir = fs.mkdtempSync(path.join(root, 'bench-'));
  const child = spawn(process.execPath, [path.join(repo, 'src/server.js')], {
    cwd: repo, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, HOST: '127.0.0.1', PORT: '0', DATA_DIR: dataDir, JWT_SECRET: 'bench-secret-0123456789abcdef' },
  });
  let stderr = '';
  child.stderr.on('data', (c) => { stderr += c; });
  const base = await new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error('start timeout: ' + stderr)), 10000);
    child.stdout.on('data', (c) => { out += c; const m = /listening on http:\/\/localhost:(\d+)/.exec(out); if (m) { clearTimeout(timer); resolve(`http://127.0.0.1:${m[1]}`); } });
    child.once('exit', (code) => reject(new Error('exited ' + code + ': ' + stderr)));
  });
  const json = async (method, url, body, token) => {
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json().catch(() => null) };
  };
  await json('POST', '/api/auth/register', { account: 'bench@example.com', nickname: 'bench', password: 'bench-pass-1' });
  const login = await json('POST', '/api/auth/login', { account: 'bench@example.com', password: 'bench-pass-1' });
  const token = login.data.access_token;
  for (let i = 0; i < 20; i += 1) {
    await json('POST', '/api/trips', { title: 'T' + i, destination: 'Kyoto', startDate: '2026-10-01', endDate: '2026-10-05', budget: 100 }, token);
  }

  const cases = [
    ['GET /api/health', () => fetch(base + '/api/health').then((r) => r.arrayBuffer())],
    ['GET /api/trips (auth, 20 trips)', () => fetch(base + '/api/trips', { headers: { Authorization: 'Bearer ' + token } }).then((r) => r.arrayBuffer())],
    ['POST /api/trips (write)', () => fetch(base + '/api/trips', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ title: 'W', destination: 'Kyoto', startDate: '2026-10-01', endDate: '2026-10-02', budget: 1 }) }).then((r) => r.arrayBuffer())],
    ['GET / (static html)', () => fetch(base + '/').then((r) => r.arrayBuffer())],
  ];
  const results = [];
  for (const [name, run] of cases) {
    for (let i = 0; i < 100; i += 1) await run();
    const lat = [];
    let next = 0;
    const t0 = process.hrtime.bigint();
    await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
      while (next < N) { next += 1; const s = process.hrtime.bigint(); await run(); lat.push(Number(process.hrtime.bigint() - s) / 1e6); }
    }));
    const secs = Number(process.hrtime.bigint() - t0) / 1e9;
    lat.sort((a, b) => a - b);
    const p = (q) => lat[Math.min(lat.length - 1, Math.floor(q * lat.length))].toFixed(2);
    results.push(`${name.padEnd(34)} ${(N / secs).toFixed(0).padStart(6)} req/s  p50 ${p(0.5)}ms  p99 ${p(0.99)}ms`);
  }
  // 等最后一个防抖保存落盘，再量大文件尺寸。
  await new Promise((r) => setTimeout(r, 200));
  const dbBytes = fs.statSync(path.join(dataDir, 'db.json')).size;
  child.kill();
  await new Promise((r) => child.once('exit', r));
  fs.rmSync(dataDir, { recursive: true, force: true });
  console.log(results.join('\n'));
  console.log(`db.json after bench: ${(dbBytes / 1024).toFixed(0)} KiB`);
}

main().catch((err) => { console.error(err); process.exit(1); });
