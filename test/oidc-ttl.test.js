'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { databaseOrSkip, createDatabase, bailWithoutDatabase } = require('./helpers/db');

if (bailWithoutDatabase()) return;

const { startMockIdp } = require('./helpers/mock-idp');

/**
 * 一次性交换码与授权事务的过期边界（prd 验收项）。
 *
 * 进程内模块级测试：使用真实路由处理器 + mock IdP 跑真实流程，只替换全局时钟 `Date.now`
 * 推进时间，因此不必真的等待 60 秒 / 10 分钟，也不引入任何生产代码改动（不加时钟 env）。
 *
 * 每条用例都验证「未过期可用 -> 越过 TTL 后被拒」，并且过期分支绝不产生凭据。
 */

const CODE_TTL_MS = 60 * 1000;
const TRANSACTION_TTL_MS = 10 * 60 * 1000;
const CLIENT_ID = 'tripwise-test-client';
const CLIENT_SECRET = 'mock-provider-secret';

// config 在 require 时读取这些环境变量，必须先设置再加载模块。
process.env.DATA_DIR = require('./helpers/server').makeTempDir('sso-ttl-');
process.env.SETTINGS_ENCRYPTION_KEY = '';
process.env.OIDC_ALLOW_INSECURE_HTTP = '1';

const db = require('../src/db');
const secretbox = require('../src/secretbox');
const ssoConfig = require('../src/sso-config');
const routes = require('../src/routes/oidc');

const tempDir = process.env.DATA_DIR;
let database = null;

// ---- 可替换时钟 ----
let clock = Date.UTC(2030, 0, 1);
const realNow = Date.now;
test.before(async (t) => {
  if (!databaseOrSkip(t)) return;
  database = await createDatabase();
  process.env.DATABASE_URL = database.url;
  await db.init();
  Date.now = () => clock;
});
test.after(async () => {
  Date.now = realNow;
  if (!database) return;
  await db.close().catch(() => {});
  await database.drop().catch(() => {});
  require('./helpers/server').recycleTempDir(tempDir);
});

// ---- 捕获路由处理器 ----
const handlers = {};
routes.registerRoutes({
  get: (route, fn) => { handlers[route] = fn; },
  post: (route, fn) => { handlers[route] = fn; },
});

/** 极简 ctx：只实现路由实际用到的字段。 */
function makeCtx({ query = {}, cookie = '', body, method = 'GET' }) {
  const result = { status: null, headers: null, jsonBody: undefined };
  const req = { method, headers: { host: 'app.example.test', ...(cookie ? { cookie } : {}) } };
  const res = {
    writableEnded: false,
    writeHead(status, headers) { result.status = status; result.headers = headers; },
    end() { res.writableEnded = true; },
  };
  const ctx = { req, res, query, body, json(status, payload) { result.status = status; result.jsonBody = payload; } };
  return { ctx, result };
}

/** 把 mock IdP 的 issuer 写进真实 db 存储并打开 SSO。 */
function enableSso(issuer) {
  const data = db.load();
  data.settings.sso = {
    ...ssoConfig.emptyStored(),
    enabled: true,
    issuer,
    clientId: CLIENT_ID,
    clientSecretEnc: secretbox.encrypt(CLIENT_SECRET),
    scope: 'openid profile email',
    autoCreateUsers: true,
    adminSubjects: ['mock-subject'],
    allowedEmailDomains: [],
    adminEmails: [],
  };
  data.settings.loginMethods = { password: true, register: true, huawei: true };
}

/**
 * 完整走一遍 login -> 授权 -> callback，返还服务端签发的一次性码。
 * 每一步都独立取一次新的 authorize code，避免跨步骤复用 mock 已消费的 code。
 */
async function mintSsoCode() {
  const login = makeCtx({ query: { next: '/admin' } });
  await handlers['/api/auth/oidc/login'](login.ctx);
  assert.equal(login.result.status, 302, 'login must redirect to the IdP');
  const raw = login.result.headers['Set-Cookie'];
  const jar = (Array.isArray(raw) ? raw : [raw]).map((c) => c.split(';')[0]).join('; ');

  const authorize = await fetch(login.result.headers.Location, { redirect: 'manual' });
  assert.equal(authorize.status, 302, 'mock IdP must redirect back with a code');
  const back = new URL(authorize.headers.get('location'));

  const callback = makeCtx({
    query: { code: back.searchParams.get('code'), state: back.searchParams.get('state') },
    cookie: jar,
  });
  await handlers['/api/auth/oidc/callback'](callback.ctx);
  assert.equal(callback.result.status, 302);
  const match = /#sso_code=([A-Za-z0-9_-]+)/.exec(callback.result.headers.Location || '');
  assert.ok(match, `expected sso_code, got ${callback.result.headers.Location}`);
  return match[1];
}

