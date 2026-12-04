'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const http = require('node:http');
const path = require('node:path');
const { startServer, makeTempDir, recycleTempDir } = require('./helpers/server');

async function waitForRecordedSessions(dbFile, tokens) {
  // 两平台都要先确定本次令牌已落盘，再停服务做离线修改：
  // Windows 上 stop 直接终止、不 flush；Linux 上 SIGTERM 会 saveNow 用内存快照覆盖 fixture。
  const digests = tokens.map((token) => crypto.createHash('sha256').update(String(token)).digest('hex'));
  return waitForPersisted(dbFile, (data) => {
    const recorded = (data.gatewaySessions || []).map((entry) => entry.digest);
    return digests.every((digest) => recorded.includes(digest));
  });
}

const ADMIN_TOKEN = 'admin-access';

function listen(handler) {
  const server = http.createServer(handler);
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    resolve({ server, base: `http://127.0.0.1:${server.address().port}` });
  }));
}

async function jsonRequest(base, method, route, body, token) {
  const response = await fetch(base + route, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

async function waitFor(predicate, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('timed out waiting for test hook');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/**
 * 模拟网关：password grant 发递增令牌；refresh 换一对新令牌；introspect 按当前令牌表回显 sub/username/iat。
 * 故意不感知本地吊销，用来证明本地登记能挡住服务外换票。
 * `beforeRefresh` 在回发 refresh 结果前执行，用来在「上游等待期间」触发本地变更。
 */
function gatewayMock(state) {
  return listen(async (req, res) => {
    let raw = '';
    await new Promise((resolve) => {
      req.on('data', (chunk) => { raw += chunk; });
      req.on('end', resolve);
      req.on('error', resolve);
    });
    const form = new URLSearchParams(raw);
    if (req.url === '/token') {
      const grant = form.get('grant_type');
      if (grant === 'refresh_token' && state.beforeRefresh) await state.beforeRefresh(form.get('refresh_token'), 'refresh');
      if (grant === 'password' && state.beforePassword) await state.beforePassword(form.get('username'), state.tokenCalls + 1);
      state.tokenCalls += 1;
      const issued = `access-${state.tokenCalls}`;
      const refresh = `refresh-${state.tokenCalls}`;
      state.issued.set(issued, { refresh });
      state.issued.set(refresh, { refreshOf: issued });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        access_token: issued, refresh_token: refresh, token_type: 'Bearer',
        expires_in: state.expiresIn === undefined ? 3600 : state.expiresIn,
      }));
    }
    if (req.url === '/introspect') {
      const token = form.get('token');
      if (state.introspectOverride) {
        const override = state.introspectOverride(form.get('token'));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(override === undefined ? { active: false } : override));
      }
      const admin = token === ADMIN_TOKEN;
      // 只认真正发过的令牌（含 admin 测试令牌），不再用正则默认放行，避免绕掉登记/过期路径。
      const known = admin || state.issued.has(token);
      const body = { active: known, sub: admin ? 'gateway-admin-7' : state.sub, username: admin ? state.adminAccount : state.username };
      // 部分用例模拟上游不回显 iat。
      if (!state.omitIat) body.iat = state.iat === undefined ? Math.floor(Date.now() / 1000) : state.iat;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(body));
    }
    if (req.url === '/revoke') {
      state.revocations += 1;
      res.writeHead(200);
      return res.end('{}');
    }
    res.writeHead(404);
    return res.end('{}');
  });
}

/**
 * 登记本用例的清理顺序（单一 owner）。
 *
 * 关键顺序：先停服务并 await exit，再关 mock，最后回收数据目录。
 * 若先回收目录，子服务仍持有其中文件，Windows 上 rename 可能失败；而 t.after 是 fail-fast，
 * 一旦回收 hook 抛错，后面注册的 stop hook 会被跳过，子进程就泄漏并让整个测试进程无法退出。
 * 因此这里把三步收敛到一个 owner 里，任一步失败仍会执行剩余步骤，
 * 最后把收集到的错误一并抛出（单个错误直接抛，多个用 AggregateError），不让清理失败被吞成假绿。
 */
function trackGateway(t, ...directories) {
  const started = [];
  // 调用时 mock 可能尚未创建（多阶段用例）；支持事后追加。
  const pending = [];
  t.after(async () => {
    const errors = [];
    // 1) 先停服务并 await 退出，释放端口与数据目录句柄。
    for (const server of started) {
      try { await server.stop(); } catch (error) { errors.push(error); }
    }
    // 2) 再关 mock server：用 callback 形式 await，并清掉残留连接。
    for (const mock of pending) {
      const server = mock && mock.server;
      if (!server) continue;
      try {
        await new Promise((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        });
      } catch (error) {
        errors.push(error);
      }
      try { if (typeof server.closeAllConnections === 'function') server.closeAllConnections(); } catch (error) { errors.push(error); }
    }
    // 3) 最后回收数据目录（放在末尾，因为前面的步骤可能还占用它）。
    for (const dir of directories) {
      try { recycleTempDir(dir); } catch (error) { errors.push(error); }
    }
    if (errors.length === 1) throw errors[0];
    if (errors.length > 1) throw new AggregateError(errors, 'gateway fixture cleanup failed');
  });
  started.addMock = (mock) => { if (mock) pending.push(mock); };
  return started;
}

/**
 * 启动 gateway 测试服务，并登记到 trackGateway 返回的托管列表。
 * 重启场景会多次调用本 helper，每次服务都必须登记，不能只依赖闭包里的最新实例。
 */
async function startGateway(started, { directory, mock, extraEnv = {} }) {
  const server = await startServer({
    DATA_DIR: directory, OAUTH2_TOKEN_URL: mock.base + '/token',
    OAUTH2_INTROSPECTION_URL: mock.base + '/introspect', OAUTH2_REVOCATION_URL: mock.base + '/revoke',
    ...extraEnv,
  });
  started.push(server);
  return server;
}

