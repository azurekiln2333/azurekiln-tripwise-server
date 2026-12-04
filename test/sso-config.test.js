'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const { makeTempDir, recycleTempDir } = require('./helpers/server');

// secretbox 通过 config 读取 DATA_DIR / SETTINGS_ENCRYPTION_KEY，必须先注入再加载模块。
const tempDir = makeTempDir('sso-config-');
process.env.DATA_DIR = tempDir;
process.env.SETTINGS_ENCRYPTION_KEY = '';

const config = require('../src/config');
const secretbox = require('../src/secretbox');
const ssoConfig = require('../src/sso-config');
const realDb = require('../src/db');
const realSettings = require('../src/settings');

const ISSUER = 'https://id.example.test/realms/tripwise';

// createSsoConfig 绑定的是 C2 真实的 db + settings 模块；测试用同一数据目录下的真实实现，
// 只在每个用例前重置一次存储，避免跨用例污染。
let saves = 0;
const realScheduleSave = realDb.scheduleSave;

function makeC2() {
  const data = realDb.load();
  data.settings.sso = { ...ssoConfig.emptyStored() };
  data.settings.loginMethods = { password: true, register: true, huawei: true };
  const db = {
    load: () => realDb.load(),
    scheduleSave: () => { saves += 1; realScheduleSave(); },
    addEvent: realDb.addEvent,
    listEvents: realDb.listEvents,
    listUsers: realDb.listUsers,
    createUser: realDb.createUser,
  };
  const settings = {
    getLoginMethods: realSettings.getLoginMethods,
    assertNotLockout: realSettings.assertNotLockout,
  };
  return { db, settings };
}

function stored(overrides = {}) {
  return { ...ssoConfig.emptyStored(), ...overrides };
}

function baseInput(overrides = {}) {
  return {
    enabled: false,
    providerName: '统一身份认证',
    issuer: ISSUER,
    clientId: 'tripwise-web',
    clientSecret: 'provider-secret',
    scope: 'openid profile email',
    autoCreateUsers: true,
    allowedEmailDomains: [],
    adminSubjects: [],
    adminEmails: [],
    ...overrides,
  };
}

test.after(() => recycleTempDir(tempDir));

test('sanitize 从不返回 clientSecret 明文', () => {
  const saved = ssoConfig.validate(baseInput(), stored());
  const sanitized = ssoConfig.sanitize(saved);
  assert.equal(sanitized.hasClientSecret, true);
  assert.equal(sanitized.configured, true);
  assert.equal(sanitized.issuer, ISSUER);
  const serialized = JSON.stringify(sanitized);
  assert.ok(!serialized.includes('provider-secret'));
  assert.ok(!('clientSecret' in sanitized));
  assert.ok(!('clientSecretEnc' in sanitized));
  assert.equal(saved.clientSecretEnc.startsWith('v1:'), true);
  assert.deepEqual(Object.keys(sanitized).sort(), [
    'adminEmails', 'adminSubjects', 'allowedEmailDomains', 'autoCreateUsers', 'callbackUrl',
    'clientId', 'configured', 'enabled', 'hasClientSecret', 'issuer', 'providerName', 'scope',
  ]);
});

test('clientSecret 留空保持原值，null 清除', () => {
  const first = ssoConfig.validate(baseInput(), stored());
  const kept = ssoConfig.validate({ clientId: 'tripwise-web' }, first);
  assert.equal(kept.clientSecretEnc, first.clientSecretEnc);
  assert.equal(secretbox.decrypt(kept.clientSecretEnc), 'provider-secret');

  const cleared = ssoConfig.validate({ enabled: false, clientId: 'tripwise-web', clientSecret: null }, first);
  assert.equal(cleared.clientSecretEnc, null);
  assert.equal(ssoConfig.sanitize(cleared).hasClientSecret, false);
});

