'use strict';

// 复用测试的 SQL 播种/回收；只对临时数据库读写，不修改连接串所指向的原库。
const { spawn, spawnSync } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');

if (!process.env.TEST_DATABASE_URL && process.env.DATABASE_URL) {
  process.env.TEST_DATABASE_URL = process.env.DATABASE_URL;
}
const { createDatabase, seedDatabase } = require('../../test/helpers/db');
const { makeTempDir, recycleTempDir } = require('../../test/helpers/tmp');
const { openStore } = require('../../src/store');

const repo = path.resolve(__dirname, '../..');
const target = path.resolve(process.argv[2] || repo);
const passwords = require(path.join(target, 'src/passwords'));
const revision = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: target, encoding: 'utf8' }).stdout.trim();
const ms = (start) => Number(process.hrtime.bigint() - start) / 1e6;

function positive(value, fallback, name) {
  const parsed = value === undefined ? fallback : Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw new Error(`${name} must be a positive integer`);
  return parsed;
}

async function stop(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  await new Promise((resolve) => {
    const timer = setTimeout(() => child.kill('SIGKILL'), 10000);
    child.once('exit', () => { clearTimeout(timer); resolve(); });
    child.kill('SIGTERM');
  });
}

async function start(dataDir, databaseUrl) {
  const child = spawn(process.execPath, [path.join(target, 'src/server.js')], {
    cwd: target, stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env, HOST: '127.0.0.1', PORT: '0', DATA_DIR: dataDir, DATABASE_URL: databaseUrl,
      JWT_SECRET: 'bench-secret-0123456789abcdef', FORCE_PASSWORD_LOGIN: '', TRIPWISE_STORE_VERIFY: '',
    },
  });
  let output = '', errors = '';
  child.stderr.on('data', (chunk) => { errors += chunk; });
  try {
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`bench server startup timed out: ${errors}`)), 120000);
      const onExit = (code) => { clearTimeout(timer); reject(new Error(`bench server exited ${code}: ${errors}`)); };
      child.once('exit', onExit);
      child.once('error', (err) => { clearTimeout(timer); reject(err); });
      child.stdout.on('data', function onData(chunk) {
        output += chunk;
        const found = /listening on http:\/\/localhost:(\d+)/.exec(output);
        if (!found) return;
        clearTimeout(timer);
        child.off('exit', onExit);
        child.stdout.off('data', onData);
        resolve({ child, base: `http://127.0.0.1:${found[1]}` });
      });
    });
  } catch (err) {
    await stop(child);
    throw err;
  }
}

async function withServer(initialData, run) {
  if (!process.env.TEST_DATABASE_URL) {
    throw new Error('bench requires TEST_DATABASE_URL or DATABASE_URL with CREATE/DROP DATABASE permission');
  }
  const database = await createDatabase();
  let dataDir, server;
  try {
    await seedDatabase(database.url, initialData);
    dataDir = makeTempDir('tripwise-bench-');
    const started = process.hrtime.bigint();
    server = await start(dataDir, database.url);
    return await run({ ...server, database, startupMs: ms(started) });
  } finally {
    try { if (server) await stop(server.child); }
    finally {
      try { await database.drop(); }
      finally { if (dataDir) recycleTempDir(dataDir); }
    }
  }
}

async function user(id = 'bench-user', account = 'bench@example.test') {
  const now = new Date().toISOString();
  return {
    id, account, nickname: 'bench', passwordHash: await passwords.hashPassword('bench-password-1'),
    source: 'local', role: 'admin', disabled: false, huaweiUnionId: null, huaweiOpenId: null,
    email: null, ssoIssuer: null, ssoSubject: null, createdAt: now, updatedAt: now,
    lastLoginAt: null, tokensValidAfter: null,
  };
}

const tripBody = { title: 'bench', destination: 'Kyoto', startDate: '2030-10-01', endDate: '2030-10-02', budget: 100 };
function trip(id, userId) {
  return {
    ...tripBody, id, userId, note: '', activities: [], todos: [], packing: [], expenses: [],
    bookings: [], journal: [], members: [], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

async function request(base, method, route, body, token, expected = 200) {
  const response = await fetch(base + route, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(120000),
  });
  const raw = await response.text();
  if (response.status !== expected) throw new Error(`${method} ${route}: expected ${expected}, got ${response.status}`);
  return route === '/' ? raw : JSON.parse(raw);
}

async function login(base, account = 'bench@example.test') {
  const result = await request(base, 'POST', '/api/auth/login', { account, password: 'bench-password-1' });
  if (!result.access_token) throw new Error('bench login returned no access token');
  return result.access_token;
}

async function measure(run, { samples = 300, concurrency = 1, warmup = 20 } = {}) {
  for (let i = 0; i < warmup; i += 1) await run();
  const latencies = [];
  let next = 0;
  const started = process.hrtime.bigint();
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < samples) {
      next += 1;
      const t0 = process.hrtime.bigint();
      await run();
      latencies.push(ms(t0));
    }
  }));
  latencies.sort((a, b) => a - b);
  return {
    p50: latencies[Math.floor(latencies.length * 0.5)],
    p99: latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.99))],
    perSecond: samples / (ms(started) / 1000), samples, concurrency,
  };
}

function metric(name, value, unit, dialect, extra = {}) {
  if (!Number.isFinite(value)) throw new Error(`${name}: non-finite benchmark result`);
  console.log(`${name}: ${value.toFixed(3)} ${unit}`);
  console.log(`BENCH_METRIC ${JSON.stringify({ name, value, unit, dialect, revision, ...extra })}`);
}

function timings(prefix, result, dialect, extra = {}) {
  const dimensions = { samples: result.samples, concurrency: result.concurrency, ...extra };
  metric(`${prefix}.p50`, result.p50, 'ms', dialect, dimensions);
  metric(`${prefix}.p99`, result.p99, 'ms', dialect, dimensions);
  metric(`${prefix}.throughput`, result.perSecond, 'ops/s', dialect, dimensions);
}

function main(run) {
  Promise.resolve().then(run).catch((err) => { console.error(err); process.exitCode = 1; });
}

function metadata() {
  return { revision, node: process.version, platform: process.platform, cpu: os.cpus()[0]?.model, cpus: os.availableParallelism() };
}

module.exports = { repo, target, passwords, positive, ms, stop, withServer, user, trip, tripBody, request, login, measure, metric, timings, main, metadata, openStore };
