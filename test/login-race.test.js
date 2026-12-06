'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const passwords = require('../src/passwords');

/**
 * 口令哈希改成异步 scrypt 后，verifyPassword/hashPassword 返回悬而未决的 promise 期间，
 * 事件循环仍会处理其它 HTTP 请求。这里给 server 进程注入一个可控门闩：所有 scrypt 调用都卡住，
 * 精确构造“哈希等待期间用户被停用/删除/改密/关掉登录方式”的时序，断言最终都不下发令牌。
 * 这是历史竞态修复 694cd79（删除 mid-flight）、0608828 / 42b1d12（等待后复核开关）的同一模式。
 */

const repo = path.resolve(__dirname, '..');

/** 独占端口后释放，得到一个当前空闲的端口；每个用例只启动一个 server。 */
async function freePort() {
  const net = require('node:net');
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

const PRELOAD = `
  const crypto = require('crypto');
  const http = require('http');
  const real = crypto.scrypt;
  let waiters = [];
  let open = false;
  let entered = 0;
  let calls = 0;
  crypto.scrypt = function gated(...args) {
    calls += 1;
    if (open) return real.call(crypto, ...args);
    entered += 1;
    return new Promise((resolve, reject) => {
      waiters.push(() => real.call(crypto, ...args, (err, key) => (err ? reject(err) : resolve(key))));
    });
  };
  const control = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://control');
    let released = 0;
    if (url.pathname === '/release') {
      open = true;
      const list = waiters; waiters = []; released = list.length;
      for (const fn of list) fn();
    } else if (url.pathname === '/close') {
      open = false;
    } else if (url.pathname === '/release-one') {
      // LIFO 放行一个等待中的 scrypt（不改 open）：用于“只让改密完成、登录仍卡住”。
      const fn = waiters.pop();
      if (fn) { released = 1; fn(); }
    }
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ open, entered, calls, pending: waiters.length, released }));
  });
  control.listen(0, '127.0.0.1', () => console.log('gate-port ' + control.address().port));
`;

async function gatedServer(t, fixture) {
  const dataDir = fs.mkdtempSync(path.join(process.env.TEST_TMP_DIR || require('node:os').tmpdir(), 'login-race-'));
  if (fixture) fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify(fixture));
  const preloadFile = path.join(dataDir, 'gate-preload.js');
  fs.writeFileSync(preloadFile, PRELOAD);
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(repo, 'src/server.js')], {
    cwd: repo,
    env: {
      ...process.env, HOST: '127.0.0.1', PORT: String(port), DATA_DIR: dataDir,
      JWT_SECRET: 'race-secret-0123456789abcdef', FORCE_PASSWORD_LOGIN: '',
      NODE_OPTIONS: `--require=${preloadFile.replace(/\\/g, '/')}`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  let err = '';
  child.stdout.on('data', (c) => { out += c; });
  child.stderr.on('data', (c) => { err += c; });
  const deadline = Date.now() + 15000;
  let gatePort = null;
  while (Date.now() < deadline) {
    const listening = /listening on/.test(out);
    const gate = /gate-port (\d+)/.exec(out);
    if (listening && gate) { gatePort = gate[1]; break; }
    if (child.exitCode !== null) throw new Error(`server exited ${child.exitCode}: ${err || out}`);
    await new Promise((r) => setTimeout(r, 20));
  }
  if (!gatePort) throw new Error(`server did not start: ${err || out}`);

  const base = `http://127.0.0.1:${port}`;
  const controlBase = `http://127.0.0.1:${gatePort}`;
  const gate = async (action) => (await fetch(`${controlBase}/${action}`)).json();
  const call = async (method, url, body, token) => {
    const response = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, data: await response.json() };
  };
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      await new Promise((resolve) => { child.once('exit', resolve); child.kill(); });
    }
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
  return { base, call, gate, output: () => out + err };
}

let sharedHash = null;
async function fixtureHash() {
  if (!sharedHash) sharedHash = await passwords.hashPassword('race-password-1');
  return sharedHash;
}

