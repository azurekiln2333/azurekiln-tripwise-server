'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { bailWithoutDatabase, createDatabase } = require('./helpers/db');

if (bailWithoutDatabase()) return;

const db = require('../src/db');
const settings = require('../src/settings');
const huawei = require('../src/huawei');
const passwords = require('../src/passwords');
const auth = require('../src/auth');
const bootstrap = require('../src/bootstrap');

// 每个用例一个数据库；测试默认串行，模块替换仅在该用例期间生效。
let database;
test.beforeEach(async () => {
  database = await createDatabase();
  process.env.DATABASE_URL = database.url;
  await db.init();
});
test.afterEach(async () => {
  try { await db.flush(); }
  finally {
    await db.close();
    if (database) await database.drop();
  }
});

/** 捕获 handler；只替换注册时的权限包装，handler 自身的等待后复核保留。 */
function handlers(module) {
  const original = auth.requireAdmin;
  auth.requireAdmin = (handler) => handler;
  const result = {};
  try {
    const router = {};
    for (const method of ['get', 'post', 'put', 'delete']) {
      router[method] = (pattern, ...chain) => { result[`${method.toUpperCase()} ${pattern}`] = chain.at(-1); };
    }
    module.registerRoutes(router);
  } finally { auth.requireAdmin = original; }
  return result;
}
const routes = handlers(require('../src/routes/auth'));
const admins = handlers(require('../src/routes/admin'));
const login = routes['POST /api/auth/login'];
const register = routes['POST /api/auth/register'];
const huaweiLogin = routes['POST /api/auth/huawei'];
const createUser = admins['POST /api/admin/users'];
const updateUser = admins['PUT /api/admin/users/:id'];

function ctx(body, actor, id) {
  const token = actor && auth.issueLocalTokens(actor).access_token;
  return {
    body, params: { id }, query: {}, req: { headers: token ? { authorization: 'Bearer ' + token } : {} }, status: 0, payload: null,
    ...(actor ? { auth: { user: actor } } : {}),
    json(status, payload) { this.status = status; this.payload = payload; },
  };
}

/** 用 entered/release 握手精确暂停 await，不靠固定 sleep 猜处理器进度。 */
function pause(t, object, key, value) {
  const original = object[key];
  let entered, release;
  const reached = new Promise((resolve) => { entered = resolve; });
  const gate = new Promise((resolve) => { release = resolve; });
  object[key] = async () => { entered(); await gate; return value; };
  t.after(() => { release(); object[key] = original; });
  return { reached, release };
}

function methods(t, overrides = {}) {
  const original = settings.getEffectiveMethods;
  const current = { password: true, register: true, huawei: true, sso: false, ...overrides };
  settings.getEffectiveMethods = () => current;
  t.after(() => { settings.getEffectiveMethods = original; });
  return current;
}

for (const change of ['disabled', 'deleted', 'passwordHash', 'account', 'tokensValidAfter', 'method']) {
  test(`password login rejects ${change} changed during the hash await`, async (t) => {
    const user = db.createUser({ account: 'victim@example.test', nickname: 'v', passwordHash: 'old-hash' });
    const flags = methods(t);
    const gate = pause(t, passwords, 'verifyPassword', true);
    const response = ctx({ account: user.account, password: 'right-password' });
    const pending = login(response);
    await gate.reached;
    if (change === 'deleted') db.deleteUser(user.id);
    else if (change === 'method') flags.password = false;
    else {
      if (change === 'disabled') user.disabled = true;
      if (change === 'passwordHash') user.passwordHash = 'new-hash';
      if (change === 'account') user.account = 'renamed@example.test';
      if (change === 'tokensValidAfter') auth.invalidateSessions(user);
      db.saveUser(user);
    }
    gate.release();
    await pending;
    assert.equal(response.status, ['disabled', 'method'].includes(change) ? 403 : 401);
    assert.equal(response.payload.access_token, undefined);
  });
}

test('password login mints a token only when the snapshot stays current', async (t) => {
  db.createUser({ account: 'steady@example.test', nickname: 's', passwordHash: 'hash' });
  methods(t);
  const gate = pause(t, passwords, 'verifyPassword', true);
  const response = ctx({ account: 'steady@example.test', password: 'right-password' });
  const pending = login(response);
  await gate.reached;
  gate.release();
  await pending;
  assert.equal(response.status, 200, JSON.stringify(response.payload));
  assert.ok(response.payload.access_token);
});

