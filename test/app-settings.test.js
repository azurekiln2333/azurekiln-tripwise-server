'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./helpers/server');
const { databaseOrSkip, createDatabase, bailWithoutDatabase } = require('./helpers/db');

if (bailWithoutDatabase()) return;

const appSettings = require('../src/app-settings');
const db = require('../src/db');
const secretbox = require('../src/secretbox');

let database = null;

test.before(async (t) => {
  if (!databaseOrSkip(t)) return;
  database = await createDatabase();
  process.env.DATABASE_URL = database.url;
  process.env.SETTINGS_ENCRYPTION_KEY = 'ab'.repeat(32);
  // 老库迁移：写入“已有部分设置 + 未知字段”的初始行，验证迁移是加性的。
  const { seedDatabase } = require('./helpers/db');
  await seedDatabase(database.url, {
    settings: {
      ai: { model: 'saved-model', futureField: 'preserved' },
      access: { corsOrigins: ['https://web.example.test'] },
    },
    users: [],
  });
  await db.init();
});

test.after(async () => {
  if (!database) return;
  await db.close().catch(() => {});
  await database.drop().catch(() => {});
});

// 先验证老库迁移，再在各用例中使用独立的默认设置。
const migrated = database ? structuredClone(db.load()) : null;

test.beforeEach(() => {
  if (!database) return;
  for (const [group, defaults] of Object.entries(appSettings.DEFAULTS)) db.load().settings[group] = structuredClone(defaults);
  db.load().events = [];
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
  if (!migrated) return;
  assert.equal(migrated.settings.ai.model, 'saved-model');
  assert.equal(migrated.settings.ai.baseUrl, 'https://api.openai.com/v1');
  assert.equal(migrated.settings.ai.futureField, 'preserved');
  assert.deepEqual(migrated.settings.access, { corsOrigins: ['https://web.example.test'], webApiOrigins: [], webImageOrigins: [], updatedAt: null });
  assert.deepEqual(migrated.settings.huawei, appSettings.DEFAULTS.huawei);
  assert.deepEqual(migrated.settings.sessions, { accessTokenTtl: 7200, refreshTokenTtl: 2592000, updatedAt: null });
  assert.equal(migrated.destinations.length, 6);
});

test('unconfigured integrations are unavailable and getters return defensive copies', () => {
  if (!database) return;
  assert.equal(appSettings.llm(), null);
  assert.equal(appSettings.huawei(), null);
  assert.deepEqual(appSettings.corsOrigins(), []);
  assert.deepEqual(appSettings.webApiOrigins(), []);
  assert.deepEqual(appSettings.webImageOrigins(), []);
  assert.deepEqual(appSettings.ttl(), { accessTokenTtl: 7200, refreshTokenTtl: 2592000 });
  const access = appSettings.get('access');
  access.webApiOrigins.push('https://unexpected.example');
  access.webImageOrigins.push('https://unexpected-img.example');
  assert.deepEqual(appSettings.webApiOrigins(), []);
  assert.deepEqual(appSettings.webImageOrigins(), []);
  assert.equal(appSettings.sanitize('ai').hasApiKey, false);
  assert.equal(appSettings.sanitize('huawei').configured, false);
});

for (const [group, field, encryptedField, helper, other] of [
  ['ai', 'apiKey', 'apiKeyEnc', 'llm', { model: 'test-model' }],
  ['huawei', 'clientSecret', 'clientSecretEnc', 'huawei', { clientId: 'test-client' }],
]) {
  test(`${group}: encrypt, keep omitted/blank, replace and explicitly clear secrets`, () => {
    if (!database) return;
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
    if (!database) return;
    for (const value of [false, 1, [], {}, 'x'.repeat(4097)]) invalid(group, { [field]: value }, field);
  });

  test(`${group}: a lost decryption key disables only that integration`, () => {
    if (!database) return;
    appSettings.save(group, { ...other, [field]: 'dummy-secret' });
    db.load().settings[group][encryptedField] = 'v1:unreadable';
    assert.equal(appSettings[helper](), null);
  });
}