function readDb(dbFile) {
  return JSON.parse(fs.readFileSync(dbFile, 'utf8'));
}

function writeDb(dbFile, state) {
  fs.writeFileSync(dbFile, JSON.stringify(state));
}

/** 轮询直到 db.json 满足条件（有界，5s）；用于等防抖落盘，不靠固定 sleep 或平台 kill 语义。 */
async function waitForPersisted(dbFile, predicate, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (true) {
    let data = null;
    try { data = readDb(dbFile); } catch (_) { /* 文件正在写入，重试 */ }
    if (data && predicate(data)) return data;
    if (Date.now() > deadline) throw new Error('timed out waiting for database state to persist');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

function seedUser(overrides = {}) {
  return {
    users: [
      { id: 'admin-local', account: 'admin@example.com', nickname: '管理员', role: 'admin', disabled: false, source: 'local' },
      { id: 'user-local', account: 'user@example.com', nickname: '网关用户', role: 'user', disabled: false, source: 'gateway', ...overrides },
    ],
  };
}

test('gateway rotation, password reset and disable-reenable invalidate old sessions', async (t) => {
  const directory = makeTempDir('gateway-sessions-');
  const started = trackGateway(t, directory);
  const dbFile = path.join(directory, 'db.json');
  writeDb(dbFile, seedUser());
  const state = {
    tokenCalls: 0, issued: new Map(), revocations: 0,
    sub: 'gateway-user-42', username: 'user@example.com', adminAccount: 'admin@example.com',
  };
  const mock = await gatewayMock(state);
  started.addMock(mock);
  const server = await startGateway(started, { directory, mock });

  // 首次登录登记 access/refresh，两条路径都放行。
  const login = await jsonRequest(server.base, 'POST', '/api/auth/login', { account: 'user@example.com', password: '123456' });
  assert.equal(login.status, 200);
  const firstRefresh = login.body.refresh_token;
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, login.body.access_token)).status, 200);
  assert.equal((await jsonRequest(server.base, 'POST', '/api/introspect', { token: login.body.access_token })).body.active, true);

  // 正常刷新：轮转新令牌，旧 refresh 不能复用。
  const rotated = await jsonRequest(server.base, 'POST', '/api/auth/refresh', { refresh_token: firstRefresh });
  assert.equal(rotated.status, 200);
  assert.notEqual(rotated.body.refresh_token, firstRefresh);
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, rotated.body.access_token)).status, 200);
  assert.equal((await jsonRequest(server.base, 'POST', '/api/auth/refresh', { refresh_token: firstRefresh })).status, 401);

  // 管理员重置密码 → 旧 access 立即拒绝、旧 refresh 401。
  const reset = await jsonRequest(server.base, 'PUT', '/api/admin/users/user-local', { password: '654321' }, ADMIN_TOKEN);
  assert.equal(reset.status, 200);
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, rotated.body.access_token)).status, 401);
  assert.equal((await jsonRequest(server.base, 'POST', '/api/introspect', { token: rotated.body.access_token })).body.active, false);
  assert.equal((await jsonRequest(server.base, 'POST', '/api/auth/refresh', { refresh_token: rotated.body.refresh_token })).status, 401);

  // 新密码登录：登记当前版本，正常刷新。
  const relogin = await jsonRequest(server.base, 'POST', '/api/auth/login', { account: 'user@example.com', password: '654321' });
  assert.equal(relogin.status, 200, 'relogin ' + JSON.stringify(relogin.body));
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, relogin.body.access_token)).status, 200);
  const reloginRefresh = await jsonRequest(server.base, 'POST', '/api/auth/refresh', { refresh_token: relogin.body.refresh_token });
  assert.equal(reloginRefresh.status, 200);

  // 停用：旧 access/refresh 一律拒绝，刷新返回 403 account_disabled。
  const disable = await jsonRequest(server.base, 'PUT', '/api/admin/users/user-local', { disabled: true }, ADMIN_TOKEN);
  assert.equal(disable.status, 200);
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, reloginRefresh.body.access_token)).status, 401);
  const whileDisabled = await jsonRequest(server.base, 'POST', '/api/auth/refresh', { refresh_token: reloginRefresh.body.refresh_token });
  assert.equal(whileDisabled.status, 403);
  assert.equal(whileDisabled.body.error, 'account_disabled');

  // 停用再启用：真正的停用已推进会话版本，旧 refresh 仍必须 401。
  const reenable = await jsonRequest(server.base, 'PUT', '/api/admin/users/user-local', { disabled: false }, ADMIN_TOKEN);
  assert.equal(reenable.status, 200);
  assert.equal((await jsonRequest(server.base, 'POST', '/api/auth/refresh', { refresh_token: reloginRefresh.body.refresh_token })).status, 401);
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, reloginRefresh.body.access_token)).status, 401);

  // 重新登录后恢复可用。
  const afterReenable = await jsonRequest(server.base, 'POST', '/api/auth/login', { account: 'user@example.com', password: '654321' });
  assert.equal(afterReenable.status, 200);
  assert.equal((await jsonRequest(server.base, 'POST', '/api/auth/refresh', { refresh_token: afterReenable.body.refresh_token })).status, 200);

  // 登出吊销登记；access 与 refresh 都不能再用（不得用残留 refresh 冒充 access）。
  assert.equal((await jsonRequest(server.base, 'POST', '/api/auth/logout', {
    refresh_token: afterReenable.body.refresh_token, access_token: afterReenable.body.access_token,
  })).status, 200);
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, afterReenable.body.access_token)).status, 401);
  assert.equal((await jsonRequest(server.base, 'POST', '/api/auth/refresh', { refresh_token: afterReenable.body.refresh_token })).status, 401);
  // 网关令牌登出会转发上游吊销（既有行为）；本地登记也已失效。
  assert.equal(state.revocations, 2);

  // 只存 SHA-256 哈希，无明文令牌。
  const stored = await waitForPersisted(dbFile, (data) => (data.gatewaySessions || []).length > 0);
  const sessions = stored.gatewaySessions;
  assert.ok(sessions.length > 0, 'gatewaySessions should record issued sessions');
  assert.doesNotMatch(JSON.stringify(stored), /"(access|refresh)-\d+"/, 'plaintext gateway tokens must not be persisted');
  assert.ok(sessions.some((entry) => entry.status === 'revoked'), 'logout/reset entries are revoked');
  for (const entry of sessions) {
    const { digest, tokenType, status, userId, version } = entry;
    assert.match(digest, /^[a-f0-9]{64}$/);
    assert.ok(['access', 'refresh'].includes(tokenType));
    assert.ok(['active', 'revoked'].includes(status));
    assert.equal(userId, 'user-local');
    assert.ok(version === null || typeof version === 'string');
  }
  // 审计事件同样不含明文令牌。
  assert.doesNotMatch(JSON.stringify(stored.events || []), /"(access|refresh)-\d+"/);
});

