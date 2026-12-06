'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makeTempDir, recycleTempDir } = require('./helpers/server');

const directory = makeTempDir('app-settings-');
process.env.DATA_DIR = directory;
process.env.SETTINGS_ENCRYPTION_KEY = 'ab'.repeat(32);
fs.writeFileSync(path.join(directory, 'db.json'), JSON.stringify({
  settings: { ai: { model: 'saved-model', futureField: 'preserved' }, access: { corsOrigins: ['https://web.example.test'] } },
  gatewaySessions: [{ digest: 'legacy' }], users: [],
}));
const appSettings = require('../src/app-settings');
const db = require('../src/db');
const secretbox = require('../src/secretbox');

// 先验证老库迁移，再在各用例中使用独立的默认设置。
const migrated = structuredClone(db.load());
test.beforeEach(() => {
  for (const [group, defaults] of Object.entries(appSettings.DEFAULTS)) db.load().settings[group] = structuredClone(defaults);
  db.load().events = [];
});
test.after(() => {
  try { db.saveNow(); } finally { recycleTempDir(directory); }
});

function invalid(group, input, field) {
  const before = JSON.stringify(db.load().settings[group]);
  assert.throws(() => appSettings.save(group, input), (error) => {
    assert.equal(error.status, 400);
    assert.equal(error.code, 'invalid_request');
    assert.equal(typeof error.fields[field], 'string');
    return true;
  });
  assert.equal(JSON.stringify(db.load().settings[group]), before);
  assert.equal(db.listEvents({ limit: 100 }).length, 0);
}

test('settings defaults fill old data additively and preserve saved and unknown fields', () => {
  assert.equal(migrated.settings.ai.model, 'saved-model');
  assert.equal(migrated.settings.ai.baseUrl, 'https://api.openai.com/v1');
  assert.equal(migrated.settings.ai.futureField, 'preserved');
  assert.deepEqual(migrated.settings.access, { corsOrigins: ['https://web.example.test'], webApiOrigins: [], updatedAt: null });
  assert.deepEqual(migrated.gatewaySessions, [{ digest: 'legacy' }]);
  assert.deepEqual(migrated.settings.huawei, appSettings.DEFAULTS.huawei);
  assert.deepEqual(migrated.settings.sessions, { accessTokenTtl: 7200, refreshTokenTtl: 2592000, updatedAt: null });
});

test('unconfigured integrations are unavailable and getters return defensive copies', () => {
  assert.equal(appSettings.llm(), null);
  assert.equal(appSettings.huawei(), null);
  assert.deepEqual(appSettings.corsOrigins(), []);
  assert.deepEqual(appSettings.webApiOrigins(), []);
  assert.deepEqual(appSettings.ttl(), { accessTokenTtl: 7200, refreshTokenTtl: 2592000 });
  const access = appSettings.get('access');
  access.webApiOrigins.push('https://unexpected.example');
  assert.deepEqual(appSettings.webApiOrigins(), []);
  assert.equal(appSettings.sanitize('ai').hasApiKey, false);
  assert.equal(appSettings.sanitize('huawei').configured, false);
});

for (const [group, field, encryptedField, helper, other] of [
  ['ai', 'apiKey', 'apiKeyEnc', 'llm', { model: 'test-model' }],
  ['huawei', 'clientSecret', 'clientSecretEnc', 'huawei', { clientId: 'test-client' }],
]) {
  test(`${group}: encrypt, keep omitted/blank, replace and explicitly clear secrets`, () => {
    const dummySecret = `dummy-${group}-secret`;
    const saved = appSettings.save(group, { ...other, [field]: dummySecret, [encryptedField]: 'injected-ciphertext' });
    const ciphertext = appSettings.get(group)[encryptedField];
    assert.match(ciphertext, /^v1:/);
    assert.equal(secretbox.decrypt(ciphertext), dummySecret);
    assert.equal(appSettings[helper]()[field], dummySecret);
    assert.equal(saved.configured, true);
    assert.equal(saved[group === 'ai' ? 'hasApiKey' : 'hasClientSecret'], true);
    assert.ok(!Object.hasOwn(saved, field));
    assert.ok(!Object.hasOwn(saved, encryptedField));
    assert.ok(!JSON.stringify(saved).includes(dummySecret));
    appSettings.save(group, {});
    appSettings.save(group, { [field]: '' });
    assert.equal(appSettings.get(group)[encryptedField], ciphertext);
    appSettings.save(group, { [field]: 'replacement-dummy' });
    assert.equal(appSettings[helper]()[field], 'replacement-dummy');
    appSettings.save(group, { [field]: null });
    assert.equal(appSettings.get(group)[encryptedField], null);
    assert.equal(appSettings[helper](), null);
  });

  test(`${group}: invalid secret types are rejected without touching state`, () => {
    for (const value of [false, 1, [], {}, 'x'.repeat(4097)]) invalid(group, { [field]: value }, field);
  });

  test(`${group}: a lost decryption key disables only that integration`, () => {
    appSettings.save(group, { ...other, [field]: 'dummy-secret' });
    db.load().settings[group][encryptedField] = 'v1:unreadable';
    assert.equal(appSettings[helper](), null);
  });
}