test('AI URL/model/timeout normalize valid inputs and accept exact timeout bounds', () => {
  if (!database) return;
  assert.deepEqual(appSettings.save('ai', { baseUrl: ' http://127.0.0.1:1234/v1/// ', model: ' test-model ', timeoutMs: 1000 }), {
    baseUrl: 'http://127.0.0.1:1234/v1', model: 'test-model', timeoutMs: 1000, hasApiKey: false, configured: false,
  });
  assert.equal(appSettings.save('ai', { timeoutMs: 120000 }).timeoutMs, 120000);
});

test('AI rejects invalid URL/model/timeout fields with field-level errors', () => {
  if (!database) return;
  for (const value of ['relative', 'ftp://model.example', 'https://user:dummy@model.example', 'https://model.example/#fragment', 'https://model.example/?key=dummy', '', 42]) invalid('ai', { baseUrl: value }, 'baseUrl');
  for (const value of [999, 120001, 1000.5, '1000', null, false]) invalid('ai', { timeoutMs: value }, 'timeoutMs');
  for (const value of ['x'.repeat(201), [], null, 1]) invalid('ai', { model: value }, 'model');
});

test('Huawei requires HTTPS endpoints and validates the client ID', () => {
  if (!database) return;
  assert.equal(appSettings.save('huawei', { clientId: ' client ', tokenUrl: 'https://huawei.example/token/' }).tokenUrl, 'https://huawei.example/token');
  // 上面的成功写入不应影响独立的非法输入验证。
  db.load().events = [];
  for (const field of ['tokenUrl', 'userInfoUrl']) {
    for (const value of ['http://localhost/token', '/relative', 'https://user:dummy@huawei.example/token', null]) invalid('huawei', { [field]: value }, field);
  }
  for (const value of ['x'.repeat(201), 42, null]) invalid('huawei', { clientId: value }, 'clientId');
});

test('origin lists normalize, deduplicate and keep CORS and CSP independent', () => {
  if (!database) return;
  assert.deepEqual(appSettings.save('access', {
    corsOrigins: [' HTTPS://WEB.example.test:443/ ', 'https://web.example.test'],
    webApiOrigins: ['http://127.0.0.1:1234/'],
    webImageOrigins: ['https://dimg04.c-ctrip.com/', 'https://dimg04.c-ctrip.com'],
  }), {
    corsOrigins: ['https://web.example.test'],
    webApiOrigins: ['http://127.0.0.1:1234'],
    webImageOrigins: ['https://dimg04.c-ctrip.com'],
  });
  appSettings.save('access', { corsOrigins: [] });
  assert.deepEqual(appSettings.corsOrigins(), []);
  assert.deepEqual(appSettings.webApiOrigins(), ['http://127.0.0.1:1234']);
  assert.deepEqual(appSettings.webImageOrigins(), ['https://dimg04.c-ctrip.com']);
});

test('origin lists reject malformed values, more than 50 items and non-arrays', () => {
  if (!database) return;
  for (const field of ['corsOrigins', 'webApiOrigins', 'webImageOrigins']) {
    for (const value of ['https://web.example.test', null, [false], ['*'], ['https://*.example.test'], ['https://user:dummy@web.example.test'], ['https://web.example.test/path'], ['https://web.example.test?key=dummy'], ['https://web.example.test/#hash'], Array(51).fill('https://web.example.test')]) invalid('access', { [field]: value }, field);
  }
});

test('session TTLs enforce bounds and refresh >= access including partial updates', () => {
  if (!database) return;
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
  if (!database) return;
  for (const group of ['unknown', '__proto__']) assert.throws(() => appSettings.get(group), appSettings.SettingsError);
  for (const input of [null, [], 'settings', 1]) invalid('ai', input, 'body');
});