test('gateway refresh revalidates the user after awaiting upstream during reset or delete', async (t) => {
  const directory = makeTempDir('gateway-concurrent-');
  const started = trackGateway(t, directory);
  const dbFile = path.join(directory, 'db.json');
  writeDb(dbFile, seedUser());
  let pending = null;
  const state = {
    tokenCalls: 0, issued: new Map(), revocations: 0,
    sub: 'gateway-user-42', username: 'user@example.com', adminAccount: 'admin@example.com',
    // 刷新时先挂起，等测试发来的管理员请求完成后再放行上游响应。
    beforeRefresh: (token) => {
      if (!pending) return undefined;
      const hook = pending;
      pending = null;
      return hook(token);
    },
  };
  const mock = await gatewayMock(state);
  started.addMock(mock);
  const server = await startGateway(started, { directory, mock });

  const login = await jsonRequest(server.base, 'POST', '/api/auth/login', { account: 'user@example.com', password: '123456' });
  assert.equal(login.status, 200);

  // 情形一：上游等待期间管理员重置密码。
  let release;
  pending = async () => {
    const reset = await jsonRequest(server.base, 'PUT', '/api/admin/users/user-local', { password: '654321' }, ADMIN_TOKEN);
    assert.equal(reset.status, 200);
    await new Promise((resolve) => { release = resolve; });
  };
  const waiting = jsonRequest(server.base, 'POST', '/api/auth/refresh', { refresh_token: login.body.refresh_token });
  await waitFor(() => release);
  release();
  const resetResult = await waiting;
  assert.equal(resetResult.status, 401);
  assert.equal(resetResult.body.access_token, undefined, 'must not hand back tokens issued during the reset');
  // 上游已经发出的新令牌也不能用（未登记且版本不匹配）。
  const issuedDuringReset = 'access-2';
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, issuedDuringReset)).status, 401);

  // 情形二：上游等待期间用户被删除。
  const relogin = await jsonRequest(server.base, 'POST', '/api/auth/login', { account: 'user@example.com', password: '654321' });
  assert.equal(relogin.status, 200);
  release = null;
  pending = async () => {
    const removed = await jsonRequest(server.base, 'DELETE', '/api/admin/users/user-local', undefined, ADMIN_TOKEN);
    assert.equal(removed.status, 200);
    await new Promise((resolve) => { release = resolve; });
  };
  const waitingDelete = jsonRequest(server.base, 'POST', '/api/auth/refresh', { refresh_token: relogin.body.refresh_token });
  await waitFor(() => release);
  release();
  const deleteResult = await waitingDelete;
  assert.notEqual(deleteResult.status, 200);
  assert.equal(deleteResult.body.access_token, undefined);

  // 被删除用户已从库中消失（有界轮询，不用固定 sleep）。
  await waitForPersisted(dbFile, (data) => !data.users.some((user) => user.id === 'user-local'));
  assert.equal(readDb(dbFile).users.some((user) => user.id === 'user-local'), false);
});

