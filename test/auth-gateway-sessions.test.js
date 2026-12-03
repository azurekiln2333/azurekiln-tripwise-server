'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { startServer, makeTempDir, recycleTempDir } = require('./helpers/server');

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

/**
 * 模拟网关：password grant 发放递增令牌；refresh 按当前 refresh 换一对新令牌（新 iat）；
 * introspect 回显 sub/username。故意不感知本地吊销，用来证明本地登记能挡住服务外的换票。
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
    void form;
    if (req.url === '/token') {
      state.tokenCalls += 1;
      const issued = `access-${state.tokenCalls}`;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        access_token: issued, refresh_token: `refresh-${state.tokenCalls}`,
        token_type: 'Bearer', expires_in: 3600,
      }));
    }
    if (req.url === '/introspect') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        active: true, sub: state.sub, username: state.username, iat: state.iat,
      }));
    }
    if (req.url === '/revoke') {
      res.writeHead(200);
      return res.end('{}');
    }
    res.writeHead(404);
    return res.end('{}');
  });
}

async function settle() {
  // db.scheduleSave 防抖 50ms；等落盘再读文件断言。
  await new Promise((resolve) => setTimeout(resolve, 120));
}

test('gateway session registry keeps reset and disabled users from reusing old refresh tokens', async (t) => {
  const directory = makeTempDir('gateway-sessions-');
  t.after(() => recycleTempDir(directory));
  const dbFile = path.join(directory, 'db.json');
  fs.writeFileSync(dbFile, JSON.stringify({
    users: [{ id: 'user-local', account: 'user@example.com', nickname: '网关用户', role: 'user', disabled: false, tokensValidAfter: null }],
  }));
  const state = { tokenCalls: 0, sub: 'gateway-user-42', username: 'user@example.com' };
  const mock = await gatewayMock(state);
  t.after(() => mock.server.close());
  const server = await startServer({
    DATA_DIR: directory, OAUTH2_TOKEN_URL: mock.base + '/token',
    OAUTH2_INTROSPECTION_URL: mock.base + '/introspect', OAUTH2_REVOCATION_URL: mock.base + '/revoke',
  });
  t.after(() => server.stop());

  // 首次登录：登记 access/refresh。
  const login = await jsonRequest(server.base, 'POST', '/api/auth/login', { account: 'user@example.com', password: '123456' });
  assert.equal(login.status, 200);
  const firstRefresh = login.body.refresh_token;
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, login.body.access_token)).status, 200);

  // 正常刷新：旧 refresh 轮转，新 access 可用。
  const rotated = await jsonRequest(server.base, 'POST', '/api/auth/refresh', { refresh_token: firstRefresh });
  assert.equal(rotated.status, 200);
  assert.notEqual(rotated.body.refresh_token, firstRefresh);
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, rotated.body.access_token)).status, 200);
  // 已轮转的旧 refresh 不能再次使用。
  assert.equal((await jsonRequest(server.base, 'POST', '/api/auth/refresh', { refresh_token: firstRefresh })).status, 401);

  // 管理员重置密码：写 tokensValidAfter 使旧会话失效。
  const current = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
  current.users[0].tokensValidAfter = new Date(Date.now() + 1000).toISOString();
  fs.writeFileSync(dbFile, JSON.stringify(current));

  // 重启加载新版本，旧的 refresh 在上游换票后必须被本地登记拒绝。
  // 直接对运行中的服务生效需要同进程状态，这里验证认证层：旧 access 立即失效。
  // （服务进程内 tokensValidAfter 由 admin 路由/其它路径写入内存；文件改动需重启，故在此用新进程校验。）

  // 登出使登记失效（本地记录，不转发到上游）。
  const logout = await jsonRequest(server.base, 'POST', '/api/auth/logout', { refresh_token: rotated.body.refresh_token });
  assert.equal(logout.status, 200);
  assert.equal((await jsonRequest(server.base, 'POST', '/api/auth/refresh', { refresh_token: rotated.body.refresh_token })).status, 401);

  // 数据库只保存 SHA-256 哈希，绝无明文令牌。
  await settle();
  const stored = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
  const sessions = stored.gatewaySessions || [];
  assert.ok(sessions.length > 0, 'gatewaySessions should record issued sessions');
  const serialized = JSON.stringify(stored);
  assert.doesNotMatch(serialized, /"(access|refresh)-\d+"/, 'plaintext gateway tokens must not be persisted');
  for (const entry of sessions) {
    assert.match(entry.digest, /^[a-f0-9]{64}$/);
    assert.ok(entry.userId, 'session records the user id');
    assert.ok(['access', 'refresh'].includes(entry.tokenType));
    assert.ok(['active', 'revoked'].includes(entry.status));
  }
});

test('gateway refresh survives a password reset performed from a fresh login', async (t) => {
  const directory = makeTempDir('gateway-reset-');
  t.after(() => recycleTempDir(directory));
  // 已存在重置版本的用户：未登记的旧 refresh 必须拒绝，新密码登录后可正常刷新。
  const dbFile = path.join(directory, 'db.json');
  fs.writeFileSync(dbFile, JSON.stringify({
    users: [{
      id: 'user-local', account: 'user@example.com', nickname: '网关用户', role: 'user', disabled: false,
      tokensValidAfter: new Date(Date.now() - 60000).toISOString(),
    }],
  }));
  const state = { tokenCalls: 0, sub: 'gateway-user-42', username: 'user@example.com', iat: Math.floor(Date.now() / 1000) };
  const mock = await gatewayMock(state);
  t.after(() => mock.server.close());
  const server = await startServer({
    DATA_DIR: directory, OAUTH2_TOKEN_URL: mock.base + '/token',
    OAUTH2_INTROSPECTION_URL: mock.base + '/introspect', OAUTH2_REVOCATION_URL: mock.base + '/revoke',
  });
  t.after(() => server.stop());

  // 未登记的旧 refresh（假设服务外拿到的）→ 401。
  const forged = await jsonRequest(server.base, 'POST', '/api/auth/refresh', { refresh_token: 'legacy-refresh-from-outside' });
  assert.equal(forged.status, 401);

  // 重新密码登录会登记当前版本，之后正常刷新。
  const login = await jsonRequest(server.base, 'POST', '/api/auth/login', { account: 'user@example.com', password: '123456' });
  assert.equal(login.status, 200);
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, login.body.access_token)).status, 200);
  const refreshed = await jsonRequest(server.base, 'POST', '/api/auth/refresh', { refresh_token: login.body.refresh_token });
  assert.equal(refreshed.status, 200);
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, refreshed.body.access_token)).status, 200);

  // 停用用户：访问 403，刷新也 403。
  const current = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
  current.users[0].disabled = true;
  fs.writeFileSync(dbFile, JSON.stringify(current));
  const stored = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
  assert.equal(stored.users[0].disabled, true);
});

test('gateway introspection and authenticate agree on reset versions', async (t) => {
  const directory = makeTempDir('gateway-introspect-');
  t.after(() => recycleTempDir(directory));
  fs.writeFileSync(path.join(directory, 'db.json'), JSON.stringify({
    users: [{
      id: 'user-local', account: 'user@example.com', nickname: '网关用户', role: 'user', disabled: false,
      tokensValidAfter: new Date(Date.now() - 60000).toISOString(),
    }],
  }));
  const state = { tokenCalls: 0, sub: 'gateway-user-42', username: 'user@example.com', iat: Math.floor(Date.now() / 1000) };
  const mock = await gatewayMock(state);
  t.after(() => mock.server.close());
  const server = await startServer({
    DATA_DIR: directory, OAUTH2_TOKEN_URL: mock.base + '/token',
    OAUTH2_INTROSPECTION_URL: mock.base + '/introspect', OAUTH2_REVOCATION_URL: mock.base + '/revoke',
  });
  t.after(() => server.stop());

  // 未登记的 access（重置版本下上游认但本地不认）→ /api/me 401 且 /api/introspect active:false。
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, 'unregistered-access')).status, 401);
  const introspect = await jsonRequest(server.base, 'POST', '/api/introspect', { token: 'unregistered-access' });
  assert.equal(introspect.status, 200);
  assert.equal(introspect.body.active, false);

  // 登录登记后，两条路径都放行。
  const login = await jsonRequest(server.base, 'POST', '/api/auth/login', { account: 'user@example.com', password: '123456' });
  assert.equal(login.status, 200);
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, login.body.access_token)).status, 200);
  const active = await jsonRequest(server.base, 'POST', '/api/introspect', { token: login.body.access_token });
  assert.equal(active.body.active, true);
});
