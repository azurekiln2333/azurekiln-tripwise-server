'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// 必须在 require db / config 之前指定隔离的数据目录（node --test 每个文件独立进程）。
const dataDir = fs.mkdtempSync(path.join(process.env.TEST_TMP_DIR || os.tmpdir(), 'auth-async-unit-'));
process.env.DATA_DIR = dataDir;

const db = require('../src/db');
const settings = require('../src/settings');
const huawei = require('../src/huawei');
const passwords = require('../src/passwords');
const auth = require('../src/auth');
const { registerRoutes } = require('../src/routes/auth');
const adminRoutes = require('../src/routes/admin');

/**
 * 进程内各自的 deferred：routes/auth.js 通过模块对象调用 passwords.verifyPassword / huawei.exchangeAuthorizationCode，
 * 因此可以在同进程替换这两个导出，精确挂起 await，中途改状态，再放行。比 e2e 门闩更细地隔离单个字段。
 */

const routes = {};
registerRoutes({
  get: (pattern, ...handlers) => { routes['GET ' + pattern] = handlers[handlers.length - 1]; },
  post: (pattern, ...handlers) => { routes['POST ' + pattern] = handlers[handlers.length - 1]; },
  put() {}, delete() {},
});
const login = routes['POST /api/auth/login'];
const huaweiLogin = routes['POST /api/auth/huawei'];

// 用 identity 替换 requireAdmin，抓取未包装的 updateUser 以便直接调用（默认守卫需要真实 JWT）。
const originalRequireAdmin = auth.requireAdmin;
auth.requireAdmin = (handler) => handler;
const adminHandlers = {};
adminRoutes.registerRoutes({
  get: (pattern, ...handlers) => { adminHandlers['GET ' + pattern] = handlers[handlers.length - 1]; },
  post: (pattern, ...handlers) => { adminHandlers['POST ' + pattern] = handlers[handlers.length - 1]; },
  put: (pattern, ...handlers) => { adminHandlers['PUT ' + pattern] = handlers[handlers.length - 1]; },
  delete: (pattern, ...handlers) => { adminHandlers['DELETE ' + pattern] = handlers[handlers.length - 1]; },
});
auth.requireAdmin = originalRequireAdmin;
const updateUser = adminHandlers['PUT /api/admin/users/:id'];

function fakeCtx(body) {
  return {
    body, params: {}, query: {}, req: { headers: {} }, status: 0, payload: null,
    json(status, payload) { this.status = status; this.payload = payload; },
  };
}

function adminCtx(actor, targetId, body) {
  const ctx = fakeCtx(body);
  ctx.auth = { user: actor };
  ctx.params = { id: targetId };
  return ctx;
}

function methods({ huawei: huaweiOn = true, password = true } = {}) {
  return () => ({ password, register: true, huawei: huaweiOn, sso: false });
}

test('login rejects when tokensValidAfter changes while the hash is pending', async (t) => {
  const hash = await passwords.hashPassword('right-password');
  const user = db.createUser({ account: 'session-victim@example.test', nickname: 'v', passwordHash: hash });
  const originalVerify = passwords.verifyPassword;
  const originalMethods = settings.getEffectiveMethods;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  passwords.verifyPassword = async () => { await gate; return true; };
  settings.getEffectiveMethods = methods();
  t.after(() => { passwords.verifyPassword = originalVerify; settings.getEffectiveMethods = originalMethods; });

  const ctx = fakeCtx({ account: 'session-victim@example.test', password: 'right-password' });
  const pending = login(ctx);
  await new Promise((r) => setTimeout(r, 20));
  // 只改会话版本（例如管理员在别处吊销了该用户的会话），账号名与口令都不变。
  user.tokensValidAfter = new Date(Date.now() + 1000).toISOString();
  release();
  await pending;
  assert.equal(ctx.status, 401);
  assert.equal(ctx.payload.error, 'invalid_grant');
  assert.equal(ctx.payload.access_token, undefined);
});

test('login rejects when the account is renamed while the hash is pending', async (t) => {
  const hash = await passwords.hashPassword('right-password');
  const user = db.createUser({ account: 'rename-victim@example.test', nickname: 'v', passwordHash: hash });
  const originalVerify = passwords.verifyPassword;
  const originalMethods = settings.getEffectiveMethods;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  passwords.verifyPassword = async () => { await gate; return true; };
  settings.getEffectiveMethods = methods();
  t.after(() => { passwords.verifyPassword = originalVerify; settings.getEffectiveMethods = originalMethods; });

  const ctx = fakeCtx({ account: 'rename-victim@example.test', password: 'right-password' });
  const pending = login(ctx);
  await new Promise((r) => setTimeout(r, 20));
  user.account = 'renamed@example.test'; // 口令不变，只改账号名
  release();
  await pending;
  assert.equal(ctx.status, 401);
  assert.equal(ctx.payload.error, 'invalid_grant');
  assert.equal(ctx.payload.access_token, undefined);
});