test('gateway sessions stay compatible for users without a reset version', async (t) => {
  const directory = makeTempDir('gateway-legacy-');
  const freshDir = makeTempDir('gateway-legacy-logout-');
  // 本用例会启动 3 个服务、起 3 个 mock、用 2 个数据目录；统一登记到同一个 owner。
  const started = trackGateway(t, directory, freshDir);
  writeDb(path.join(directory, 'db.json'), seedUser({ tokensValidAfter: null }));

  // 场景 A：服务不可达期间由上游签发的旧令牌（低 iat），服务恢复后仍可用。
  const offlineState = {
    tokenCalls: 0, issued: new Map(), revocations: 0,
    sub: 'gateway-user-42', username: 'user@example.com', adminAccount: 'admin@example.com',
    iat: Math.floor(Date.now() / 1000) - 86400,
    // 模拟上游仍认的两条迁移前老令牌（本地从未登记）。
    introspectOverride: (token) => (/^(access|refresh)-1$/.test(token) ? {
      active: true, sub: 'gateway-user-42', username: 'user@example.com', iat: Math.floor(Date.now() / 1000) - 86400,
    } : undefined),
  };
  const offlineMock = await gatewayMock(offlineState);
  started.addMock(offlineMock);
  const server = await startGateway(started, { directory, mock: offlineMock });
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, 'access-1')).status, 200);
  assert.equal((await jsonRequest(server.base, 'POST', '/api/introspect', { token: 'access-1' })).body.active, true);
  // 旧 refresh 照样能刷新（未登记且用户无重置版本 → 兼容放行），并在刷新时登记。
  const legacyRefresh = await jsonRequest(server.base, 'POST', '/api/auth/refresh', { refresh_token: 'unregistered-legacy-refresh' });
  assert.equal(legacyRefresh.status, 200, 'legacy ' + JSON.stringify(legacyRefresh.body));
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, legacyRefresh.body.access_token)).status, 200);
  await waitForPersisted(path.join(directory, 'db.json'), (data) => (data.gatewaySessions || []).length > 0);
  const sessions = readDb(path.join(directory, 'db.json')).gatewaySessions;
  assert.ok(sessions.every((entry) => entry.version === null));

  // 场景 B：上游自省不可用时的 JWT 回显（只带 sub，没有 iat）也不能误判为过期。
  const downMock = await gatewayMock(offlineState);
  started.addMock(downMock);
  const downServer = await startGateway(started, { directory, mock: downMock, extraEnv: { OAUTH2_INTROSPECTION_URL: '' } });
  assert.equal((await jsonRequest(downServer.base, 'GET', '/api/me', undefined, 'access-1')).status, 401);

  // 场景 C：无 cutoff 时，已登记并登出的 access 不得因为兼容分支而继续通过。
  // 未登记的旧 access 由 override 放行；真实签发的令牌必须经登记校验。
  const freshState = {
    tokenCalls: 0, issued: new Map(), revocations: 0,
    sub: 'gateway-user-42', username: 'user@example.com', adminAccount: 'admin@example.com',
    introspectOverride: (token) => (token === 'access-999' || /^(access|refresh)-\d+$/.test(token) ? {
      active: true, sub: 'gateway-user-42', username: 'user@example.com',
    } : undefined),
  };
  const freshMock = await gatewayMock(freshState);
  started.addMock(freshMock);
  writeDb(path.join(freshDir, 'db.json'), seedUser({ tokensValidAfter: null }));
  const freshServer = await startGateway(started, { directory: freshDir, mock: freshMock });
  const legacyLogin = await jsonRequest(freshServer.base, 'POST', '/api/auth/login', { account: 'user@example.com', password: '123456' });
  assert.equal(legacyLogin.status, 200);
  assert.equal((await jsonRequest(freshServer.base, 'GET', '/api/me', undefined, legacyLogin.body.access_token)).status, 200);
  assert.equal((await jsonRequest(freshServer.base, 'POST', '/api/auth/logout', {
    access_token: legacyLogin.body.access_token, refresh_token: legacyLogin.body.refresh_token,
  })).status, 200);
  assert.equal((await jsonRequest(freshServer.base, 'GET', '/api/me', undefined, legacyLogin.body.access_token)).status, 401);
  assert.equal((await jsonRequest(freshServer.base, 'POST', '/api/introspect', { token: legacyLogin.body.access_token })).body.active, false);
  assert.equal((await jsonRequest(freshServer.base, 'POST', '/api/auth/refresh', { refresh_token: legacyLogin.body.refresh_token })).status, 401);
  // 未登记的老令牌（迁移前签发，上游仍认）仍可用。
  assert.equal((await jsonRequest(freshServer.base, 'GET', '/api/me', undefined, 'access-999')).status, 200);
});

test('gateway login revalidates the snapshot after awaiting upstream during delete or reset', async (t) => {
  const directory = makeTempDir('gateway-login-race-');
  const started = trackGateway(t, directory);
  const dbFile = path.join(directory, 'db.json');
  writeDb(dbFile, seedUser({ tokensValidAfter: null }));
  let pending = null;
  const state = {
    tokenCalls: 0, issued: new Map(), revocations: 0,
    sub: 'gateway-user-42', username: 'user@example.com', adminAccount: 'admin@example.com',
    // 上游换票期间挂起，让测试在真实 await 窗口内做管理员操作。
    beforePassword: async () => {
      if (!pending) return;
      const hook = pending;
      pending = null;
      await hook();
    },
  };
  const mock = await gatewayMock(state);
  started.addMock(mock);
  const server = await startGateway(started, { directory, mock });

  // 情形一：登录等待期间用户被删除——不得用本次上游令牌重建用户。
  pending = async () => {
    const removed = await jsonRequest(server.base, 'DELETE', '/api/admin/users/user-local', undefined, ADMIN_TOKEN);
    assert.equal(removed.status, 200);
  };
  const deleted = await jsonRequest(server.base, 'POST', '/api/auth/login', { account: 'user@example.com', password: '123456' });
  assert.notEqual(deleted.status, 200);
  assert.equal(deleted.body.access_token, undefined);
  // 有界轮询等删除结果落盘（两平台都要等，不靠固定 sleep）。
  await waitForPersisted(dbFile, (data) => !(data.users || []).some((user) => user.id === 'user-local'));
  const stored = readDb(dbFile);
  assert.equal(stored.users.some((user) => user.id === 'user-local'), false, 'deleted user must not be recreated');
  assert.equal((stored.gatewaySessions || []).length, 0, 'no sessions registered for a deleted user');

  // 重建用户后情形二：登录等待期间管理员重置密码——不得登记新版本后发令牌。
  // 离线改 DB 必须先停服务：SIGTERM 触发 saveNow，会把内存快照覆盖掉刚写入的文件（父 design §4 离线协议）。
  await server.stop();
  const restored = readDb(dbFile);
  restored.users.push({ id: 'user-local', account: 'user@example.com', nickname: '网关用户', role: 'user', disabled: false, source: 'gateway', tokensValidAfter: null });
  writeDb(dbFile, restored);
  // 重启服务让新用户进内存（服务无热加载）。
  const restarted = await startGateway(started, { directory, mock });
  pending = async () => {
    const reset = await jsonRequest(restarted.base, 'PUT', '/api/admin/users/user-local', { password: '654321' }, ADMIN_TOKEN);
    assert.equal(reset.status, 200);
  };
  const resetDuringLogin = await jsonRequest(restarted.base, 'POST', '/api/auth/login', { account: 'user@example.com', password: '123456' });
  assert.equal(resetDuringLogin.status, 401);
  assert.equal(resetDuringLogin.body.access_token, undefined);
  const afterReset = await waitForPersisted(dbFile, (data) => (data.gatewaySessions || []).length === 0);
  assert.equal(afterReset.gatewaySessions.length, 0, 'no session may be registered under the reset version');
  // 重置前上游已经发出的令牌也不可用。
  assert.equal((await jsonRequest(restarted.base, 'GET', '/api/me', undefined, 'access-4')).status, 401);
});

