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

const ISSUER = 'https://id.example.test/realms/tripwise';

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

test('createSsoConfig 通过显式适配器读写并在关闭 SSO 时防锁死', () => {
  let current = stored();
  const audits = [];
  const calls = [];
  const db = {
    getSso: () => current,
    setSso: (next) => { current = next; calls.push('setSso'); },
    getLoginMethods: () => ({ password: false, register: false, huawei: false }),
    assertNotLockout: (args) => { calls.push(['assertNotLockout', args]); },
  };
  const sso = ssoConfig.createSsoConfig(db, (event) => audits.push(event));

  const seeded = sso.applySeed();
  assert.equal(seeded.changed, false);

  const saved = sso.save(baseInput({ enabled: true }), { id: 'admin-1', account: 'admin' });
  assert.equal(saved.enabled, true);
  assert.equal(audits.length, 1);
  assert.equal(audits[0].action, 'settings.sso');
  assert.ok(!JSON.stringify(audits[0]).includes('provider-secret'));

  sso.save({ enabled: false }, { id: 'admin-1', account: 'admin' });
  assert.deepEqual(calls.filter((call) => Array.isArray(call)), [['assertNotLockout', { password: false, ssoEnabled: false }]]);
  assert.equal(sso.getSanitized().enabled, false);
});

test('createSsoConfig 解密失败时给出恢复密钥提示', () => {
  const keyFile = path.join(tempDir, 'master.key');
  const original = fs.readFileSync(keyFile);
  try {
    const encrypted = secretbox.encrypt('provider-secret');
    const db = { getSso: () => stored({ issuer: ISSUER, clientId: 'tripwise-web', clientSecretEnc: encrypted }) };
    const sso = ssoConfig.createSsoConfig(db, () => {});
    fs.writeFileSync(keyFile, crypto.randomBytes(32));
    assert.throws(() => sso.getDecrypted(), /restore DATA_DIR\/master.key/);
    // 脱敏输出依旧可用（不依赖解密）。
    assert.equal(sso.getSanitized().hasClientSecret, true);
  } finally {
    fs.writeFileSync(keyFile, original);
  }
});

test('verifyDraft 对草稿做同样的校验', () => {
  let current = stored();
  const db = { getSso: () => current, setSso: (next) => { current = next; } };
  const sso = ssoConfig.createSsoConfig(db);
  const draft = sso.verifyDraft({ issuer: ISSUER, clientId: 'draft-client', clientSecret: 'draft-secret' });
  assert.equal(draft.clientId, 'draft-client');
  assert.equal(draft.hasClientSecret, true);
  assert.equal(secretbox.decrypt(draft.clientSecretEnc), 'draft-secret');
  assert.throws(() => sso.verifyDraft({ issuer: 'nope' }), /issuer/);
});
