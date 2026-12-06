'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const jwt = require('../src/jwt');
const { startServer, makeTempDir, recycleTempDir } = require('./helpers/server');

async function request(server, method, url, body, token) {
  const response = await fetch(server.base + url, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

test('ADMIN_ACCOUNTS is ignored: registration never grants admin', async (t) => {
  const server = await startServer({ ADMIN_ACCOUNTS: 'ADMIN@example.com' });
  t.after(() => server.stop());
  const created = await request(server, 'POST', '/api/auth/register', {
    account: 'admin@example.com', nickname: '管理员', password: '123456',
  });
  assert.equal(created.body.user.role, 'user');
  const config = await request(server, 'GET', '/api/auth/config');
  assert.equal(config.body.bootstrapOpen, true);
});

test('bootstrap code is printed once, single use, rate limited and never stored in plain text', async (t) => {
  const server = await startServer();
  t.after(() => server.stop());
  // 初始化码只出现在启动日志。
  const deadline = Date.now() + 5000;
  let match;
  while (!(match = /初始化码 ([A-Za-z0-9_-]{20,})/.exec(server.output()))) {
    if (Date.now() > deadline) throw new Error('bootstrap code not printed: ' + server.output());
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  const code = match[1];
  const dbText = fs.readFileSync(path.join(server.dataDir, 'db.json'), 'utf8');
  assert.equal(dbText.includes(code), false, 'db.json must store only the digest');

  for (const account of ['first@example.com', 'second@example.com']) {
    assert.equal((await request(server, 'POST', '/api/auth/register', { account, nickname: '用户', password: '123456' })).status, 201);
  }
  const first = await request(server, 'POST', '/api/auth/login', { account: 'first@example.com', password: '123456' });
  const second = await request(server, 'POST', '/api/auth/login', { account: 'second@example.com', password: '123456' });

  assert.equal((await request(server, 'POST', '/api/admin/bootstrap', { code })).status, 401);
  assert.equal((await request(server, 'POST', '/api/admin/bootstrap', {}, first.body.access_token)).status, 400);
  const wrong = await request(server, 'POST', '/api/admin/bootstrap', { code: 'wrong-code' }, first.body.access_token);
  assert.equal(wrong.status, 403);
  assert.equal(wrong.body.error, 'invalid_code');
  assert.equal((await request(server, 'GET', '/api/admin/users', undefined, first.body.access_token)).status, 403);

  const ok = await request(server, 'POST', '/api/admin/bootstrap', { code }, first.body.access_token);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.user.role, 'admin');
  assert.equal(ok.body.reloginRequired, true);
  // 旧令牌随身份变更失效，重新登录后才有管理员权限。
  assert.equal((await request(server, 'GET', '/api/admin/users', undefined, first.body.access_token)).status, 401);
  const relogin = await request(server, 'POST', '/api/auth/login', { account: 'first@example.com', password: '123456' });
  assert.equal((await request(server, 'GET', '/api/admin/users', undefined, relogin.body.access_token)).status, 200);

  // 同一个码、或任何码在已有管理员后都不可用。
  const reused = await request(server, 'POST', '/api/admin/bootstrap', { code }, second.body.access_token);
  assert.equal(reused.status, 409);
  assert.equal(reused.body.error, 'bootstrap_closed');
  assert.equal((await request(server, 'GET', '/api/auth/config')).body.bootstrapOpen, false);
  const events = await request(server, 'GET', '/api/admin/events?limit=5', undefined, relogin.body.access_token);
  const event = events.body.items.find((item) => item.action === 'user.bootstrap_admin');
  assert.ok(event);
  assert.equal(JSON.stringify(event).includes(code), false);
});

test('bootstrap locks after too many wrong codes until restart', async (t) => {
  const server = await startServer();
  t.after(() => server.stop());
  await request(server, 'POST', '/api/auth/register', { account: 'u@example.com', nickname: '用户', password: '123456' });
  const login = await request(server, 'POST', '/api/auth/login', { account: 'u@example.com', password: '123456' });
  const token = login.body.access_token;
  for (let i = 0; i < 10; i += 1) {
    assert.equal((await request(server, 'POST', '/api/admin/bootstrap', { code: 'nope-' + i }, token)).status, 403);
  }
  const locked = await request(server, 'POST', '/api/admin/bootstrap', { code: 'nope-final' }, token);
  assert.equal(locked.status, 429);
  assert.equal(locked.body.error, 'too_many_attempts');
});

test('login records a timestamp', async (t) => {
  const server = await startServer({ seed: { admins: [{ account: 'admin@example.com', password: '123456' }] } });
  t.after(() => server.stop());
  const login = await request(server, 'POST', '/api/auth/login', { account: 'admin@example.com', password: '123456' });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.role, 'admin');
  // 等待防抖落盘（Linux CI 比本机慢），之后再断言时间戳。
  const dbFile = path.join(server.dataDir, 'db.json');
  const readUsers = () => (fs.existsSync(dbFile) ? JSON.parse(fs.readFileSync(dbFile, 'utf8')).users : []);
  const deadline = Date.now() + 5000;
  while (!readUsers().some((user) => user.lastLoginAt)) {
    if (Date.now() > deadline) break;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  const data = { users: readUsers() };
  assert.ok(data.users[0].lastLoginAt);
  assert.equal(JSON.stringify(login.body).includes('passwordHash'), false);
});

test('disabled local users reject access, login and refresh even in gateway mode', async (t) => {
  const directory = makeTempDir('auth-disabled-');
  t.after(() => recycleTempDir(directory));
  const secret = 'test-only-local-signing-secret';
  fs.writeFileSync(path.join(directory, 'db.json'), JSON.stringify({
    users: [{ id: 'disabled', account: 'disabled@example.com', nickname: '停用', disabled: true }],
  }));
  const server = await startServer({ DATA_DIR: directory, JWT_SECRET: secret, OAUTH2_TOKEN_URL: 'http://127.0.0.1:1/token' });
  t.after(() => server.stop());
  const token = (typ) => jwt.sign({ iss: 'azurekiln-tripwise-server', sub: 'disabled', typ, iat: Date.now() / 1000, exp: Date.now() / 1000 + 60 }, secret);
  assert.equal((await request(server, 'GET', '/api/me', undefined, token('access'))).status, 401);
  const refresh = await request(server, 'POST', '/api/auth/refresh', { refresh_token: token('refresh') });
  assert.equal(refresh.status, 403);
  assert.equal(refresh.body.error, 'account_disabled');
  const login = await request(server, 'POST', '/api/auth/login', { account: 'disabled@example.com', password: '123456' });
  assert.equal(login.status, 403);
  assert.equal(login.body.error, 'account_disabled');
});

test('local JWTs precede gateway introspection and same-millisecond resets invalidate only old sessions', (t) => {
  const directory = makeTempDir('auth-sessions-');
  t.after(() => recycleTempDir(directory));
  const script = `
    (async () => {
      const assert = require('node:assert/strict');
      const db = require('./src/db');
      const auth = require('./src/auth');
      const jwt = require('./src/jwt');
      const config = require('./src/config');
      const oauth2 = require('./src/oauth2');
      let introspections = 0;
      oauth2.introspect = async () => { introspections++; return null; };
      const user = db.createUser({ account: 'admin@example.com', nickname: '管理员', role: 'admin' });
      Date.now = () => 1796212800123;
      const old = auth.issueLocalTokens(user);
      const req = (token) => ({ headers: { authorization: 'Bearer ' + token } });
      assert.equal((await auth.authenticate(req(old.access_token))).user.id, user.id);
      auth.invalidateSessions(user);
      assert.equal(await auth.authenticate(req(old.access_token)), null);
      assert.equal(auth.tokenIsCurrent(jwt.verify(old.refresh_token, config.jwtSecret, config.jwtIssuer), user), false);
      const current = auth.issueLocalTokens(user);
      assert.equal((await auth.authenticate(req(current.access_token))).role, 'admin');
      auth.invalidateSessions(user);
      assert.equal(await auth.authenticate(req(current.access_token)), null);
      assert.ok(await auth.authenticate(req(auth.issueLocalTokens(user).access_token)));
      assert.equal(introspections, 0);
      let status;
      const context = { req: req(auth.issueLocalTokens(user).access_token), json: (s) => { status = s; } };
      await auth.requireAdmin(() => { status = 200; })(context);
      assert.equal(status, 200);
      user.role = 'user';
      await auth.requireAdmin(() => { status = 200; })(context);
      assert.equal(status, 403);
      user.disabled = true;
      await auth.requireAdmin(() => { status = 200; })(context);
      assert.equal(status, 401);
      db.saveNow();
    })().catch((err) => { console.error(err); process.exitCode = 1; });
  `;
  const result = spawnSync(process.execPath, ['-e', script], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, DATA_DIR: directory, OAUTH2_TOKEN_URL: 'http://127.0.0.1:1/token' }, encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
});