function exchange(code) {
  const ctx = makeCtx({ method: 'POST', body: { code } });
  handlers['/api/auth/sso/exchange'](ctx.ctx);
  return ctx.result;
}

test('交换码：到期前一刻仍可用，越过 60 秒后被拒且不发凭据', async (t) => {
  if (!databaseOrSkip(t)) return;
  const idp = await startMockIdp({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  try {
    enableSso(idp.issuer);
    routes.resetState();

    // 未过期：立即兑换成功。
    const usable = await mintSsoCode();
    const ok = exchange(usable);
    assert.equal(ok.status, 200, 'a fresh code must be exchanged successfully');
    assert.equal(typeof ok.jsonBody.access_token, 'string');

    // 距签发 CODE_TTL_MS-1：仍然可用。
    const nearExpiry = await mintSsoCode();
    clock += CODE_TTL_MS - 1;
    const stillOk = exchange(nearExpiry);
    assert.equal(stillOk.status, 200, 'code must still work one ms before expiry');
    assert.equal(typeof stillOk.jsonBody.access_token, 'string');

    // 越过 TTL：未被消费过的码也必须被拒。
    const expired = await mintSsoCode();
    clock += CODE_TTL_MS;
    const rejected = exchange(expired);
    assert.equal(rejected.status, 400, 'code must be rejected once past its TTL');
    assert.equal(rejected.jsonBody.error, 'invalid_grant');
    assert.equal(rejected.jsonBody.access_token, undefined, 'expired code must not mint tokens');
    assert.equal(rejected.jsonBody.refresh_token, undefined, 'expired code must not mint a refresh token');
  } finally {
    await idp.stop();
  }
});

test('授权事务：到期前可用，越过 10 分钟后被拒且不下发 sso_code', async (t) => {
  if (!databaseOrSkip(t)) return;
  const idp = await startMockIdp({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  try {
    enableSso(idp.issuer);
    routes.resetState();

    // 未过期：事务被接受并正常签发 sso_code。
    const fresh = await mintSsoCode();
    assert.ok(fresh, 'fresh transaction must mint an sso_code');

    // 建好事务后越过 TTL 再回调。
    const login = makeCtx({ query: { next: '/admin' } });
    await handlers['/api/auth/oidc/login'](login.ctx);
    assert.equal(login.result.status, 302);
    const raw = login.result.headers['Set-Cookie'];
    const jar = (Array.isArray(raw) ? raw : [raw]).map((c) => c.split(';')[0]).join('; ');
    const authorize = await fetch(login.result.headers.Location, { redirect: 'manual' });
    const back = new URL(authorize.headers.get('location'));

    const nearExpiryCb = makeCtx({
      query: { code: back.searchParams.get('code'), state: back.searchParams.get('state') },
      cookie: jar,
    });
    // 真正推到差 1ms 到期的位置：未越过 TTL，事务应仍然可用。
    clock += TRANSACTION_TTL_MS - 1;
    await handlers['/api/auth/oidc/callback'](nearExpiryCb.ctx);
    assert.equal(nearExpiryCb.result.status, 302);
    assert.ok(/#sso_code=/.test(nearExpiryCb.result.headers.Location || ''),
      'a transaction one ms inside its TTL must still succeed');

    // 新建另一事务，越过后再回调。
    const login2 = makeCtx({ query: { next: '/admin' } });
    await handlers['/api/auth/oidc/login'](login2.ctx);
    assert.equal(login2.result.status, 302);
    const raw2 = login2.result.headers['Set-Cookie'];
    const jar2 = (Array.isArray(raw2) ? raw2 : [raw2]).map((c) => c.split(';')[0]).join('; ');
    const authorize2 = await fetch(login2.result.headers.Location, { redirect: 'manual' });
    const back2 = new URL(authorize2.headers.get('location'));

    // 越过该事务的 10 分钟 TTL。
    clock += TRANSACTION_TTL_MS;
    const stale = makeCtx({
      query: { code: back2.searchParams.get('code'), state: back2.searchParams.get('state') },
      cookie: jar2,
    });
    await handlers['/api/auth/oidc/callback'](stale.ctx);
    assert.equal(stale.result.status, 302);
    const location = stale.result.headers.Location;
    assert.match(location, /auth_error=transaction_expired$/);
    assert.ok(!location.includes('sso_code='), 'expired transaction must not mint an sso_code');
  } finally {
    await idp.stop();
  }
});