test('gateway refresh never returns tokens for a deleted or unregistered local user', async (t) => {
  const directory = makeTempDir('gateway-refresh-deleted-');
  const started = trackGateway(t, directory);
  const dbFile = path.join(directory, 'db.json');
  writeDb(dbFile, seedUser());
  const state = {
    tokenCalls: 0, issued: new Map(), revocations: 0,
    sub: 'gateway-user-42', username: 'user@example.com', adminAccount: 'admin@example.com',
  };
  const mock = await gatewayMock(state);
  started.addMock(mock);
  const server = await startGateway(started, { directory, mock });

  const login = await jsonRequest(server.base, 'POST', '/api/auth/login', { account: 'user@example.com', password: '123456' });
  assert.equal(login.status, 200);
  // 删除用户：登记会话同时清理，旧 refresh 在申请上游前就被拒绝。
  const removed = await jsonRequest(server.base, 'DELETE', '/api/admin/users/user-local', undefined, ADMIN_TOKEN);
  assert.equal(removed.status, 200);
  const removedEntry = await waitForPersisted(dbFile, (data) =>
    !(data.gatewaySessions || []).some((entry) => entry.status === 'active'));
  assert.equal((removedEntry.gatewaySessions || []).some((entry) => entry.status === 'active'), false);
  const refreshAfterDelete = await jsonRequest(server.base, 'POST', '/api/auth/refresh', { refresh_token: login.body.refresh_token });
  assert.equal(refreshAfterDelete.status, 401);
  assert.equal(refreshAfterDelete.body.access_token, undefined);
  // 已删除用户不得因旧网关令牌再次复活（自省未命中 → 401；若命中也不得放行）。
  assert.notEqual((await jsonRequest(server.base, 'GET', '/api/me', undefined, login.body.access_token)).status, 200);
});

test('gateway introspection and authenticate agree on reset versions', async (t) => {
  const directory = makeTempDir('gateway-introspect-');
  const started = trackGateway(t, directory);
  writeDb(path.join(directory, 'db.json'), seedUser({ tokensValidAfter: new Date(Date.now() - 60000).toISOString() }));
  const state = {
    tokenCalls: 0, issued: new Map(), revocations: 0,
    sub: 'gateway-user-42', username: 'user@example.com', adminAccount: 'admin@example.com',
    // 上游认这个从未本地登记的 access。
    introspectOverride: (token) => (token === 'unregistered-access' ? {
      active: true, sub: 'gateway-user-42', username: 'user@example.com', iat: Math.floor(Date.now() / 1000),
    } : undefined),
    iat: Math.floor(Date.now() / 1000),
  };
  const mock = await gatewayMock(state);
  started.addMock(mock);
  const server = await startGateway(started, { directory, mock });

  // 上游认「已发过的」令牌与「未登记的旧令牌」，身份证一致；本地只认登记 + 版本。
  const acceptIssued = (token) => (['unregistered-access', 'access-1', 'refresh-1'].includes(token) ? {
    active: true, sub: 'gateway-user-42', username: 'user@example.com', iat: Math.floor(Date.now() / 1000),
  } : undefined);
  state.introspectOverride = acceptIssued;

  // 未登记的 access（上游认、本地有重置版本不认）→ /api/me 401 且 /api/introspect active:false。
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, 'unregistered-access')).status, 401);
  const introspect = await jsonRequest(server.base, 'POST', '/api/introspect', { token: 'unregistered-access' });
  assert.equal(introspect.status, 200);
  assert.equal(introspect.body.active, false);

  // 登录登记后两条路径都放行。
  const login = await jsonRequest(server.base, 'POST', '/api/auth/login', { account: 'user@example.com', password: '123456' });
  assert.equal(login.status, 200, 'login ' + JSON.stringify(login.body));
  const meAfterLogin = await jsonRequest(server.base, 'GET', '/api/me', undefined, login.body.access_token);
  assert.equal(meAfterLogin.status, 200, '/api/me after login ' + JSON.stringify({ token: login.body.access_token, body: meAfterLogin.body }));
  assert.equal((await jsonRequest(server.base, 'POST', '/api/introspect', { token: login.body.access_token })).body.active, true);

  // refresh 令牌本身不能被当作 access 使用（access 只认 access 登记）。
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, login.body.refresh_token)).status, 401);
  assert.equal((await jsonRequest(server.base, 'POST', '/api/introspect', { token: login.body.refresh_token })).body.active, false);
});