test('issuer 必须是 https（本地开关只放行回环地址）', () => {
  assert.throws(() => ssoConfig.validate(baseInput({ issuer: 'http://id.example.test' }), stored()), (error) => {
    assert.equal(error.status, 400);
    assert.equal(error.code, 'invalid_request');
    assert.match(error.fields.issuer, /https/);
    return true;
  });
  assert.throws(() => ssoConfig.validate(baseInput({ issuer: 'https://user:pw@id.example.test' }), stored()));
  assert.throws(() => ssoConfig.validate(baseInput({ issuer: 'https://id.example.test/?a=1' }), stored()));

  assert.equal(
    ssoConfig.validate(baseInput({ issuer: 'http://localhost:8080/realms/tw/' }), stored(), { allowInsecureHttp: true }).issuer,
    'http://localhost:8080/realms/tw',
  );
  assert.throws(
    () => ssoConfig.validate(baseInput({ issuer: 'http://id.example.test' }), stored(), { allowInsecureHttp: true }),
    /issuer/,
  );
  assert.equal(ssoConfig.validateIssuer(`${ISSUER}/`), ISSUER);
  assert.equal(ssoConfig.validateIssuer(''), '');
});

test('enabled=true 需要完整的 issuer 与 clientId', () => {
  assert.throws(
    () => ssoConfig.validate(baseInput({ enabled: true, clientId: '' }), stored()),
    (error) => error.code === 'invalid_request' && /启用/.test(error.message),
  );
  const enabled = ssoConfig.validate(baseInput({ enabled: true }), stored());
  assert.equal(enabled.enabled, true);
  assert.equal(ssoConfig.sanitize(enabled).configured, true);
});

test('scope 必须包含 openid', () => {
  assert.throws(() => ssoConfig.validate(baseInput({ scope: 'profile email' }), stored()), /openid/);
  assert.equal(ssoConfig.validate(baseInput({ scope: ' openid   profile  email ' }), stored()).scope, 'openid profile email');
  assert.equal(ssoConfig.validate(baseInput({ scope: undefined }), stored()).scope, ssoConfig.DEFAULT_SCOPE);
});

test('列表字段 trim、去重、小写与上限', () => {
  const saved = ssoConfig.validate(baseInput({
    allowedEmailDomains: [' Example.Test ', '@corp.test', 'example.test'],
    adminSubjects: [' sub-1 ', 'sub-1', 'sub-2'],
    adminEmails: [' Admin@Example.Test '],
  }), stored());
  assert.deepEqual(saved.allowedEmailDomains, ['example.test', 'corp.test']);
  assert.deepEqual(saved.adminSubjects, ['sub-1', 'sub-2']);
  assert.deepEqual(saved.adminEmails, ['admin@example.test']);

  assert.throws(() => ssoConfig.validate(baseInput({ allowedEmailDomains: ['not a domain'] }), stored()), /域名/);
  assert.throws(() => ssoConfig.validate(baseInput({ adminEmails: ['not-an-email'] }), stored()), /邮箱/);
  assert.throws(() => ssoConfig.validate(baseInput({ adminSubjects: 'sub-1' }), stored()), /数组/);
  assert.throws(
    () => ssoConfig.validate(baseInput({ adminSubjects: Array.from({ length: 51 }, (_, index) => `s${index}`) }), stored()),
    (error) => error.code === 'invalid_request' && /最多 50/.test(error.fields.adminSubjects),
  );
});