for (const change of ['method', 'duplicate']) {
  test(`registration rechecks ${change} after hashing`, async (t) => {
    const flags = methods(t);
    const gate = pause(t, passwords, 'hashPassword', 'hash');
    const response = ctx({ account: 'new@example.test', nickname: 'new', password: 'new-password' });
    const pending = register(response);
    await gate.reached;
    if (change === 'method') flags.register = false;
    else db.createUser({ account: 'new@example.test', nickname: 'winner' });
    gate.release();
    await pending;
    assert.equal(response.status, change === 'method' ? 403 : 409);
    assert.equal(db.listUsers().length, change === 'method' ? 0 : 1);
  });
}

for (const change of ['method', 'disabled']) {
  test(`huawei login rechecks ${change} after the upstream exchange`, async (t) => {
    const user = db.createUser({ account: 'huawei:union-gate', nickname: 'gate', source: 'huawei', huaweiUnionId: 'union-gate' });
    const flags = methods(t);
    const gate = pause(t, huawei, 'exchangeAuthorizationCode', { unionId: 'union-gate', openId: 'open-gate', nickname: 'gate' });
    const response = ctx({ authorizationCode: 'code' });
    const pending = huaweiLogin(response);
    await gate.reached;
    if (change === 'method') flags.huawei = false;
    else { user.disabled = true; db.saveUser(user); }
    gate.release();
    await pending;
    assert.equal(response.status, 403);
    assert.equal(response.payload.error, change === 'method' ? 'login_method_disabled' : 'account_disabled');
    assert.equal(response.payload.access_token, undefined);
    assert.equal(db.listUsers().length, 1);
  });
}

test('huawei login still mints a token when the switch and user stay enabled', async (t) => {
  methods(t);
  const gate = pause(t, huawei, 'exchangeAuthorizationCode', { unionId: 'union-ok', openId: 'open-ok', nickname: 'ok' });
  const response = ctx({ authorizationCode: 'code' });
  const pending = huaweiLogin(response);
  await gate.reached;
  gate.release();
  await pending;
  assert.equal(response.status, 200, JSON.stringify(response.payload));
  const identity = await auth.authenticate({ headers: { authorization: 'Bearer ' + response.payload.access_token } });
  assert.equal(identity && identity.sub, response.payload.user.id);
});

for (const kind of ['create', 'update']) {
  for (const change of ['deleted', 'disabled', 'demoted', 'session']) {
    test(`admin ${kind} rechecks an actor ${change} during hashing`, async (t) => {
      const actor = db.createUser({ account: 'admin@example.test', nickname: 'a', role: 'admin' });
      const target = db.createUser({ account: 'target@example.test', nickname: 't' });
      const gate = pause(t, passwords, 'hashPassword', 'new-hash');
      const body = kind === 'create'
        ? { account: 'new@example.test', nickname: 'new', password: 'new-password' }
        : { password: 'new-password' };
      const response = ctx(body, actor, target.id);
      const pending = (kind === 'create' ? createUser : updateUser)(response);
      await gate.reached;
      if (change === 'deleted') db.deleteUser(actor.id);
      else {
        if (change === 'disabled') actor.disabled = true;
        if (change === 'demoted') actor.role = 'user';
        if (change === 'session') auth.invalidateSessions(actor);
        db.saveUser(actor);
      }
      gate.release();
      await pending;
      assert.equal(response.status, 403);
      assert.equal(db.findUserByAccount('new@example.test'), null);
      assert.equal(target.passwordHash, null);
    });
  }
}