async function fixture() {
  const passwordHash = await fixtureHash();
  return {
    users: [
      { id: 'race-admin', account: 'admin@example.test', nickname: '管理', role: 'admin', source: 'local', passwordHash, disabled: false },
      // 第二个管理员已绑定 SSO：关掉密码登录时护栏不会 lockout 拦截，才能测到登录复检。
      { id: 'race-sso-admin', account: 'sso-admin@example.test', nickname: 'SSO 管理', role: 'admin', source: 'sso', ssoSubject: 'subject-race', disabled: false },
      { id: 'race-user', account: 'race@example.test', nickname: '竞赛', role: 'user', source: 'local', passwordHash, disabled: false },
    ],
    settings: {
      loginMethods: { password: true, register: true, huawei: false },
      sso: { enabled: true, issuer: 'https://idp.example.test', clientId: 'client-race' },
    },
  };
}

/** 先放行门闩（open）拿到管理员令牌，再关门，后续 scrypt 全部卡住。 */
async function adminToken(server) {
  await server.gate('release');
  const login = await server.call('POST', '/api/auth/login', { account: 'admin@example.test', password: 'race-password-1' });
  assert.equal(login.status, 200, JSON.stringify(login.data));
  await server.gate('close');
  return login.data.access_token;
}

/** 发起登录 → 等它卡在 scrypt 上 → 执行 conflict → 放行 → 返回登录响应。 */
async function loginInterleaved(server, conflict) {
  const pending = server.call('POST', '/api/auth/login', { account: 'race@example.test', password: 'race-password-1' });
  let state = null;
  for (let i = 0; i < 500; i += 1) {
    state = await server.gate('state');
    if (state.pending > 0) break;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.ok(state && state.pending > 0, `login never reached the gated hash: ${JSON.stringify(state)}`);
  await conflict();
  await server.gate('release');
  return pending;
}

test('login does not mint tokens when the user is disabled while the hash is pending', async (t) => {
  const server = await gatedServer(t, await fixture());
  const token = await adminToken(server);
  const response = await loginInterleaved(server, async () => {
    const changed = await server.call('PUT', '/api/admin/users/race-user', { disabled: true }, token);
    assert.equal(changed.status, 200, JSON.stringify(changed.data));
  });
  assert.equal(response.status, 403);
  assert.equal(response.data.error, 'account_disabled');
  assert.equal(response.data.access_token, undefined);
});

test('login does not mint tokens when the user is deleted while the hash is pending', async (t) => {
  const server = await gatedServer(t, await fixture());
  const token = await adminToken(server);
  const response = await loginInterleaved(server, async () => {
    const deleted = await server.call('DELETE', '/api/admin/users/race-user', undefined, token);
    assert.equal(deleted.status, 200, JSON.stringify(deleted.data));
  });
  assert.equal(response.status, 401);
  assert.equal(response.data.error, 'invalid_grant');
  assert.equal(response.data.access_token, undefined);
});

test('login does not mint tokens when the password is reset while the hash is pending', async (t) => {
  const server = await gatedServer(t, await fixture());
  const token = await adminToken(server);
  // 先让登录卡在 scrypt 上。
  const pending = server.call('POST', '/api/auth/login', { account: 'race@example.test', password: 'race-password-1' });
  let state = null;
  for (let i = 0; i < 500; i += 1) {
    state = await server.gate('state');
    if (state.pending > 0) break;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.ok(state.pending > 0, 'login never reached the gated hash');
  // 改密自己也要哈希（也会卡住）：先发请求让它排进等待队列，再只放行它自己（LIFO）。
  const reset = server.call('PUT', '/api/admin/users/race-user', { password: 'brand-new-password' }, token);
  for (let i = 0; i < 500 && state.pending < 2; i += 1) {
    state = await server.gate('state');
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.equal(state.pending, 2, 'password reset never reached the gated hash');
  const one = await server.gate('release-one');
  assert.equal(one.released, 1);
  const changed = await reset;
  assert.equal(changed.status, 200, JSON.stringify(changed.data));
  // 登录的哈希结果现在已过期（口令已被换掉），仍只能回 401。
  await server.gate('release');
  const response = await pending;
  assert.equal(response.status, 401);
  assert.equal(response.data.error, 'invalid_grant');
  assert.equal(response.data.access_token, undefined);
  // 新口令立刻可用，旧口令不再可用。
  const fresh = await server.call('POST', '/api/auth/login', { account: 'race@example.test', password: 'brand-new-password' });
  assert.equal(fresh.status, 200, JSON.stringify(fresh.data));
  assert.ok(fresh.data.access_token);
  const stale = await server.call('POST', '/api/auth/login', { account: 'race@example.test', password: 'race-password-1' });
  assert.equal(stale.status, 401);
});

test('login does not mint tokens when password login is switched off while the hash is pending', async (t) => {
  const server = await gatedServer(t, await fixture());
  const token = await adminToken(server);
  const response = await loginInterleaved(server, async () => {
    const changed = await server.call('PUT', '/api/admin/settings/login-methods',
      { password: false, register: true, huawei: false }, token);
    assert.equal(changed.status, 200, JSON.stringify(changed.data));
  });
  const config = await server.call('GET', '/api/auth/config');
  assert.equal(config.data.methods.password, false);
  assert.equal(response.status, 403);
  assert.equal(response.data.error, 'login_method_disabled');
  assert.equal(response.data.access_token, undefined);
});

test('registration does not create a duplicate when the same account lands mid-hash', async (t) => {
  const server = await gatedServer(t, await fixture());
  const first = server.call('POST', '/api/auth/register', { account: 'newcomer@example.test', nickname: '新', password: 'newcomer-pass-1' });
  let state = null;
  for (let i = 0; i < 500; i += 1) {
    state = await server.gate('state');
    if (state.pending > 0) break;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.ok(state.pending > 0, 'register never reached the gated hash');
  const second = server.call('POST', '/api/auth/register', { account: 'newcomer@example.test', nickname: '新2', password: 'newcomer-pass-2' });
  for (let i = 0; i < 500 && state.pending < 2; i += 1) {
    state = await server.gate('state');
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.equal(state.pending, 2, 'second register never reached the gated hash');
  await server.gate('release');
  const [a, b] = await Promise.all([first, second]);
  assert.deepEqual([a.status, b.status].sort(), [201, 409], JSON.stringify([a.data, b.data]));
  // 只有一个账号可登录，且密码是胜出那次的。
  const winner = a.status === 201 ? 'newcomer-pass-1' : 'newcomer-pass-2';
  const loser = a.status === 201 ? 'newcomer-pass-2' : 'newcomer-pass-1';
  assert.equal((await server.call('POST', '/api/auth/login', { account: 'newcomer@example.test', password: winner })).status, 200);
  assert.equal((await server.call('POST', '/api/auth/login', { account: 'newcomer@example.test', password: loser })).status, 401);
});

test('async hashing keeps the stored format and verifies legacy sync hashes', async () => {
  const hash = await passwords.hashPassword('p@ssw0rd-中文');
  assert.match(hash, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
  assert.equal(await passwords.verifyPassword('p@ssw0rd-中文', hash), true);
  assert.equal(await passwords.verifyPassword('wrong', hash), false);
  // 旧版 scryptSync 写下的哈希必须照常验证（参数未变、格式未变）。
  const salt = crypto.randomBytes(16);
  const legacy = `scrypt$${salt.toString('hex')}$${crypto.scryptSync('legacy-pass', salt, 32, { N: 16384 }).toString('hex')}`;
  assert.match(legacy, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
  assert.equal(await passwords.verifyPassword('legacy-pass', legacy), true);
  assert.equal(await passwords.verifyPassword('legacy-pass', 'plain-text'), false);
  assert.equal(await passwords.verifyPassword('legacy-pass', null), false);
  // 同步 scryptSync 不得再出现在实现里：它就是事件循环卡顿的来源。
  assert.doesNotMatch(fs.readFileSync(path.join(repo, 'src/passwords.js'), 'utf8'), /scryptSync/);
});