test('callbackUrl 校验与计算顺序：存储值 → PUBLIC_URL → 请求头', () => {
  assert.throws(() => ssoConfig.validate(baseInput({ callbackUrl: '/relative' }), stored()), /callbackUrl/);
  assert.throws(() => ssoConfig.validate(baseInput({ callbackUrl: 'https://trip.example.test/cb?x=1' }), stored()), /callbackUrl/);
  assert.equal(
    ssoConfig.validate(baseInput({ callbackUrl: 'https://trip.example.test/api/auth/oidc/callback' }), stored()).callbackUrl,
    'https://trip.example.test/api/auth/oidc/callback',
  );

  const request = { headers: { host: 'internal:8787', 'x-forwarded-proto': 'https', 'x-forwarded-host': 'trip.example.test' }, socket: {} };
  assert.equal(
    ssoConfig.computeCallbackUrl(request, stored({ callbackUrl: 'https://explicit.test/cb' }), { trustProxy: true }),
    'https://explicit.test/cb',
  );
  assert.equal(
    ssoConfig.computeCallbackUrl(request, stored(), { publicUrl: 'https://trip.example.test/', trustProxy: true }),
    'https://trip.example.test/api/auth/oidc/callback',
  );
  assert.equal(
    ssoConfig.computeCallbackUrl(request, stored(), { publicUrl: '', trustProxy: true }),
    'https://trip.example.test/api/auth/oidc/callback',
  );
  // TRUST_PROXY 关闭时不信任转发头。
  assert.equal(
    ssoConfig.computeCallbackUrl(request, stored(), { publicUrl: '', trustProxy: false }),
    'http://internal:8787/api/auth/oidc/callback',
  );
});

test('requestIsSecure 依据 socket 或可信的转发协议', () => {
  assert.equal(ssoConfig.requestIsSecure({ headers: {}, socket: {} }, { trustProxy: false }), false);
  assert.equal(ssoConfig.requestIsSecure({ headers: {}, socket: { encrypted: true } }, { trustProxy: false }), true);
  assert.equal(
    ssoConfig.requestIsSecure({ headers: { 'x-forwarded-proto': 'https, http' }, socket: {} }, { trustProxy: true }),
    true,
  );
  assert.equal(ssoConfig.requestIsSecure({ headers: { 'x-forwarded-proto': 'https' }, socket: {} }, { trustProxy: false }), false);
});

test('validate 不修改传入的存储对象', () => {
  const current = stored({ issuer: ISSUER, clientId: 'old-client' });
  const snapshot = JSON.stringify(current);
  ssoConfig.validate(baseInput({ clientId: 'new-client', enabled: true }), current);
  assert.equal(JSON.stringify(current), snapshot);
});

test('env 只在 issuer 为空时播种，且面板配置优先', () => {
  const seed = {
    enabled: true,
    providerName: '统一身份认证',
    issuer: ISSUER,
    clientId: 'env-client',
    clientSecret: 'env-secret',
    scope: 'openid profile',
    adminSubjects: ['env-sub'],
    adminEmails: ['env@example.test'],
  };
  const first = ssoConfig.seedFromEnv(stored(), { seed, allowInsecureHttp: false });
  assert.equal(first.changed, true);
  assert.equal(first.stored.enabled, true);
  assert.equal(first.stored.clientId, 'env-client');
  assert.equal(secretbox.decrypt(first.stored.clientSecretEnc), 'env-secret');
  assert.deepEqual(first.stored.adminSubjects, ['env-sub']);

  const second = ssoConfig.seedFromEnv(first.stored, { seed: { ...seed, clientId: 'other-client' } });
  assert.equal(second.changed, false);
  assert.equal(second.stored.clientId, 'env-client');

  const untouched = ssoConfig.seedFromEnv(stored(), { seed: { issuer: '', clientId: '' } });
  assert.equal(untouched.changed, false);

  // 环境变量内容非法时不阻断启动，只给出告警。
  const rejected = ssoConfig.seedFromEnv(stored(), { seed: { ...seed, issuer: 'http://id.example.test' } });
  assert.equal(rejected.changed, false);
  assert.equal(rejected.warnings.length, 1);
  assert.match(rejected.warnings[0], /环境变量未生效/);
});

test('config 暴露 SSO/代理 相关项且默认关闭', () => {
  assert.equal(typeof config.publicUrl, 'string');
  assert.equal(typeof config.trustProxy, 'boolean');
  assert.equal(typeof config.oidcAllowInsecureHttp, 'boolean');
  assert.equal(config.sso.enabled, false);
  assert.deepEqual(config.sso.adminSubjects, []);
  assert.equal(config.oidcAllowInsecureHttp, false);
});