test('login mints a token when nothing changes during the hash await', async (t) => {
  const hash = await passwords.hashPassword('right-password');
  db.createUser({ account: 'steady@example.test', nickname: 's', passwordHash: hash });
  const originalVerify = passwords.verifyPassword;
  const originalMethods = settings.getEffectiveMethods;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  passwords.verifyPassword = async () => { await gate; return true; };
  settings.getEffectiveMethods = methods();
  t.after(() => { passwords.verifyPassword = originalVerify; settings.getEffectiveMethods = originalMethods; });

  const ctx = fakeCtx({ account: 'steady@example.test', password: 'right-password' });
  const pending = login(ctx);
  await new Promise((r) => setTimeout(r, 20));
  release();
  await pending;
  assert.equal(ctx.status, 200, JSON.stringify(ctx.payload));
  assert.ok(ctx.payload.access_token);
});

test('huawei login rechecks the switch after the upstream exchange', async (t) => {
  const originalExchange = huawei.exchangeAuthorizationCode;
  const originalMethods = settings.getEffectiveMethods;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  huawei.exchangeAuthorizationCode = async () => { await gate; return { unionId: 'union-gate', openId: 'open-gate', nickname: 'gate' }; };
  settings.getEffectiveMethods = methods({ huawei: true });
  t.after(() => { huawei.exchangeAuthorizationCode = originalExchange; settings.getEffectiveMethods = originalMethods; });

  const ctx = fakeCtx({ authorizationCode: 'code-1' });
  const pending = huaweiLogin(ctx);
  await new Promise((r) => setTimeout(r, 20));
  settings.getEffectiveMethods = methods({ huawei: false }); // 等待期间管理员关掉华为登录
  release();
  await pending;
  assert.equal(ctx.status, 403);
  assert.equal(ctx.payload.error, 'login_method_disabled');
  assert.equal(ctx.payload.access_token, undefined);
  assert.equal(db.findUserByHuaweiId('union-gate', 'open-gate'), null, '关掉后不得创建/登录用户');
});

test('huawei login still mints a token when the switch stays on', async (t) => {
  const originalExchange = huawei.exchangeAuthorizationCode;
  const originalMethods = settings.getEffectiveMethods;
  huawei.exchangeAuthorizationCode = async () => ({ unionId: 'union-ok', openId: 'open-ok', nickname: 'ok' });
  settings.getEffectiveMethods = methods({ huawei: true });
  t.after(() => { huawei.exchangeAuthorizationCode = originalExchange; settings.getEffectiveMethods = originalMethods; });

  const ctx = fakeCtx({ authorizationCode: 'code-2' });
  await huaweiLogin(ctx);
  assert.equal(ctx.status, 200, JSON.stringify(ctx.payload));
  assert.ok(ctx.payload.access_token);
  assert.equal(ctx.payload.user.account, 'huawei:union-ok');
  const user = db.findUserByHuaweiId('union-ok', 'open-ok');
  assert.ok(user);
  const identity = await auth.authenticate({ headers: { authorization: 'Bearer ' + ctx.payload.access_token } });
  assert.equal(identity && identity.sub, user.id);
});

test('two admins demoting each other concurrently only lets one land', async (t) => {
  const hash = await passwords.hashPassword('dummy-password');
  const a1 = db.createUser({ account: 'admin-a@example.test', nickname: 'a', passwordHash: hash, role: 'admin', source: 'local' });
  const a2 = db.createUser({ account: 'admin-b@example.test', nickname: 'b', passwordHash: hash, role: 'admin', source: 'local' });
  const originalHash = passwords.hashPassword;
  const originalMethods = settings.getEffectiveMethods;
  settings.getEffectiveMethods = methods();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  // 两个请求同时卡在哈希 await：若状态检查发生在 await 之后而不是之前，两者都会看到“对方仍是管理员”。
  passwords.hashPassword = async () => { await gate; return hash; };
  t.after(() => { passwords.hashPassword = originalHash; settings.getEffectiveMethods = originalMethods; });

  const ctx1 = adminCtx(a1, a2.id, { role: 'user', password: 'new-password' });
  const ctx2 = adminCtx(a2, a1.id, { role: 'user', password: 'new-password' });
  const p1 = updateUser(ctx1);
  const p2 = updateUser(ctx2);
  await new Promise((r) => setTimeout(r, 20));
  release();
  await Promise.all([p1, p2]);

  assert.deepEqual([ctx1.status, ctx2.status].sort(), [200, 409], JSON.stringify([ctx1.payload, ctx2.payload]));
  assert.ok(db.listUsers().filter((u) => u.role === 'admin').length >= 1, '至少保留一个管理员');
});
