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

const INITIAL_ADMIN_RE = /初始管理员账号 (\S+) 初始密码 ([A-Za-z0-9_-]{16,})/;

test('ADMIN_ACCOUNTS is ignored: registration never grants admin', async (t) => {
  const server = await startServer({ ADMIN_ACCOUNTS: 'ADMIN@example.com' });
  t.after(() => server.stop());
  const created = await request(server, 'POST', '/api/auth/register', {
    account: 'admin@example.com', nickname: '管理员', password: '123456',
  });
  assert.equal(created.body.user.role, 'user');
  const config = await request(server, 'GET', '/api/auth/config');
  assert.equal('bootstrapOpen' in config.body, false);
  // 旧的初始化码接口已删除。
  assert.equal((await request(server, 'POST', '/api/admin/bootstrap', { code: 'x' })).status, 404);
});

test('first start creates an admin whose initial password appears only in the startup log', async (t) => {
  const directory = makeTempDir('initial-admin-');
  t.after(() => recycleTempDir(directory));
  const first = await startServer({ DATA_DIR: directory });
  const match = INITIAL_ADMIN_RE.exec(first.output());
  assert.ok(match, 'initial admin line missing: ' + first.output());
  const [, account, password] = match;
  assert.equal(account, 'admin@tripwise.local');
  const login = await request(first, 'POST', '/api/auth/login', { account, password });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.role, 'admin');
  assert.equal((await request(first, 'GET', '/api/admin/users', undefined, login.body.access_token)).status, 200);
  const events = await request(first, 'GET', '/api/admin/events?limit=5', undefined, login.body.access_token);
  const event = events.body.items.find((item) => item.action === 'user.bootstrap_admin');
  assert.ok(event);
  assert.equal(JSON.stringify(event).includes(password), false);
  await first.stop();
  // 数据只存哈希，明文密码不落盘。
  assert.equal(fs.readFileSync(path.join(directory, 'db.json'), 'utf8').includes(password), false);

  // 已有可用管理员时重启不再创建、不再打印，原密码继续有效。
  const second = await startServer({ DATA_DIR: directory });
  t.after(() => second.stop());
  assert.doesNotMatch(second.output(), /初始管理员/);
  assert.equal((await request(second, 'POST', '/api/auth/login', { account, password })).status, 200);
});

test('a disabled initial admin is re-enabled with a new password and its old sessions end', async (t) => {
  const directory = makeTempDir('initial-admin-reset-');
  t.after(() => recycleTempDir(directory));
  const first = await startServer({ DATA_DIR: directory });
  const [, account, password] = INITIAL_ADMIN_RE.exec(first.output());
  const login = await request(first, 'POST', '/api/auth/login', { account, password });
  await first.stop();
  const file = path.join(directory, 'db.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  data.users.find((user) => user.account === account).disabled = true;
  fs.writeFileSync(file, JSON.stringify(data));

  const second = await startServer({ DATA_DIR: directory });
  t.after(() => second.stop());
  const match = INITIAL_ADMIN_RE.exec(second.output());
  assert.ok(match, 'no active admin, so a new initial password must be printed');
  assert.notEqual(match[2], password);
  assert.equal((await request(second, 'POST', '/api/auth/login', { account, password })).status, 401);
  assert.equal((await request(second, 'POST', '/api/auth/refresh', { refresh_token: login.body.refresh_token })).status, 401);
  const relogin = await request(second, 'POST', '/api/auth/login', { account, password: match[2] });
  assert.equal(relogin.status, 200);
  assert.equal(relogin.body.user.role, 'admin');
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

test('disabled local users reject access, login and refresh', async (t) => {
  const directory = makeTempDir('auth-disabled-');
  t.after(() => recycleTempDir(directory));
  const secret = 'test-only-local-signing-secret';
  fs.writeFileSync(path.join(directory, 'db.json'), JSON.stringify({
    users: [{ id: 'disabled', account: 'disabled@example.com', nickname: '停用', disabled: true }],
  }));
  const server = await startServer({ DATA_DIR: directory, JWT_SECRET: secret });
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

test('same-millisecond resets invalidate only old sessions', (t) => {
  const directory = makeTempDir('auth-sessions-');
  t.after(() => recycleTempDir(directory));
  const script = `
    (async () => {
      const assert = require('node:assert/strict');
      const db = require('./src/db');
      const auth = require('./src/auth');
      const jwt = require('./src/jwt');
      const config = require('./src/config');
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
    env: { ...process.env, DATA_DIR: directory }, encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
});