test('createSsoConfig 绑定 C2 的 db.settings.sso 并落盘、写审计', () => {
  const { db, settings } = makeC2();
  const sso = ssoConfig.createSsoConfig(db, settings);

  const saved = sso.save(baseInput({ enabled: true }), { id: 'admin-1', account: 'admin' });
  assert.equal(saved.enabled, true);

  // 真实落盘：db.load().settings.sso 已写入，且调度了保存。
  assert.equal(db.load().settings.sso.enabled, true);
  assert.equal(db.load().settings.sso.issuer, ISSUER);
  assert.equal(saves > 0, true);
  assert.equal(sso.getSanitized().enabled, true);

  // 审计走 db.addEvent，且不含 secret 明文。
  const events = db.listEvents({ limit: 10 });
  assert.equal(events.length, 1);
  assert.equal(events[0].action, 'settings.sso');
  assert.ok(!JSON.stringify(events[0]).includes('provider-secret'));
  assert.ok(!JSON.stringify(db.load()).includes('provider-secret'));
  assert.equal(db.load().settings.sso.clientSecretEnc.startsWith('v1:'), true);
});

test('createSsoConfig 关闭 SSO 时走 C2 防锁死护栏', () => {
  const { db, settings } = makeC2();
  const sso = ssoConfig.createSsoConfig(db, settings);
  sso.save(baseInput({ enabled: true }), { id: 'admin-1', account: 'admin' });

  // 只剩 SSO 登录且没有 SSO 管理员 → 护栏 409，且存储保持原样。
  db.load().settings.loginMethods = { password: false, register: false, huawei: false };
  const before = JSON.parse(JSON.stringify(db.load().settings.sso));
  assert.throws(() => sso.save({ enabled: false }, { id: 'admin-1', account: 'admin' }), (error) => {
    assert.equal(error.status, 409);
    assert.equal(error.code, 'lockout_risk');
    return true;
  });
  assert.deepEqual(db.load().settings.sso, before);

  // 有 SSO 管理员且 SSO 未启用时，C2 的护栏判定 available 为 false，所以先保持 SSO 启用状态下的真实顺序：
  // 先在已启用状态下建管理员，再关 SSO 仍会被拒（因为关闭后 SSO 不可用），这是 C2 的既有契约；
  // 这里验证的是“有 SSO 管理员 + 密码登录仍开启”时可以安全关闭。
  realDb.load().settings.loginMethods = { password: true, register: true, huawei: true };
  db.createUser({ account: 'sso:boss', nickname: 'Boss', source: 'sso', role: 'admin', ssoIssuer: ISSUER, ssoSubject: 'boss-sub' });
  const closed = sso.save({ enabled: false }, { id: 'admin-1', account: 'admin' });
  assert.equal(closed.enabled, false);
  assert.equal(db.load().settings.sso.enabled, false);
});

test('applySeed 写入 C2 存储且面板配置优先', () => {
  const { db, settings } = makeC2();
  const sso = ssoConfig.createSsoConfig(db, settings);
  const saved = sso.save(baseInput({ enabled: true }), { id: 'admin-1', account: 'admin' });
  assert.equal(saved.enabled, true);

  const seeded = sso.applySeed();
  assert.equal(seeded.changed, false);
  assert.equal(db.load().settings.sso.issuer, ISSUER);
});

