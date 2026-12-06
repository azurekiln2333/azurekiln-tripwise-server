'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('../src/jwt');
const { startServer } = require('./helpers/server');
const { databaseOrSkip, bailWithoutDatabase } = require('./helpers/db');

if (bailWithoutDatabase()) return;

async function request(server, method, url, body, token) {
  const response = await fetch(server.base + url, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

const INITIAL_ADMIN_RE = /初始管理员账号 (\S+) 初始密码 ([A-Za-z0-9_-]{16,})/;

async function readAll(server) {
  const { openStore } = require('../src/store');
  const store = openStore(server.database);
  try {
    await store.connect({ timeoutMs: 5000, retryMs: 200 });
    return await store.readAll();
  } finally {
    await store.close();
  }
}

test('ADMIN_ACCOUNTS is ignored: registration never grants admin', async (t) => {
  if (!databaseOrSkip(t)) return;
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
  if (!databaseOrSkip(t)) return;
  const first = await startServer();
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
  // 数据库只存哈希，明文密码不存在于任何行。
  for (const user of (await readAll(first)).users) {
    assert.ok(!JSON.stringify(user).includes(password));
  }

  // 已有可用管理员时重启不再创建、不再打印，原密码继续有效。
  const second = await startServer({ DATABASE_URL: first.database });
  t.after(() => second.stop());
  assert.doesNotMatch(second.output(), /初始管理员/);
  assert.equal((await request(second, 'POST', '/api/auth/login', { account, password })).status, 200);
});

test('a disabled initial admin is re-enabled with a new password and its old sessions end', async (t) => {
  if (!databaseOrSkip(t)) return;
  const first = await startServer();
  const [, account, password] = INITIAL_ADMIN_RE.exec(first.output());
  const login = await request(first, 'POST', '/api/auth/login', { account, password });
  await first.stop();
  // 直接改库：停用初始管理员，模拟“没有可用管理员”的启动。
  const { openStore } = require('../src/store');
  const store = openStore(first.database);
  try {
    await store.connect({ timeoutMs: 5000, retryMs: 200 });
    const user = (await store.readAll()).users.find((item) => item.account === account);
    user.disabled = true;
    await store.write({ users: { set: [user], del: [] } });
  } finally {
    await store.close();
  }

  const second = await startServer({ DATABASE_URL: first.database });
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
  if (!databaseOrSkip(t)) return;
  const server = await startServer({ seed: { admins: [{ account: 'admin@example.com', password: '123456' }] } });
  t.after(() => server.stop());
  const login = await request(server, 'POST', '/api/auth/login', { account: 'admin@example.com', password: '123456' });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.role, 'admin');
  const users = (await readAll(server)).users;
  assert.ok(users.some((user) => user.lastLoginAt));
  assert.equal(JSON.stringify(login.body).includes('passwordHash'), false);
});

test('disabled local users reject access, login and refresh', async (t) => {
  if (!databaseOrSkip(t)) return;
  const secret = 'test-only-local-signing-secret';
  const server = await startServer({ JWT_SECRET: secret }, {
    users: [{ id: 'disabled', account: 'disabled@example.com', nickname: '停用', disabled: true, role: 'user' }],
  });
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

test('same-millisecond resets invalidate only old sessions', async (t) => {
  if (!databaseOrSkip(t)) return;
  const { runScript } = require('./helpers/proc');
  const script = `
    (async () => {
      const assert = require('node:assert/strict');
      const db = require('./src/db');
      const auth = require('./src/auth');
      const jwt = require('./src/jwt');
      const config = require('./src/config');
      await db.init();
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
      await db.close();
    })().catch((err) => { console.error(err); process.exitCode = 1; });
  `;
  const result = await runScript(script, {});
  assert.equal(result.status, 0, result.stderr);
});
