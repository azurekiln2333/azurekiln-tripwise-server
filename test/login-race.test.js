'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { startServer } = require('./helpers/server');
const { databaseOrSkip, bailWithoutDatabase } = require('./helpers/db');
const { makeTempDir, recycleTempDir } = require('./helpers/tmp');
const passwords = require('../src/passwords');

if (bailWithoutDatabase()) return;

/**
 * 口令哈希改成异步 scrypt 后，verifyPassword/hashPassword 返回悬而未决的 promise 期间，
 * 事件循环仍会处理其它 HTTP 请求。这里给 server 进程注入一个可控门闩：所有 scrypt 调用都卡住，
 * 精确构造“哈希等待期间用户被停用/删除/改密/关掉登录方式”的时序，断言最终都不下发令牌。
 * 这是历史竞态修复 694cd79（删除 mid-flight）、0608828 / 42b1d12（等待后复核开关）的同一模式。
 *
 * 门闩通过 NODE_OPTIONS=--require 注入到 src/server.js 子进程，并由同进程的控制端口放行；
 * 服务、数据库与 DATA_DIR 都由 startServer 准备（每个用例一个独立库）。
 */

const repo = path.resolve(__dirname, '..');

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
    // scrypt 是 callback API；保留 promisify 提供的原始回调，释放时只调用一次。
    waiters.push(() => real.call(crypto, ...args));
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

let sharedHash = null;
async function fixtureHash() {
  if (!sharedHash) sharedHash = await passwords.hashPassword('race-password-1');
  return sharedHash;
}

async function raceServer(t) {
  const passwordHash = await fixtureHash();
  const dataDir = makeTempDir('login-race-');
  const preloadFile = path.join(dataDir, 'gate-preload.js');
  fs.writeFileSync(preloadFile, PRELOAD);
  let server;
  t.after(async () => {
    try { if (server) await server.stop(); }
    finally { recycleTempDir(dataDir); }
  });
  server = await startServer({
    DATA_DIR: dataDir,
    FORCE_PASSWORD_LOGIN: '',
    NODE_OPTIONS: `--require=${preloadFile.replace(/\\/g, '/')}`,
  }, {
    users: [
      { id: 'race-admin', account: 'admin@example.test', nickname: '管理', role: 'admin', source: 'local', passwordHash, disabled: false },
      // 第二个管理员已绑定 SSO：关掉密码登录时护栏不会 lockout 拦截，才能测到登录复检。
      { id: 'race-sso-admin', account: 'sso-admin@example.test', nickname: 'SSO 管理', role: 'admin', source: 'sso', ssoIssuer: 'https://idp.example.test', ssoSubject: 'subject-race', disabled: false },
      { id: 'race-user', account: 'race@example.test', nickname: '竞赛', role: 'user', source: 'local', passwordHash, disabled: false },
    ],
    settings: {
      loginMethods: { password: true, register: true, huawei: false },
      sso: { enabled: true, issuer: 'https://idp.example.test', clientId: 'client-race' },
    },
  });
  // 门闩端口由注入的 preload 打印在服务同一个 stdout 上（启动行之后）。
  let gatePort = null;
  for (let i = 0; i < 500 && !gatePort; i += 1) {
    const found = /gate-port (\d+)/.exec(server.output());
    if (found) gatePort = found[1];
    else await new Promise((r) => setTimeout(r, 20));
  }
  assert.ok(gatePort, `gate did not start: ${server.stderr() || server.output()}`);
  const controlBase = `http://127.0.0.1:${gatePort}`;
  const gate = async (action) => (await fetch(`${controlBase}/${action}`)).json();
  const call = async (method, url, body, token) => {
    const response = await fetch(server.base + url, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, data: await response.json() };
  };
  return { base: server.base, call, gate, output: () => server.output() + server.stderr() };
}