test('AI URL/model/timeout normalize valid inputs and accept exact timeout bounds', () => {
  assert.deepEqual(appSettings.save('ai', { baseUrl: ' http://127.0.0.1:1234/v1/// ', model: ' test-model ', timeoutMs: 1000 }), {
    baseUrl: 'http://127.0.0.1:1234/v1', model: 'test-model', timeoutMs: 1000, hasApiKey: false, configured: false,
  });
  assert.equal(appSettings.save('ai', { timeoutMs: 120000 }).timeoutMs, 120000);
});

test('AI rejects invalid URL/model/timeout fields with field-level errors', () => {
  for (const value of ['relative', 'ftp://model.example', 'https://user:dummy@model.example', 'https://model.example/#fragment', 'https://model.example/?key=dummy', '', 42]) invalid('ai', { baseUrl: value }, 'baseUrl');
  for (const value of [999, 120001, 1000.5, '1000', null, false]) invalid('ai', { timeoutMs: value }, 'timeoutMs');
  for (const value of ['x'.repeat(201), [], null, 1]) invalid('ai', { model: value }, 'model');
});

test('Huawei requires HTTPS endpoints and validates the client ID', () => {
  assert.equal(appSettings.save('huawei', { clientId: ' client ', tokenUrl: 'https://huawei.example/token/' }).tokenUrl, 'https://huawei.example/token');
  // 上面的成功写入不应影响独立的非法输入验证。
  db.load().events = [];
  for (const field of ['tokenUrl', 'userInfoUrl']) {
    for (const value of ['http://localhost/token', '/relative', 'https://user:dummy@huawei.example/token', null]) invalid('huawei', { [field]: value }, field);
  }
  for (const value of ['x'.repeat(201), 42, null]) invalid('huawei', { clientId: value }, 'clientId');
});

test('origin lists normalize, deduplicate and keep CORS and CSP independent', () => {
  assert.deepEqual(appSettings.save('access', {
    corsOrigins: [' HTTPS://WEB.example.test:443/ ', 'https://web.example.test'],
    webApiOrigins: ['http://127.0.0.1:1234/'],
  }), { corsOrigins: ['https://web.example.test'], webApiOrigins: ['http://127.0.0.1:1234'] });
  appSettings.save('access', { corsOrigins: [] });
  assert.deepEqual(appSettings.corsOrigins(), []);
  assert.deepEqual(appSettings.webApiOrigins(), ['http://127.0.0.1:1234']);
});

test('origin lists reject malformed values, more than 50 items and non-arrays', () => {
  for (const field of ['corsOrigins', 'webApiOrigins']) {
    for (const value of ['https://web.example.test', null, [false], ['*'], ['https://*.example.test'], ['https://user:dummy@web.example.test'], ['https://web.example.test/path'], ['https://web.example.test?key=dummy'], ['https://web.example.test/#hash'], Array(51).fill('https://web.example.test')]) invalid('access', { [field]: value }, field);
  }
});

test('session TTLs enforce bounds and refresh >= access including partial updates', () => {
  for (const input of [
    { accessTokenTtl: 300, refreshTokenTtl: 3600 },
    { accessTokenTtl: 86400, refreshTokenTtl: 31536000 },
  ]) assert.deepEqual(appSettings.save('sessions', input), input);
  db.load().events = [];
  for (const value of [299, 86401, 300.1, '300', null]) invalid('sessions', { accessTokenTtl: value }, 'accessTokenTtl');
  for (const value of [3599, 31536001, 3600.1, '3600', null]) invalid('sessions', { refreshTokenTtl: value }, 'refreshTokenTtl');
  invalid('sessions', { refreshTokenTtl: 3600 }, 'refreshTokenTtl');
  invalid('sessions', { accessTokenTtl: 7200, refreshTokenTtl: 3600 }, 'refreshTokenTtl');
});

test('invalid groups and request shapes do not reach persistence', () => {
  for (const group of ['unknown', '__proto__']) assert.throws(() => appSettings.get(group), appSettings.SettingsError);
  for (const input of [null, [], 'settings', 1]) invalid('ai', input, 'body');
});

test('save persists encrypted fields, sanitizes responses and audits only safe labels', () => {
  const actor = { id: 'test-admin', account: 'admin@example.test' };
  appSettings.save('ai', { apiKey: 'dummy-api-key', model: 'test-model' }, actor);
  appSettings.save('huawei', { clientId: 'test-client', clientSecret: 'dummy-client-secret' }, actor);
  appSettings.save('access', { webApiOrigins: ['https://api.example.test'] }, actor);
  appSettings.save('sessions', { accessTokenTtl: 600 }, actor);
  const events = db.listEvents({ limit: 10 });
  assert.equal(events.length, 4);
  assert.deepEqual(events.map((event) => event.action).sort(), ['settings.access', 'settings.ai', 'settings.huawei', 'settings.sessions']);
  for (const event of events) assert.deepEqual(event.actor, actor);
  db.saveNow();
  const persisted = fs.readFileSync(path.join(directory, 'db.json'), 'utf8');
  const safe = JSON.stringify([events, appSettings.sanitize('ai'), appSettings.sanitize('huawei')]);
  for (const secret of ['dummy-api-key', 'dummy-client-secret']) {
    assert.ok(!persisted.includes(secret));
    assert.ok(!safe.includes(secret));
  }
  assert.match(JSON.parse(persisted).settings.ai.apiKeyEnc, /^v1:/);
});