test('gateway sessions honour numeric expiry and do not rely on upstream iat', async (t) => {
  const directory = makeTempDir('gateway-expiry-');
  const started = trackGateway(t, directory);
  const dbFile = path.join(directory, 'db.json');
  writeDb(path.join(directory, 'db.json'), seedUser({ tokensValidAfter: new Date(Date.now() - 60000).toISOString() }));
  const state = {
    tokenCalls: 0, issued: new Map(), revocations: 0,
    sub: 'gateway-user-42', username: 'user@example.com', adminAccount: 'admin@example.com',
    // 上游不回显 iat：登记版本是权威，已登记的当前令牌必须放行。
    omitIat: true,
    // 上游只认真正发过的令牌；本地登记过期后 access 必须回 401，不能被自省结果绕过。
    introspectOverride: (token) => (state.issued.has(token) ? {
      active: true, sub: 'gateway-user-42', username: 'user@example.com',
    } : undefined),
  };
  const mock = await gatewayMock(state);
  started.addMock(mock);
  const server = await startGateway(started, { directory, mock });

  const login = await jsonRequest(server.base, 'POST', '/api/auth/login', { account: 'user@example.com', password: '123456' });
  assert.equal(login.status, 200);
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, login.body.access_token)).status, 200);
  assert.equal((await jsonRequest(server.base, 'POST', '/api/introspect', { token: login.body.access_token })).body.active, true);

  // 登记里写的是数值毫秒时间戳；先把本次记录等落盘，再停服务改盘（不依赖平台 kill 语义）。
  await waitForRecordedSessions(dbFile, [login.body.access_token, login.body.refresh_token]);
  await server.stop();
  const stored = readDb(dbFile);
  const accessEntry = stored.gatewaySessions.find((entry) => entry.tokenType === 'access' && entry.status === 'active');
  assert.equal(typeof accessEntry.expiresAt, 'number');
  accessEntry.expiresAt = Date.now() - 10000;
  const refreshEntry = stored.gatewaySessions.find((entry) => entry.tokenType === 'refresh' && entry.status === 'active');
  refreshEntry.expiresAt = Date.now() - 10000;
  writeDb(dbFile, stored);

  // 重启后从磁盘读取过期登记：access/refresh 都必须拒绝。
  const restarted = await startGateway(started, { directory, mock });
  assert.equal((await jsonRequest(restarted.base, 'GET', '/api/me', undefined, login.body.access_token)).status, 401);
  assert.equal((await jsonRequest(restarted.base, 'POST', '/api/introspect', { token: login.body.access_token })).body.active, false);
  assert.equal((await jsonRequest(restarted.base, 'POST', '/api/auth/refresh', { refresh_token: login.body.refresh_token })).status, 401);
});

test('legacy unregistered refresh maps to a user and keeps working, and never crosses users', async (t) => {
  const directory = makeTempDir('gateway-legacy-refresh-');
  const started = trackGateway(t, directory);
  const dbFile = path.join(directory, 'db.json');
  // 另一个真实存在、已登记的本地用户，用于验证跨用户令牌不得错登。
  const seeded = seedUser();
  seeded.users.push({
    id: 'user-other', account: 'other@example.com', nickname: '另一用户', role: 'user', disabled: false, source: 'gateway',
  });
  writeDb(dbFile, seeded);
  const state = {
    tokenCalls: 0, issued: new Map(), revocations: 0,
    sub: 'gateway-user-42', username: 'user@example.com', adminAccount: 'admin@example.com',
    // 迁移前的旧 refresh 未登记：上游仍认，按自省映射到本地用户。
    introspectOverride: (token) => {
      if (/^(legacy-access|access|refresh)-\d+$/.test(token)) return { active: true, sub: 'gateway-user-42', username: 'user@example.com' };
      if (token === 'legacy-other-user-access') return { active: true, sub: 'gateway-user-99', username: 'other@example.com' };
      return undefined;
    },
  };
  const mock = await gatewayMock(state);
  started.addMock(mock);
  const server = await startGateway(started, { directory, mock });

  // 旧 refresh（未登记）能刷新，并在刷新后登记到正确的本地用户。
  const legacy = await jsonRequest(server.base, 'POST', '/api/auth/refresh', { refresh_token: 'legacy-refresh-old' });
  assert.equal(legacy.status, 200, 'legacy ' + JSON.stringify(legacy.body));
  assert.ok(legacy.body.access_token);
  const stored = await waitForPersisted(dbFile, (data) =>
    (data.gatewaySessions || []).some((entry) => entry.status === 'active'));
  const entries = stored.gatewaySessions.filter((entry) => entry.status === 'active');
  assert.ok(entries.length > 0);
  assert.ok(entries.every((entry) => entry.userId === 'user-local'), 'sessions are bound to the mapped local user');

  // 自省把刷新后的新 access 报成另一个真实用户：必须拒绝，不得把它登记给原用户。
  // 同样先停服务再改盘：shutdown 的 saveNow 会用内存快照覆盖 fixture。
  await server.stop();
  const cleared = readDb(dbFile);
  writeDb(dbFile, { ...cleared, gatewaySessions: [] });
  const otherServer = await startGateway(started, { directory, mock });
  const login = await jsonRequest(otherServer.base, 'POST', '/api/auth/login', { account: 'user@example.com', password: '123456' });
  assert.equal(login.status, 200);
  // 下一次上游换票会发 access-N：把它自省成另一用户。
  const crossToken = 'access-' + (state.tokenCalls + 1);
  state.introspectOverride = (token) => {
    if (token === crossToken) return { active: true, sub: 'gateway-user-99', username: 'other@example.com' };
    if (/^(access|refresh)-\d+$/.test(token)) return { active: true, sub: 'gateway-user-42', username: 'user@example.com' };
    return undefined;
  };
  const crossed = await jsonRequest(otherServer.base, 'POST', '/api/auth/refresh', { refresh_token: login.body.refresh_token });
  assert.equal(crossed.status, 401, 'crossed ' + JSON.stringify(crossed.body));
  assert.equal(crossed.body.access_token, undefined);
  assert.equal(crossed.body.refresh_token, undefined);
  assert.equal(crossed.body.error, 'invalid_grant');
  // 换票过程中发出的新 access 不得被错登为另一用户：拒绝的刷新不得留下任何 new-version 登记。
  const afterCross = await waitForPersisted(dbFile, (data) =>
    (data.gatewaySessions || []).every((entry) => entry.userId !== 'user-other' || entry.status !== 'active'));
  assert.equal(afterCross.gatewaySessions.some((entry) => entry.userId === 'user-other' && entry.status === 'active'), false);
  assert.equal(afterCross.gatewaySessions.some((entry) => entry.status === 'active' &&
    !['user-local', 'user-other'].includes(entry.userId)), false);
});