test('save persists encrypted fields, sanitizes responses and audits only safe labels', async () => {
  if (!database) return;
  const actor = { id: 'test-admin', account: 'admin@example.test' };
  appSettings.save('ai', { apiKey: 'dummy-api-key', model: 'test-model' }, actor);
  appSettings.save('huawei', { clientId: 'test-client', clientSecret: 'dummy-client-secret' }, actor);
  appSettings.save('access', { webApiOrigins: ['https://api.example.test'] }, actor);
  appSettings.save('sessions', { accessTokenTtl: 600 }, actor);
  const events = db.listEvents({ limit: 10 });
  assert.equal(events.length, 4);
  assert.deepEqual(events.map((event) => event.action).sort(), ['settings.access', 'settings.ai', 'settings.huawei', 'settings.sessions']);
  for (const event of events) assert.deepEqual(event.actor, actor);
  await db.flush();
  // 持久层只有密文：从数据库全量读回来断言。
  const { openStore } = require('../src/store');
  const store = openStore(database.url);
  try {
    await store.connect({ timeoutMs: 5000, retryMs: 200 });
    const persisted = JSON.stringify(await store.readAll());
    const safe = JSON.stringify([events, appSettings.sanitize('ai'), appSettings.sanitize('huawei')]);
    for (const secret of ['dummy-api-key', 'dummy-client-secret']) {
      assert.ok(!persisted.includes(secret));
      assert.ok(!safe.includes(secret));
    }
    const remote = (await store.readAll()).settings;
    assert.match(remote.ai.apiKeyEnc, /^v1:/);
  } finally {
    await store.close();
  }
});