/** 等门闩上挂起至少 `count` 个 scrypt 调用。 */
async function waitPending(server, count) {
  let state = null;
  for (let i = 0; i < 500; i += 1) {
    state = await server.gate('state');
    if (state.pending >= count) return state;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.fail(`gated hash never reached ${count} pending: ${JSON.stringify(state)}`);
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
  await waitPending(server, 1);
  await conflict();
  await server.gate('release');
  return pending;
}

test('login does not mint tokens when the user is disabled while the hash is pending', async (t) => {
  if (!databaseOrSkip(t)) return;
  const server = await raceServer(t);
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
  if (!databaseOrSkip(t)) return;
  const server = await raceServer(t);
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
  if (!databaseOrSkip(t)) return;
  const server = await raceServer(t);
  const token = await adminToken(server);
  // 先让登录卡在 scrypt 上。
  const pending = server.call('POST', '/api/auth/login', { account: 'race@example.test', password: 'race-password-1' });
  await waitPending(server, 1);
  // 改密自己也要哈希（也会卡住）：先发请求让它排进等待队列，再只放行它自己（LIFO）。
  const reset = server.call('PUT', '/api/admin/users/race-user', { password: 'brand-new-password' }, token);
  await waitPending(server, 2);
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
  if (!databaseOrSkip(t)) return;
  const server = await raceServer(t);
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
  if (!databaseOrSkip(t)) return;
  const server = await raceServer(t);
  const first = server.call('POST', '/api/auth/register', { account: 'newcomer@example.test', nickname: '新', password: 'newcomer-pass-1' });
  await waitPending(server, 1);
  const second = server.call('POST', '/api/auth/register', { account: 'newcomer@example.test', nickname: '新2', password: 'newcomer-pass-2' });
  await waitPending(server, 2);
  await server.gate('release');
  const [a, b] = await Promise.all([first, second]);
  assert.deepEqual([a.status, b.status].sort(), [201, 409], JSON.stringify([a.data, b.data]));
  // 只有一个账号可登录，且密码是胜出那次的。
  const winner = a.status === 201 ? 'newcomer-pass-1' : 'newcomer-pass-2';
  const loser = a.status === 201 ? 'newcomer-pass-2' : 'newcomer-pass-1';
  assert.equal((await server.call('POST', '/api/auth/login', { account: 'newcomer@example.test', password: winner })).status, 200);
  assert.equal((await server.call('POST', '/api/auth/login', { account: 'newcomer@example.test', password: loser })).status, 401);
});

for (const kind of ['create', 'update']) {
  test(`admin ${kind} cannot finish after logout revokes its pending request bearer`, async (t) => {
    const server = await raceServer(t);
    const token = await adminToken(server);
    const before = await server.call('GET', '/api/admin/events', undefined, token);
    const body = kind === 'create'
      ? { account: 'new@example.test', nickname: '新用户', password: 'new-password' }
      : { password: 'new-password' };
    const pending = server.call(kind === 'create' ? 'POST' : 'PUT',
      kind === 'create' ? '/api/admin/users' : '/api/admin/users/race-user', body, token);
    await waitPending(server, 1);
    const logout = await server.call('POST', '/api/auth/logout', { access_token: token });
    assert.equal(logout.status, 200);
    assert.equal((await server.call('GET', '/api/me', undefined, token)).status, 401);
    await server.gate('release');
    const response = await pending;
    assert.equal(response.status, 403, 'a revoked administrator bearer must not authorize a write');
    assert.equal(response.data.error, 'forbidden');
    const freshToken = await adminToken(server);
    const after = await server.call('GET', '/api/admin/events', undefined, freshToken);
    assert.deepEqual(after.data.items, before.data.items, 'rejected mutations must not emit success audit events');
    const users = await server.call('GET', '/api/admin/users?q=new@example.test', undefined, freshToken);
    assert.equal(users.data.total, 0);
    await server.gate('release');
    assert.equal((await server.call('POST', '/api/auth/login',
      { account: 'race@example.test', password: 'race-password-1' })).status, 200);
  });
}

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