test('gateway refresh refuses when upstream introspection is unavailable', async (t) => {
  const directory = makeTempDir('gateway-no-introspect-');
  const started = trackGateway(t, directory);
  writeDb(path.join(directory, 'db.json'), seedUser());
  const state = {
    tokenCalls: 0, issued: new Map(), revocations: 0,
    sub: 'gateway-user-42', username: 'user@example.com', adminAccount: 'admin@example.com',
    introspectOverride: () => undefined,
  };
  const mock = await gatewayMock(state);
  started.addMock(mock);
  const server = await startGateway(started, { directory, mock });

  const login = await jsonRequest(server.base, 'POST', '/api/auth/login', { account: 'user@example.com', password: '123456' });
  assert.equal(login.status, 200);
  // 停服前确认本次登录的 refresh 已登记落盘，避免 shutdown 快照覆盖。
  await waitForRecordedSessions(path.join(directory, 'db.json'), [login.body.refresh_token]);
  await server.stop();
  const restarted = await startGateway(started, { directory, mock });
  const refreshed = await jsonRequest(restarted.base, 'POST', '/api/auth/refresh', { refresh_token: login.body.refresh_token });
  assert.equal(refreshed.status, 401);
  assert.equal(refreshed.body.access_token, undefined);
});
test('deleting a mapped gateway user revokes every protected read and write', async (t) => {
  const directory = makeTempDir('gateway-deleted-access-');
  const started = trackGateway(t, directory);
  const dbFile = path.join(directory, 'db.json');
  writeDb(dbFile, seedUser());
  const state = {
    tokenCalls: 0, issued: new Map(), revocations: 0,
    sub: 'gateway-user-42', username: 'user@example.com', adminAccount: 'admin@example.com',
  };
  const mock = await gatewayMock(state);
  started.addMock(mock);
  const server = await startGateway(started, { directory, mock });

  const login = await jsonRequest(server.base, 'POST', '/api/auth/login', { account: 'user@example.com', password: '123456' });
  assert.equal(login.status, 200);
  const access = login.body.access_token;
  // 删除前：读、写、自省均可用。
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, access)).status, 200);
  assert.equal((await jsonRequest(server.base, 'POST', '/api/trips', {
    title: '删除前行程', destination: '京都', startDate: '2030-01-01', endDate: '2030-01-02',
  }, access)).status, 201);
  assert.equal((await jsonRequest(server.base, 'GET', '/api/trips', undefined, access)).status, 200);
  assert.equal((await jsonRequest(server.base, 'POST', '/api/introspect', { token: access })).body.active, true);

  const removed = await jsonRequest(server.base, 'DELETE', '/api/admin/users/user-local', undefined, ADMIN_TOKEN);
  assert.equal(removed.status, 200);

  // 删除后：上游仍认这个令牌，但本地映射用户已不存在 → 所有受保护读写与自省一律拒绝。
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, access)).status, 401);
  assert.equal((await jsonRequest(server.base, 'POST', '/api/introspect', { token: access })).body.active, false);
  assert.equal((await jsonRequest(server.base, 'GET', '/api/trips', undefined, access)).status, 401);
  const created = await jsonRequest(server.base, 'POST', '/api/trips', {
    title: '删除后创建', destination: '京都', startDate: '2030-01-01', endDate: '2030-01-02',
  }, access);
  assert.equal(created.status, 401);
  assert.equal(created.body.trip, undefined);
  assert.equal((await jsonRequest(server.base, 'POST', '/api/favorites/kyoto', {}, access)).status, 401);
  // 刷新也不得复活该身份。
  assert.equal((await jsonRequest(server.base, 'POST', '/api/auth/refresh', { refresh_token: login.body.refresh_token })).status, 401);
});

test('gateway users never registered locally keep working after a mapped user is deleted', async (t) => {
  const directory = makeTempDir('gateway-unregistered-after-delete-');
  const started = trackGateway(t, directory);
  const dbFile = path.join(directory, 'db.json');
  writeDb(dbFile, seedUser());
  const state = {
    tokenCalls: 0, issued: new Map(), revocations: 0,
    sub: 'gateway-user-42', username: 'user@example.com', adminAccount: 'admin@example.com',
    // 上游仍认一条本地从未映射过的旧令牌（无 username，避免与已删除账号混同）。
    // 管理员令牌须继续可用，否则删除动作本身会被自己的 override 挡住。
    introspectOverride: (token) => {
      if (token === ADMIN_TOKEN) return { active: true, sub: 'gateway-admin-7', username: 'admin@example.com' };
      if (token === 'legacy-unseen-access') return { active: true, sub: 'gateway-legacy-99' };
      if (/^(access|refresh)-\d+$/.test(token)) return { active: true, sub: 'gateway-user-42', username: 'user@example.com' };
      return undefined;
    },
  };
  const mock = await gatewayMock(state);
  started.addMock(mock);
  const server = await startGateway(started, { directory, mock });

  const login = await jsonRequest(server.base, 'POST', '/api/auth/login', { account: 'user@example.com', password: '123456' });
  assert.equal(login.status, 200);
  assert.equal((await jsonRequest(server.base, 'DELETE', '/api/admin/users/user-local', undefined, ADMIN_TOKEN)).status, 200);
  // 已删除身份的令牌被拒…
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, login.body.access_token)).status, 401);
  // …受保护读写同样 401（不只在 /api/me 生效）。
  assert.equal((await jsonRequest(server.base, 'GET', '/api/trips', undefined, login.body.access_token)).status, 401);
  assert.equal((await jsonRequest(server.base, 'POST', '/api/favorites/kyoto', {}, login.body.access_token)).status, 401);
  // …但从未映射过的旧网关用户仍按兼容规则放行：能通过鉴权（身份无本地行时按既有语义 404）。
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, 'legacy-unseen-access')).status, 404);
  assert.equal((await jsonRequest(server.base, 'POST', '/api/introspect', { token: 'legacy-unseen-access' })).body.active, true);
});