async function integration(t, extraEnv = {}) {
  const passwordHash = await require('../src/passwords').hashPassword('dummy-password');
  const server = await startServer({ SETTINGS_ENCRYPTION_KEY: 'ab'.repeat(32), ...extraEnv }, {
    users: [
      { id: 'fixture-admin', account: 'admin@example.test', nickname: '测试管理员', passwordHash, source: 'local', role: 'admin' },
      { id: 'fixture-user', account: 'user@example.test', nickname: '测试用户', passwordHash, source: 'local', role: 'user' },
    ],
  });
  t.after(() => server.stop());
  let logs = '';
  server.child.stdout.on('data', (chunk) => { logs += chunk; });
  server.child.stderr.on('data', (chunk) => { logs += chunk; });
  async function api(method, pathname, body, token) {
    const response = await fetch(server.base + pathname, {
      method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, data: await response.json() };
  }
  const admin = (await api('POST', '/api/auth/login', { account: 'admin@example.test', password: 'dummy-password' })).data;
  const user = (await api('POST', '/api/auth/login', { account: 'user@example.test', password: 'dummy-password' })).data;
  assert.ok(admin.access_token, `admin login failed: ${JSON.stringify(admin)} ${server.stderr()}`);
  assert.ok(user.access_token);
  return { server, api, admin, user, logs: () => logs };
}

async function persisted(server) {
  const { openStore } = require('../src/store');
  const store = openStore(server.database);
  try {
    await store.connect({ timeoutMs: 5000, retryMs: 200 });
    return await store.readAll();
  } finally {
    await store.close();
  }
}

async function persistedWhen(server, predicate) {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    // readAll() 已经返回 { settings: {name: value} } 形状，不需要再转换。
    const state = await persisted(server);
    if (predicate(state)) return state;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('等待设置落库超时');
}

function tokenClaims(token) {
  return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
}

test('admin settings routes guard all writes/tests and GET preserves compatibility fields', async (t) => {
  if (!databaseOrSkip(t)) return;
  const { api, admin, user } = await integration(t);
  for (const [method, pathname] of [
    ...['ai', 'huawei', 'access', 'sessions', 'ota'].map((group) => ['PUT', `/api/admin/settings/${group}`]),
    ['POST', '/api/admin/settings/ai/test'],
    ['POST', '/api/admin/settings/ota/test'],
  ]) {
    assert.equal((await api(method, pathname, {})).status, 401);
    assert.equal((await api(method, pathname, {}, user.access_token)).status, 403);
  }
  const response = await api('GET', '/api/admin/settings', undefined, admin.access_token);
  assert.equal(response.status, 200);
  assert.equal(response.data.authMode, 'local');
  assert.equal(response.data.huaweiConfigured, false);
  assert.deepEqual(response.data.sessions, { accessTokenTtl: 7200, refreshTokenTtl: 2592000 });
  assert.deepEqual(response.data.access, { corsOrigins: [], webApiOrigins: [], webImageOrigins: [] });
  assert.equal(response.data.ota.ctripEnabled, false);
  assert.equal(response.data.ota.fliggyEnabled, false);
  assert.equal(response.data.ota.rail12306Enabled, true);
  assert.equal(response.data.ota.hasCtripApiKey, false);
  assert.equal(response.data.ota.hasFliggyAppSecret, false);
  assert.equal(response.data.ai.baseUrlHost, 'api.openai.com');
  assert.equal(response.data.ai.hasApiKey, false);
  assert.equal(response.data.ai.timeoutMs, 60000);
  assert.equal(response.data.huawei.hasClientSecret, false);
  assert.ok(response.data.sso);
  assert.ok(response.data.loginMethods);
});

test('admin settings API encrypts round trips, keeps/clears secrets and never audits them', async (t) => {
  if (!databaseOrSkip(t)) return;
  const { server, api, admin, logs } = await integration(t);
  const token = admin.access_token;
  const responses = [];
  for (const [group, body] of [
    ['ai', { baseUrl: 'https://model.example.test/v1/', model: 'model-a', apiKey: 'dummy-integration-api-key', timeoutMs: 2000 }],
    ['huawei', { clientId: 'client-a', clientSecret: 'dummy-integration-huawei-secret' }],
    ['access', { corsOrigins: ['https://web.example.test/'], webApiOrigins: ['https://api.example.test'] }],
    ['sessions', { accessTokenTtl: 600, refreshTokenTtl: 7200 }],
  ]) {
    const result = await api('PUT', `/api/admin/settings/${group}`, body, token);
    assert.equal(result.status, 200);
    assert.ok(result.data[group]);
    responses.push(result.data);
  }
  const first = await persistedWhen(server, (state) => state.settings.sessions.accessTokenTtl === 600);
  assert.match(first.settings.ai.apiKeyEnc, /^v1:/);
  assert.match(first.settings.huawei.clientSecretEnc, /^v1:/);
  for (const group of ['ai', 'huawei']) {
    const field = group === 'ai' ? 'apiKey' : 'clientSecret';
    const encryptedField = `${field}Enc`;
    assert.equal((await api('PUT', `/api/admin/settings/${group}`, { [field]: '' }, token)).status, 200);
    const state = await persistedWhen(server, (value) => value.events.length >= first.events.length + (group === 'ai' ? 1 : 2));
    assert.equal(state.settings[group][encryptedField], first.settings[group][encryptedField]);
  }
  const settings = (await api('GET', '/api/admin/settings', undefined, token)).data;
  assert.equal(settings.ai.configured, true);
  assert.equal(settings.huaweiConfigured, true);
  assert.equal(settings.ai.baseUrl, 'https://model.example.test/v1');
  assert.equal(settings.ai.baseUrlHost, 'model.example.test');
  responses.push(settings);
  const events = (await api('GET', '/api/admin/events?limit=20', undefined, token)).data;
  assert.ok(events.items.some((event) => event.action === 'settings.ai'));
  for (const dummy of ['dummy-integration-api-key', 'dummy-integration-huawei-secret']) {
    assert.ok(!JSON.stringify([responses, events, first]).includes(dummy));
    assert.ok(!logs().includes(dummy));
  }
  assert.ok(!Object.hasOwn(settings.ai, 'apiKeyEnc'));
  assert.ok(!Object.hasOwn(settings.huawei, 'clientSecretEnc'));
  assert.equal((await api('PUT', '/api/admin/settings/ai', { apiKey: null }, token)).data.ai.hasApiKey, false);
  assert.equal((await api('PUT', '/api/admin/settings/huawei', { clientSecret: null }, token)).data.huawei.hasClientSecret, false);
  assert.equal((await api('GET', '/api/auth/config')).data.methods.huawei, false);
});

test('admin settings reject invalid bodies/fields atomically with Chinese field errors', async (t) => {
  if (!databaseOrSkip(t)) return;
  const { api, admin } = await integration(t);
  const token = admin.access_token;
  const before = (await api('GET', '/api/admin/settings', undefined, token)).data;
  for (const [group, body, field] of [
    ['ai', null, 'body'], ['ai', [], 'body'], ['ai', { timeoutMs: 999 }, 'timeoutMs'],
    ['ai', { apiKey: 42 }, 'apiKey'], ['ai', { model: 'x'.repeat(201) }, 'model'],
    ['huawei', { tokenUrl: 'http://localhost/token' }, 'tokenUrl'],
    ['access', { webApiOrigins: ['https://dummy-private@api.example.test/path'] }, 'webApiOrigins'],
    ['sessions', { accessTokenTtl: 299 }, 'accessTokenTtl'],
    ['sessions', { accessTokenTtl: 7200, refreshTokenTtl: 3600 }, 'refreshTokenTtl'],
  ]) {
    const response = await api('PUT', `/api/admin/settings/${group}`, body, token);
    assert.equal(response.status, 400);
    assert.equal(response.data.error, 'invalid_request');
    assert.match(response.data.fields[field], /[\u4e00-\u9fff]/);
    assert.ok(!JSON.stringify(response.data).includes('dummy-private'));
  }
  assert.deepEqual((await api('GET', '/api/admin/settings', undefined, token)).data, before);
  assert.equal((await api('GET', '/api/admin/events', undefined, token)).data.items.length, 0);
});

test('CORS, CSP, TTL and Huawei availability update on the next request without restart', async (t) => {
  if (!databaseOrSkip(t)) return;
  const { server, api, admin } = await integration(t);
  const token = admin.access_token;
  const accessBefore = tokenClaims(token);
  const refreshBefore = tokenClaims(admin.refresh_token);
  assert.equal(accessBefore.exp - accessBefore.iat, 7200);
  assert.equal(refreshBefore.exp - refreshBefore.iat, 2592000);
  assert.equal((await api('GET', '/api/auth/config')).data.methods.huawei, false);
  assert.equal((await api('PUT', '/api/admin/settings/access', {
    corsOrigins: ['https://web.example.test'], webApiOrigins: ['https://api.example.test'],
  }, token)).status, 200);
  const allowed = await fetch(server.base + '/api/health', { headers: { Origin: 'https://web.example.test' } });
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://web.example.test');
  const denied = await fetch(server.base + '/api/health', { headers: { Origin: 'https://other.example.test' } });
  assert.equal(denied.headers.get('access-control-allow-origin'), null);
  const preflight = await fetch(server.base + '/api/auth/login', { method: 'OPTIONS', headers: { Origin: 'https://web.example.test' } });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://web.example.test');
  const csp = (await fetch(server.base + '/?api=https://untrusted.example.test')).headers.get('content-security-policy');
  assert.match(csp, /connect-src 'self' https:\/\/api.example.test/);
  assert.ok(!csp.includes('untrusted.example.test'));
  await api('PUT', '/api/admin/settings/access', { corsOrigins: [], webApiOrigins: [] }, token);
  const reset = await fetch(server.base + '/');
  assert.equal(reset.headers.get('access-control-allow-origin'), '*');
  assert.match(reset.headers.get('content-security-policy'), /connect-src 'self'(;|$)/);
  await api('PUT', '/api/admin/settings/sessions', { accessTokenTtl: 600, refreshTokenTtl: 3600 }, token);
  const refreshed = await api('POST', '/api/auth/refresh', { refresh_token: admin.refresh_token });
  assert.equal(refreshed.status, 200);
  assert.equal(refreshed.data.expires_in, 600);
  const accessAfter = tokenClaims(refreshed.data.access_token);
  const refreshAfter = tokenClaims(refreshed.data.refresh_token);
  assert.equal(accessAfter.exp - accessAfter.iat, 600);
  assert.equal(refreshAfter.exp - refreshAfter.iat, 3600);
  assert.equal((await api('GET', '/api/me', undefined, token)).status, 200);
  assert.equal(tokenClaims(token).exp, accessBefore.exp);
  await api('PUT', '/api/admin/settings/huawei', { clientId: 'client-a', clientSecret: 'dummy-huawei-live' }, token);
  assert.equal((await api('GET', '/api/auth/config')).data.methods.huawei, true);
  await api('PUT', '/api/admin/settings/huawei', { clientSecret: null }, token);
  assert.equal((await api('GET', '/api/auth/config')).data.methods.huawei, false);
});

test('moved AI, Huawei, origins and TTL environment variables are ignored', async (t) => {
  if (!databaseOrSkip(t)) return;
  const { server, api, admin } = await integration(t, {
    LLM_API_BASE_URL: 'http://127.0.0.1:1', LLM_API_KEY: 'dummy-env-key', LLM_MODEL: 'ignored-model', LLM_TIMEOUT_MS: '1000',
    HUAWEI_CLIENT_ID: 'ignored-client', HUAWEI_CLIENT_SECRET: 'dummy-env-secret',
    HUAWEI_ACCOUNT_TOKEN_URL: 'https://ignored.example.test/token', HUAWEI_ACCOUNT_USERINFO_URL: 'https://ignored.example.test/userinfo',
    CORS_ORIGINS: 'https://ignored.example.test', WEB_API_ORIGINS: 'not a valid origin',
    ACCESS_TOKEN_TTL: '300', REFRESH_TOKEN_TTL: '3600',
  });
  const response = await api('GET', '/api/admin/settings', undefined, admin.access_token);
  assert.equal(response.data.ai.configured, false);
  assert.equal(response.data.ai.model, '');
  assert.equal(response.data.ai.timeoutMs, 60000);
  assert.equal(response.data.huaweiConfigured, false);
  assert.equal(response.data.huawei.clientId, '');
  assert.equal(admin.expires_in, 7200);
  const refresh = tokenClaims(admin.refresh_token);
  assert.equal(refresh.exp - refresh.iat, 2592000);
  const page = await fetch(server.base + '/');
  assert.equal(page.headers.get('access-control-allow-origin'), '*');
  assert.match(page.headers.get('content-security-policy'), /connect-src 'self'(;|$)/);
  assert.equal((await api('GET', '/api/ai/status', undefined, admin.access_token)).data.configured, false);
  await api('PUT', '/api/admin/settings/ai', { model: 'saved-model', apiKey: 'dummy-saved-key' }, admin.access_token);
  assert.equal((await api('GET', '/api/ai/status', undefined, admin.access_token)).data.model, 'saved-model');
});

async function fakeAi(t, requests) {
  const http = require('node:http');
  const provider = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      requests.push({ url: req.url, authorization: req.headers.authorization, body: text ? JSON.parse(text) : null });
      if (req.url.startsWith('/failed/')) { res.writeHead(401); res.end('dummy-upstream-secret'); return; }
      if (req.url.startsWith('/redirect/')) { res.writeHead(302, { Location: '/v1/models' }); res.end(); return; }
      if (req.url.startsWith('/slow/')) return;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(req.url.endsWith('/models') ? { data: [] } : { choices: [{ message: { content: '测试响应' } }] }));
    });
  });
  await new Promise((resolve) => provider.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    provider.closeAllConnections();
    await new Promise((resolve) => provider.close(resolve));
  });
  return `http://127.0.0.1:${provider.address().port}`;
}

