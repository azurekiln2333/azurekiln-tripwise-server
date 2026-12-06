'use strict';

/**
 * 厉史修复的属性测试 · SSO 规则
 *
 * 映射的 fix 提交（见 bug-map.md）：
 *   0608828 sso 开关在下发凭证前必须复核（回调发码 + exchange 发令牌）
 *   42b1d12 sso 开关在上游 await 之后必须复核（不建号、不提升、不发码）
 *   d6c57ac 只有 email_verified === true 才能按邮箱提升管理员
 *   91a51f1 签名合法但载荷不是对象的 id_token 必须判为 invalid，而不是 TypeError
 *   694cd79 回调与 exchange 之间用户被删除：不得发令牌
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { check, gen } = require('../helpers/prop');
const { startMockIdp } = require('../helpers/mock-idp');
const { replay, newDataDir, recycle, seed } = require('./helpers');

const CLIENT_ID = 'prop-client';
const CLIENT_SECRET = 'prop-secret';

/** 假的 ctx：记录重定向/JSON 响应，供路由直接调用。 */
function fakeCtx({ query = {}, cookie = '', host = 'localhost:17652', body = {} } = {}) {
  const out = { status: null, body: null, location: null, cookies: [] };
  const res = {
    writableEnded: false,
    writeHead(status, headers) {
      out.status = status;
      if (headers.Location) out.location = headers.Location;
      if (headers['Set-Cookie']) out.cookies.push(...[].concat(headers['Set-Cookie']));
      this.writableEnded = true;
    },
    end() {},
  };
  return {
    out,
    ctx: {
      query,
      body,
      params: {},
      req: { headers: { host, ...(cookie ? { cookie } : {}) }, socket: {} },
      res,
      json(status, payload) { out.status = status; out.body = payload; res.writableEnded = true; },
    },
  };
}

async function ssoWorld(idp, t, { sso } = {}) {
  const dir = newDataDir('prop-sso-');
  t.after(() => recycle(dir));
  seed(dir, {
    users: [{ id: 'u-root', account: 'root@corp.test', nickname: 'Root', source: 'local', role: 'admin' }],
  });
  // 用真实的 sso-config.validate 落盘：clientSecret 必须走 secretbox 加密（DATA_DIR/master.key），
  // 手写明文 clientSecret 会被读成「未配置」，属性就测不到真正的回调路径。
  await replay(dir, (w) => {
    const stored = w.ssoConfig.validate(
      { enabled: true, issuer: idp.issuer, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET,
        scope: 'openid profile email', autoCreateUsers: true, adminSubjects: [], ...sso },
      w.ssoConfig.emptyStored(), { allowInsecureHttp: true },
    );
    w.db.load().settings.sso = stored;
    w.db.saveNow();
  }, { env: { OIDC_ALLOW_INSECURE_HTTP: '1' } });
  return { dir };
}

/** 把数据目录里的 db.json 恢复到初始快照（保留 master.key 等其他文件）。 */
function snapshotDb(dir) {
  const { readDb, seed } = require('./helpers');
  const baseline = readDb(dir);
  return () => seed(dir, baseline);
}

/** 在一个独立世界里加载路由模块。
 *  路由在 require 时就绑定了 db，而 require 缓存已随上一次 close() 清空，
 *  这里拿到的是私有实例，只需通过它导出的 registerRoutes 把处理函数取出来。 */
function worldWithRoutes(dir, env = {}) {
  const { world } = require('./helpers');
  const w = world(dir, { env: { OIDC_ALLOW_INSECURE_HTTP: '1', ...env } });
  const router = {
    handlers: {},
    add(method, path, ...handlers) { this.handlers[`${method} ${path}`] = handlers[handlers.length - 1]; },
    get(path, ...handlers) { this.add('GET', path, ...handlers); },
    post(path, ...handlers) { this.add('POST', path, ...handlers); },
    put(path, ...handlers) { this.add('PUT', path, ...handlers); },
    delete(path, ...handlers) { this.add('DELETE', path, ...handlers); },
  };
  const routes = require('../../src/routes/oidc');
  routes.registerRoutes(router);
  return {
    ...w,
    oidcRoutes: {
      login: router.handlers['GET /api/auth/oidc/login'],
      callback: router.handlers['GET /api/auth/oidc/callback'],
      exchange: router.handlers['POST /api/auth/sso/exchange'],
      resetState: routes.resetState,
    },
  };
}