test('recreating a deleted account never revives unregistered tokens issued before the delete', async (t) => {
  const directory = makeTempDir('gateway-delete-recreate-');
  const started = trackGateway(t, directory);
  const dbFile = path.join(directory, 'db.json');
  writeDb(dbFile, seedUser());
  const LEGACY_ACCESS = 'legacy-old-access';
  const LEGACY_REFRESH = 'legacy-old-refresh';
  const state = {
    tokenCalls: 0, issued: new Map(), revocations: 0,
    sub: 'gateway-user-42', username: 'user@example.com', adminAccount: 'admin@example.com',
    // 上游始终认可删除前签发的旧令牌，并继续把它们自省成同一 sub/username。
    introspectOverride: (token) => {
      if (token === ADMIN_TOKEN) return { active: true, sub: 'gateway-admin-7', username: 'admin@example.com' };
      if (token === LEGACY_ACCESS || token === LEGACY_REFRESH || state.issued.has(token)) {
        return { active: true, sub: 'gateway-user-42', username: 'user@example.com' };
      }
      return undefined;
    },
  };
  const mock = await gatewayMock(state);
  started.addMock(mock);
  const server = await startGateway(started, { directory, mock });

  // 删除前：从未登记过的旧 legacy access 按兼容规则可用。
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, LEGACY_ACCESS)).status, 200);
  assert.equal((await jsonRequest(server.base, 'POST', '/api/introspect', { token: LEGACY_ACCESS })).body.active, true);

  // 用新密码登录一次，登记当前会话，再删除该用户。
  const oldLogin = await jsonRequest(server.base, 'POST', '/api/auth/login', { account: 'user@example.com', password: '123456' });
  assert.equal(oldLogin.status, 200);
  assert.equal((await jsonRequest(server.base, 'DELETE', '/api/admin/users/user-local', undefined, ADMIN_TOKEN)).status, 200);
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, oldLogin.body.access_token)).status, 401);
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, LEGACY_ACCESS)).status, 401);

  // 管理员重建同一 account（新 id），再用新密码登录。
  const recreated = await jsonRequest(server.base, 'POST', '/api/admin/users', {
    account: 'user@example.com', nickname: '重建用户', password: '654321',
  }, ADMIN_TOKEN);
  assert.equal(recreated.status, 201);
  assert.notEqual(recreated.body.user.id, 'user-local');
  const newLogin = await jsonRequest(server.base, 'POST', '/api/auth/login', { account: 'user@example.com', password: '654321' });
  assert.equal(newLogin.status, 200, 'new login ' + JSON.stringify(newLogin.body));
  const freshAccess = newLogin.body.access_token;

  // 新会话正常可用：能建行程、能读回自己的数据、能刷新。
  const newTrip = await jsonRequest(server.base, 'POST', '/api/trips', {
    title: '新用户行程', destination: '京都', startDate: '2030-01-01', endDate: '2030-01-02',
  }, freshAccess);
  assert.equal(newTrip.status, 201);
  const newTrips = await jsonRequest(server.base, 'GET', '/api/trips', undefined, freshAccess);
  assert.equal(newTrips.status, 200);
  assert.equal(JSON.stringify(newTrips.body).includes('新用户行程'), true);
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, freshAccess)).status, 200);
  const newRefresh = await jsonRequest(server.base, 'POST', '/api/auth/refresh', { refresh_token: newLogin.body.refresh_token });
  assert.equal(newRefresh.status, 200);
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, newRefresh.body.access_token)).status, 200);

  // 删除前的旧凭据一律拒绝，且不能读到新用户的数据。
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, LEGACY_ACCESS)).status, 401);
  assert.equal((await jsonRequest(server.base, 'POST', '/api/introspect', { token: LEGACY_ACCESS })).body.active, false);
  assert.notEqual((await jsonRequest(server.base, 'GET', '/api/trips', undefined, LEGACY_ACCESS)).status, 200);
  const oldTrips = await jsonRequest(server.base, 'GET', '/api/trips', undefined, LEGACY_ACCESS);
  assert.equal(JSON.stringify(oldTrips.body).includes('新用户行程'), false);
  assert.equal((await jsonRequest(server.base, 'POST', '/api/favorites/kyoto', {}, LEGACY_ACCESS)).status, 401);
  assert.equal((await jsonRequest(server.base, 'POST', '/api/auth/refresh', { refresh_token: LEGACY_REFRESH })).status, 401);

  // 真正从未映射过的旧网关身份仍兼容（不受本次删除影响）。
  const unseenState = state.introspectOverride;
  state.introspectOverride = (token) => (token === 'legacy-unseen-other'
    ? { active: true, sub: 'gateway-legacy-elsewhere' }
    : unseenState(token));
  assert.equal((await jsonRequest(server.base, 'POST', '/api/introspect', { token: 'legacy-unseen-other' })).body.active, true);
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, 'legacy-unseen-other')).status, 404);
});