test('AI live settings change requests and model snapshots without restarting', async (t) => {
  if (!databaseOrSkip(t)) return;
  const requests = [];
  const base = await fakeAi(t, requests);
  const { api, admin } = await integration(t);
  const token = admin.access_token;
  assert.equal((await api('POST', '/api/ai/chat', { message: '测试' }, token)).status, 503);
  for (const model of ['model-a', 'model-b']) {
    await api('PUT', '/api/admin/settings/ai', { baseUrl: `${base}/v1`, apiKey: `dummy-${model}`, model, timeoutMs: 2000 }, token);
    const chat = await api('POST', '/api/ai/chat', { message: '测试' }, token);
    assert.equal(chat.status, 200);
    assert.equal(chat.data.model, model);
    assert.equal(chat.data.reply, '测试响应');
    assert.equal(requests.at(-1).body.model, model);
    assert.equal(requests.at(-1).authorization, `Bearer dummy-${model}`);
  }
  await api('PUT', '/api/admin/settings/ai', { apiKey: null }, token);
  assert.equal((await api('POST', '/api/ai/chat', { message: '测试' }, token)).status, 503);
});

test('AI draft tests use saved/blank secrets, stay transient and sanitize upstream failures', async (t) => {
  if (!databaseOrSkip(t)) return;
  const requests = [];
  const base = await fakeAi(t, requests);
  const { api, admin, logs } = await integration(t);
  const token = admin.access_token;
  assert.equal((await api('POST', '/api/admin/settings/ai/test', {}, token)).data.error, 'ai_unavailable');
  const draft = { baseUrl: `${base}/v1`, model: 'draft-model', apiKey: 'dummy-draft-key', timeoutMs: 1000 };
  const tested = await api('POST', '/api/admin/settings/ai/test', draft, token);
  assert.deepEqual(tested, { status: 200, data: { ok: true, model: 'draft-model' } });
  assert.equal(requests.at(-1).authorization, 'Bearer dummy-draft-key');
  assert.equal((await api('GET', '/api/admin/settings', undefined, token)).data.ai.hasApiKey, false);
  assert.equal((await api('GET', '/api/admin/events', undefined, token)).data.items.length, 0);
  await api('PUT', '/api/admin/settings/ai', draft, token);
  assert.equal((await api('POST', '/api/admin/settings/ai/test', {}, token)).data.ok, true);
  assert.equal((await api('POST', '/api/admin/settings/ai/test', { apiKey: '' }, token)).data.ok, true);
  assert.equal((await api('POST', '/api/admin/settings/ai/test', { timeoutMs: 999 }, token)).status, 400);
  for (const route of ['failed', 'redirect', 'slow']) {
    const response = await api('POST', '/api/admin/settings/ai/test', { baseUrl: `${base}/${route}` }, token);
    assert.equal(response.status, 200);
    assert.equal(response.data.ok, false);
    assert.equal(response.data.error, 'ai_connection_failed');
    assert.ok(!JSON.stringify(response.data).includes('dummy-upstream-secret'));
  }
  assert.ok(!logs().includes('dummy-draft-key'));
});

