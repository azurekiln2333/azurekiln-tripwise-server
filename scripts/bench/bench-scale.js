'use strict';
/**
 * 规模压测：先用真实接口注册一个用户，再往 db.json 塞入大量其他用户与行程，重启后测读写延迟。
 *
 * 用法：
 *   node scripts/bench/bench-scale.js [repo=.] [users=5000] [trips=100000] [N=300]
 * 例：node scripts/bench/bench-scale.js . 5000 100000 300
 *
 * 只用内置模块；临时数据目录在 TEST_TMP_DIR（缺省为系统临时目录）下创建。
 */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const repo = process.argv[2] || '.';
const USERS = Number(process.argv[3] || 5000);
const TRIPS = Number(process.argv[4] || 100000);
const N = Number(process.argv[5] || 300);

function start(dataDir) {
  const child = spawn(process.execPath, [path.join(repo, 'src/server.js')], {
    cwd: repo, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, HOST: '127.0.0.1', PORT: '0', DATA_DIR: dataDir, JWT_SECRET: 'bench-secret-0123456789abcdef' },
  });
  return new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error('start timeout')), 60000);
    child.stdout.on('data', (c) => { out += c; const m = /listening on http:\/\/localhost:(\d+)/.exec(out); if (m) { clearTimeout(timer); resolve({ child, base: `http://127.0.0.1:${m[1]}` }); } });
    child.once('exit', (code) => reject(new Error('exited ' + code)));
  });
}
async function stop(child) { child.kill('SIGINT'); await new Promise((r) => child.once('exit', r)); }

async function main() {
  const dataDir = fs.mkdtempSync(path.join(process.env.TEST_TMP_DIR || os.tmpdir(), 'bench-scale-'));
  let { child, base } = await start(dataDir);
  const post = (url, body, token) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) }).then((r) => r.json());
  await post('/api/auth/register', { account: 'bench@example.com', nickname: 'bench', password: 'bench-pass-1' });
  let token = (await post('/api/auth/login', { account: 'bench@example.com', password: 'bench-pass-1' })).access_token;
  for (let i = 0; i < 20; i += 1) await post('/api/trips', { title: 'T' + i, destination: 'Kyoto', startDate: '2026-10-01', endDate: '2026-10-05', budget: 100 }, token);
  await new Promise((r) => setTimeout(r, 200));
  await stop(child);

  const file = path.join(dataDir, 'db.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const template = data.trips[0];
  const now = new Date().toISOString();
  for (let u = 0; u < USERS; u += 1) {
    data.users.push({ id: crypto.randomUUID(), account: `u${u}@example.com`, nickname: 'u' + u, passwordHash: null, source: 'local', role: 'user', disabled: false, createdAt: now, updatedAt: now });
  }
  for (let t = 0; t < TRIPS; t += 1) {
    const owner = data.users[1 + (t % USERS)];
    data.trips.push({ ...structuredClone(template), id: crypto.randomUUID(), userId: owner.id, title: 'trip ' + t });
  }
  fs.writeFileSync(file, JSON.stringify(data));
  const bytes = fs.statSync(file).size;

  const t0 = Date.now();
  ({ child, base } = await start(dataDir));
  const startMs = Date.now() - t0;
  token = (await post('/api/auth/login', { account: 'bench@example.com', password: 'bench-pass-1' })).access_token;

  async function measure(name, run) {
    for (let i = 0; i < 20; i += 1) await run();
    const lat = [];
    const s0 = process.hrtime.bigint();
    for (let i = 0; i < N; i += 1) { const s = process.hrtime.bigint(); await run(); lat.push(Number(process.hrtime.bigint() - s) / 1e6); }
    const secs = Number(process.hrtime.bigint() - s0) / 1e9;
    lat.sort((a, b) => a - b);
    const p = (q) => lat[Math.min(lat.length - 1, Math.floor(q * lat.length))].toFixed(2);
    console.log(`${name.padEnd(30)} ${(N / secs).toFixed(0).padStart(6)} req/s  p50 ${p(0.5)}ms  p99 ${p(0.99)}ms  (sequential, c=1)`);
  }
  const auth = { Authorization: 'Bearer ' + token };
  await measure('GET /api/health', () => fetch(base + '/api/health').then((r) => r.arrayBuffer()));
  await measure('GET /api/trips (own 20)', () => fetch(base + '/api/trips', { headers: auth }).then((r) => r.arrayBuffer()));
  await measure('GET /api/me', () => fetch(base + '/api/me', { headers: auth }).then((r) => r.arrayBuffer()));
  await measure('POST /api/trips (write)', () => post('/api/trips', { title: 'W', destination: 'Kyoto', startDate: '2026-10-01', endDate: '2026-10-02', budget: 1 }, token));
  // 写后防抖保存会整份重写 db.json：测一次完整 stringify+写盘的耗时。
  const big = JSON.parse(fs.readFileSync(file, 'utf8'));
  const w0 = process.hrtime.bigint();
  fs.writeFileSync(file + '.probe', JSON.stringify(big, null, 1));
  console.log(`full db rewrite (stringify indent=1 + write): ${(Number(process.hrtime.bigint() - w0) / 1e6).toFixed(0)}ms`);
  fs.unlinkSync(file + '.probe');
  await stop(child);
  console.log(`db.json ${(bytes / 1048576).toFixed(1)} MiB, ${USERS} users, ${TRIPS} trips; server start ${startMs}ms`);
}
main().catch((err) => { console.error(err); process.exit(1); });