/** 完整走一遍 login → authorize → callback，返回回调用的 cookie 与 URL（不执行回调）。 */
async function startLogin(w) {
  const first = fakeCtx({ query: { next: '/admin' } });
  await w.oidcRoutes.login(first.ctx);
  if (first.out.status !== 302 || !/^https?:/.test(String(first.out.location))) {
    return { cookie: '', callback: null, denied: first.out.location };
  }
  const cookie = first.out.cookies.map((item) => item.split(';')[0]).join('; ');
  const authorize = await fetch(first.out.location, { redirect: 'manual' });
  // mock IdP 回写的 redirect_uri 是 127.0.0.1:17652；换成 fakeCtx 用的 Host，回到同一个回调。
  const callbackUrl = new URL(authorize.headers.get('location'));
  callbackUrl.host = 'localhost:17652';
  return {
    cookie,
    callback: fakeCtx({
      cookie,
      query: Object.fromEntries(callbackUrl.searchParams.entries()),
    }),
  };
}

test('property: the SSO switch is re-read after every upstream await', async (t) => {
  const idp = await startMockIdp({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  t.after(() => idp.stop());
  const { dir } = await ssoWorld(idp, t);
  const resetDb = snapshotDb(dir);

  await check('sso switch recheck', gen.oneOf('settings', 'settings-and-enabled'), async (mode) => {
    resetDb();
    const w = worldWithRoutes(dir);
    try {
      w.oidcRoutes.resetState();
      const { callback } = await startLogin(w);
      assert.ok(callback, 'the login step must reach the IdP');
      const release = idp.blockTokenEndpoint();
      const pending = w.oidcRoutes.callback(callback.ctx);
      pending.catch(() => {});
      const deadline = Date.now() + 5000;
      while (!idp.tokenPending && Date.now() < deadline) await new Promise((r) => setTimeout(r, 10));
      assert.equal(idp.tokenPending, true, 'callback must park on the upstream token exchange');
      // 上游等待期间管理员关掉了 SSO。
      const current = w.db.load().settings.sso;
      current.enabled = false;
      if (mode === 'settings-and-enabled') current.issuer = '';
      w.db.scheduleSave();
      release();
      await pending;
      assert.equal(callback.out.status, 302);
      assert.match(callback.out.location, /auth_error=sso_disabled/, `mode ${mode}`);
      assert.doesNotMatch(callback.out.location, /sso_code=/);
      assert.deepEqual(w.db.load().users.filter((item) => item.ssoSubject), [], 'no SSO user may be created');
    } finally {
      w.close();
    }
  }, { runs: 6 });

  // 回调已经发过 sso_code、但 exchange 之前关掉 SSO：不得下发站内令牌。
  resetDb();
  const w = worldWithRoutes(dir);
  try {
    w.oidcRoutes.resetState();
    const { callback } = await startLogin(w);
    assert.ok(callback);
    await w.oidcRoutes.callback(callback.ctx);
    const code = /#sso_code=([A-Za-z0-9_-]+)/.exec(callback.out.location)[1];
    w.db.load().settings.sso.enabled = false;
    w.db.scheduleSave();
    const exchange = fakeCtx({ body: { code } });
    w.oidcRoutes.exchange(exchange.ctx);
    assert.equal(exchange.out.status, 403);
    assert.equal(exchange.out.body.error, 'sso_disabled');
    assert.equal(exchange.out.body.access_token, undefined);
  } finally {
    w.close();
  }
});

test('property: malformed percent-encoded cookies never surface as a server error', async (t) => {
  const idp = await startMockIdp({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  t.after(() => idp.stop());
  const { dir } = await ssoWorld(idp, t);
  const cookieBytes = gen.array(gen.int(0, 255), 24);
  await check('cookie decoding', cookieBytes, async (bytes) => {
    const w = worldWithRoutes(dir);
    try {
      w.oidcRoutes.resetState();
      const value = Buffer.from(bytes).toString('latin1').replace(/[;,"]/g, '');
      const probe = fakeCtx({ cookie: `tw_oidc=${value}` });
      // 任何编码都不能让回调抛异常（URIError 会变成 500）。
      await w.oidcRoutes.callback(probe.ctx);
      assert.equal(probe.out.status, 302);
      assert.match(String(probe.out.location), /\?auth_error=/);
      assert.doesNotMatch(String(probe.out.location), /sso_code=/);
    } finally {
      w.close();
    }
  }, { runs: 60 });
});

test('property: only a strict boolean true email_verified can promote an SSO admin', async (t) => {
  const ssoUsers = require('../../src/sso-users');
  const truthy = gen.frequency(
    [3, true], [1, false], [1, 'true'], [1, 'false'], [1, 1], [1, 0], [1, null], [1, undefined], [1, {}], [1, []],
  );
  await check('admin promotion', truthy, async (flag) => {
    const identity = { subject: 'sub-1', issuer: 'https://idp.example', email: 'Admin@Corp.Test', emailVerified: flag };
    const cfg = { adminEmails: ['admin@corp.test'], adminSubjects: [] };
    assert.equal(ssoUsers.isSsoAdmin(identity, cfg), flag === true,
      `emailVerified=${JSON.stringify(flag)} must only count when it is boolean true`);
  });
});

test('property: non-object id_token payloads are rejected as invalid, never thrown as TypeError', async (t) => {
  const oidc = require('../../src/oidc');
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'prop-key', use: 'sig', alg: 'RS256' };
  const sign = (payload) => {
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const input = `${encode({ alg: 'RS256', typ: 'JWT', kid: 'prop-key' })}.${encode(payload)}`;
    return `${input}.${crypto.sign('RSA-SHA256', Buffer.from(input), privateKey).toString('base64url')}`;
  };
  const now = Math.floor(Date.now() / 1000);
  const base = { iss: 'https://idp.example', aud: CLIENT_ID, sub: 'sub-1', iat: now, exp: now + 300 };

  await check('id token payload shape', gen.json(2), async (payload) => {
    let token;
    try { token = sign(payload); } catch (_) { return; } // undefined 等无法序列化的值不在范围内
    const verify = () => oidc.verifyIdToken(token, {
      issuer: 'https://idp.example', clientId: CLIENT_ID, jwks: { keys: [jwk] }, now: Date.now(),
    });
    if (payload !== null && typeof payload === 'object' && !Array.isArray(payload)) {
      // 对象载荷：要么通过基础校验，要么是受控的 OidcError，绝不是 TypeError。
      try { verify(); } catch (error) {
        assert.ok(error instanceof oidc.OidcError, `unexpected error for ${JSON.stringify(payload)}: ${error}`);
      }
    } else {
      assert.throws(verify, (error) => error instanceof oidc.OidcError && error.reason === 'invalid_id_token',
        `non-object payload ${JSON.stringify(payload)} must be invalid_id_token`);
    }
  }, { runs: 60 });

  // 形状正确但声明不成立的对象也必须被拒（对照组，防止属性只测到「非对象」）。
  const reject = [
    { ...base, sub: '' }, { ...base, sub: 12 }, { ...base, iss: 'https://other.example' },
    { ...base, aud: 'other-client' }, { ...base, exp: now - 600 }, { ...base, iat: now + 600 },
  ];
  for (const payload of reject) {
    assert.throws(() => oidc.verifyIdToken(sign(payload), {
      issuer: 'https://idp.example', clientId: CLIENT_ID, jwks: { keys: [jwk] }, now: Date.now(),
    }), (error) => error instanceof oidc.OidcError, JSON.stringify(payload));
  }
  assert.equal(oidc.verifyIdToken(sign(base), {
    issuer: 'https://idp.example', clientId: CLIENT_ID, jwks: { keys: [jwk] }, now: Date.now(),
  }).sub, 'sub-1');
});

test('property: an sso_code whose user disappeared is never exchanged for tokens', async (t) => {
  const idp = await startMockIdp({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  t.after(() => idp.stop());
  const { dir } = await ssoWorld(idp, t);
  const resetDb = snapshotDb(dir);
  await check('sso exchange after deletion', gen.oneOf('delete', 'disable'), async (mutation) => {
    resetDb();
    const w = worldWithRoutes(dir);
    try {
      w.oidcRoutes.resetState();
      const { callback } = await startLogin(w);
      assert.ok(callback, 'the login step must reach the IdP');
      await w.oidcRoutes.callback(callback.ctx);
      const code = /#sso_code=([A-Za-z0-9_-]+)/.exec(callback.out.location)[1];
      const created = w.db.load().users.find((item) => item.ssoSubject);
      assert.ok(created, 'the callback must have created the SSO user');
      if (mutation === 'delete') w.db.deleteUser(created.id);
      else { created.disabled = true; w.db.saveUser(created); }
      const exchange = fakeCtx({ body: { code } });
      w.oidcRoutes.exchange(exchange.ctx);
      assert.equal(exchange.out.status, mutation === 'delete' ? 400 : 403);
      assert.equal(exchange.out.body.access_token, undefined, `a stale sso_code must not mint tokens after ${mutation}`);
    } finally {
      w.close();
    }
  }, { runs: 4 });
});