for (const kind of ['create', 'update']) {
  for (const change of ['revoked', 'expired']) {
    test(`admin ${kind} rejects a bearer ${change} during hashing`, async (t) => {
      let clock = Date.now();
      t.mock.method(Date, 'now', () => clock);
      const actor = db.createUser({ account: 'admin@example.test', nickname: 'a', role: 'admin' });
      const target = db.createUser({ account: 'target@example.test', nickname: 't' });
      const response = ctx(kind === 'create'
        ? { account: 'new@example.test', nickname: 'new', password: 'new-password' }
        : { password: 'new-password' }, actor, target.id);
      const jwt = require('../src/jwt');
      const config = require('../src/config');
      const claims = jwt.verify(response.req.headers.authorization.slice(7), config.jwtSecret, config.jwtIssuer);
      assert.ok(claims, 'the bearer must be valid before the hash starts');
      const gate = pause(t, passwords, 'hashPassword', 'new-hash');
      const pending = (kind === 'create' ? createUser : updateUser)(response);
      await gate.reached;
      if (change === 'revoked') db.revokeToken(claims.jti, claims.exp);
      else {
        // JWT 校验按整秒读时钟；签发的 exp 带毫秒小数，推进到首个完整过期秒。
        clock = Math.ceil(claims.exp) * 1000;
        assert.equal(jwt.verify(response.req.headers.authorization.slice(7), config.jwtSecret, config.jwtIssuer), null);
      }
      assert.equal(actor.tokensValidAfter, null, 'logout/expiry does not change the user session version');
      gate.release();
      await pending;
      assert.equal(response.status, 403);
      assert.equal(response.payload.error, 'forbidden');
      assert.equal(db.findUserByAccount('new@example.test'), null);
      assert.equal(target.passwordHash, null);
      assert.equal(db.listEvents().length, 0, 'a rejected write must not be audited as successful');
    });
  }
}

test('admin create rechecks account uniqueness after hashing', async (t) => {
  const actor = db.createUser({ account: 'admin@example.test', nickname: 'a', role: 'admin' });
  const gate = pause(t, passwords, 'hashPassword', 'hash');
  const response = ctx({ account: 'new@example.test', nickname: 'new', password: 'new-password' }, actor);
  const pending = createUser(response);
  await gate.reached;
  db.createUser({ account: 'new@example.test', nickname: 'winner' });
  gate.release();
  await pending;
  assert.equal(response.status, 409);
  assert.equal(db.listUsers().filter((user) => user.account === 'new@example.test').length, 1);
});

test('admin update re-reads a target deleted during hashing', async (t) => {
  const actor = db.createUser({ account: 'admin@example.test', nickname: 'a', role: 'admin' });
  const target = db.createUser({ account: 'target@example.test', nickname: 't' });
  const gate = pause(t, passwords, 'hashPassword', 'hash');
  const response = ctx({ password: 'new-password' }, actor, target.id);
  const pending = updateUser(response);
  await gate.reached;
  db.deleteUser(target.id);
  gate.release();
  await pending;
  assert.equal(response.status, 404);
  assert.equal(db.findUserById(target.id), null);
});

test('two admins demoting each other during hashing cannot both land', async (t) => {
  const a = db.createUser({ account: 'admin-a@example.test', nickname: 'a', role: 'admin' });
  const b = db.createUser({ account: 'admin-b@example.test', nickname: 'b', role: 'admin' });
  const gate = pause(t, passwords, 'hashPassword', 'hash');
  const first = ctx({ role: 'user', password: 'new-password' }, a, b.id);
  const second = ctx({ role: 'user', password: 'new-password' }, b, a.id);
  const p1 = updateUser(first);
  const p2 = updateUser(second);
  await gate.reached;
  gate.release();
  await Promise.all([p1, p2]);
  assert.deepEqual([first.status, second.status].sort(), [200, 403]);
  assert.equal(db.listUsers().filter(auth.isAdmin).length, 1);
});

test('bootstrap rechecks whether another administrator appeared during hashing', async (t) => {
  const gate = pause(t, passwords, 'hashPassword', 'hash');
  const pending = bootstrap.ensureAdmin();
  await gate.reached;
  db.createUser({ account: 'other@example.test', nickname: 'other', role: 'admin' });
  gate.release();
  assert.equal(await pending, null);
  assert.equal(db.findUserByAccount(bootstrap.ADMIN_ACCOUNT), null);
});

test('concurrent bootstrap creates at most one administrator after the hash await', async (t) => {
  const gate = pause(t, passwords, 'hashPassword', 'hash');
  const first = bootstrap.ensureAdmin();
  const second = bootstrap.ensureAdmin();
  await gate.reached;
  gate.release();
  const results = await Promise.all([first, second]);
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(db.listUsers().filter(auth.isAdmin).length, 1);
  assert.equal(db.findUserByAccount(bootstrap.ADMIN_ACCOUNT).passwordHash, 'hash');
});