test('Huawei exchange reads live endpoints and secrets and never returns upstream errors', async (t) => {
  if (!databaseOrSkip(t)) return;
  const { exchangeAuthorizationCode } = require('../src/huawei');
  const originalFetch = globalThis.fetch;
  const requests = [];
  let failWith = '';
  globalThis.fetch = async (endpoint, options) => {
    requests.push({ endpoint, options });
    if (failWith === 'network') throw new Error('dummy-network-secret');
    if (failWith === 'provider') return new Response(JSON.stringify({ error_description: 'dummy-provider-secret' }), { status: 400 });
    return new Response(JSON.stringify(endpoint.includes('token') ? { access_token: 'dummy-access' } : { sub: 'huawei-sub', display_name: '测试用户' }));
  };
  try {
    for (const suffix of ['a', 'b']) {
      appSettings.save('huawei', {
        clientId: `client-${suffix}`, clientSecret: `dummy-secret-${suffix}`,
        tokenUrl: `https://huawei.example.test/token-${suffix}`, userInfoUrl: `https://huawei.example.test/userinfo-${suffix}`,
      });
      assert.equal((await exchangeAuthorizationCode('dummy-code')).openId, 'huawei-sub');
      assert.equal(requests.at(-2).endpoint, `https://huawei.example.test/token-${suffix}`);
      assert.equal(requests.at(-2).options.body.get('client_secret'), `dummy-secret-${suffix}`);
      assert.equal(requests.at(-1).endpoint, `https://huawei.example.test/userinfo-${suffix}`);
    }
    for (const failure of ['network', 'provider']) {
      failWith = failure;
      await assert.rejects(exchangeAuthorizationCode('dummy-code'), (error) => error.status === 502 && !error.message.includes('dummy-'));
    }
    appSettings.save('huawei', { clientSecret: null });
    await assert.rejects(exchangeAuthorizationCode('dummy-code'), (error) => error.status === 501);
  } finally { globalThis.fetch = originalFetch; }
});