test('FORCE_PASSWORD_LOGIN=1 且持久 password=false 时关闭 SSO 仍须 409 且存储原样', () => {
  const originalForce = config.forcePasswordLogin;
  config.forcePasswordLogin = true;
  try {
    const { db, settings } = makeC2();
    const sso = ssoConfig.createSsoConfig(db, settings);
    sso.save(baseInput({ enabled: true }), { id: 'admin-1', account: 'admin' });

    // 持久值已关闭密码登录，FORCE 只把有效值拉回 true，不能用来绕过护栏。
    db.load().settings.loginMethods = { password: false, register: false, huawei: false };
    const before = JSON.parse(JSON.stringify(db.load().settings.sso));
    assert.throws(() => sso.save({ enabled: false }, { id: 'admin-1', account: 'admin' }), (error) => {
      assert.equal(error.status, 409);
      assert.equal(error.code, 'lockout_risk');
      return true;
    });
    // 存储必须原样：既不落盘也不会被悄悄改写。
    assert.deepEqual(db.load().settings.sso, before);
    assert.equal(db.load().settings.sso.enabled, true);
  } finally {
    config.forcePasswordLogin = originalForce;
  }
});

test('createSsoConfig 解密失败时给出恢复密钥提示', () => {
  const keyFile = path.join(tempDir, 'master.key');
  const original = fs.readFileSync(keyFile);
  try {
    const encrypted = secretbox.encrypt('provider-secret');
    const { db, settings } = makeC2();
    Object.assign(db.load().settings.sso, { issuer: ISSUER, clientId: 'tripwise-web', clientSecretEnc: encrypted });
    const sso = ssoConfig.createSsoConfig(db, settings);
    fs.writeFileSync(keyFile, crypto.randomBytes(32));
    assert.throws(() => sso.getDecrypted(), /restore DATA_DIR\/master.key/);
    // 脱敏输出依旧可用（不依赖解密）。
    assert.equal(sso.getSanitized().hasClientSecret, true);
  } finally {
    fs.writeFileSync(keyFile, original);
  }
});

test('sharedSsoConfig 是进程内单例，与直接绑定同一份存储', () => {
  const first = ssoConfig.sharedSsoConfig();
  const second = ssoConfig.sharedSsoConfig();
  assert.equal(first, second, 'sharedSsoConfig must return the same instance every call');

  // 服务端三处（启动播种、登录路由、管理端路由）共用同一实例，不应再出现第二份存储视图。
  const oidcRoutes = require('../src/routes/oidc');
  const adminSso = require('../src/routes/admin-sso');
  assert.equal(typeof oidcRoutes.registerRoutes, 'function');
  assert.equal(typeof adminSso.registerRoutes, 'function');
  // 路由注册期间 handler 与单例绑定：重复 require 不产生第二份存储视图的间接证据是
  // sharedSsoConfig() 恒定，上面已断言；这里直接断言模块导出的 store 归属不成立时给出提示。
  for (const module of [oidcRoutes, adminSso]) {
    if (module.store) assert.equal(module.store, first, 'route store must be the shared instance');
  }

  // status() 与读取同源：同一份存储不可能出现“读得到但判定为未配置”。
  const { db } = makeC2();
  const bound = ssoConfig.createSsoConfig(db, realSettings);
  assert.deepEqual(bound.status(), { enabled: false, configured: false, providerName: '统一身份认证' });
  bound.save(baseInput({ enabled: true }), { id: 'admin-1', account: 'admin' });
  assert.deepEqual(bound.status(), { enabled: true, configured: true, providerName: '统一身份认证' });
  const status = bound.status();
  const sanitized = bound.getSanitized();
  assert.equal(status.enabled, sanitized.enabled);
  assert.equal(status.configured, sanitized.configured);
});

test('verifyDraft 对草稿做同样的校验且不落盘', () => {
  const { db, settings } = makeC2();
  const sso = ssoConfig.createSsoConfig(db, settings);
  const draft = sso.verifyDraft({ issuer: ISSUER, clientId: 'draft-client', clientSecret: 'draft-secret' });
  assert.equal(draft.clientId, 'draft-client');
  assert.equal(draft.hasClientSecret, true);
  assert.equal(secretbox.decrypt(draft.clientSecretEnc), 'draft-secret');
  // 草稿不写存储。
  assert.equal(db.load().settings.sso.clientId, '');
  assert.throws(() => sso.verifyDraft({ issuer: 'nope' }), /issuer/);
});
