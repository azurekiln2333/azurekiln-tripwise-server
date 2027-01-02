'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadApi, response } = require('./helpers/web-sandbox');

const adminSource = fs.readFileSync(path.resolve(__dirname, '../web/assets/admin-api.js'), 'utf8');
const healthy = () => response(200, { status: 'ok', service: 'tripwise', authMode: 'local' });
const admin = { id: 'u-admin', account: 'admin@example.com', nickname: '管理员', source: 'local', role: 'admin' };
const tokens = { access_token: 'admin-access', refresh_token: 'admin-refresh', expires_in: 120, user: admin };

/** 在 api.js 之后加载 admin-api.js，并记录每次请求的方法、路径、头与请求体。 */
async function loadAdmin({ href = 'https://trip.example.com/admin', body = {}, ...options } = {}) {
  const api = loadApi({
    href,
    ...options,
    fetchImpl: options.fetchImpl || ((url) => {
      if (url.endsWith('/api/health')) return healthy();
      return response(200, body);
    }),
  });
  vm.runInContext(adminSource, api.context, { filename: 'admin-api.js' });
  await api.TW.connect();
  const calls = () => api.requests
    .filter((request) => !String(request.url).endsWith('/api/health'))
    .map((request) => ({
      method: request.method,
      path: String(request.url).replace('https://trip.example.com', ''),
      auth: (request.headers || {}).Authorization || null,
      body: typeof request.body === 'string' ? JSON.parse(request.body) : request.body,
    }));
  api.calls = calls;
  return api;
}

/** 登录管理员，让后续管理请求带上 Bearer 令牌。 */
async function signedIn(options) {
  const api = await loadAdmin(options);
  api.context.fetch = async (url, request = {}) => {
    api.requests.push({ url, ...request });
    if (String(url).endsWith('/api/auth/login')) return response(200, tokens);
    if (String(url).endsWith('/api/health')) return healthy();
    return response(200, options && options.body !== undefined ? options.body : {});
  };
  await api.TW.login(admin.account, 'secret123');
  api.requests.length = 0;
  return api;
}

test('admin api exposes the documented surface and never leaks into api.js', async () => {
  const api = await loadAdmin();
  for (const surface of ['overview', 'users', 'trips', 'destinations', 'settings', 'events']) {
    assert.ok(api.TW.admin[surface], surface);
  }
  for (const method of ['list', 'create', 'update', 'remove']) assert.equal(typeof api.TW.admin.users[method], 'function', method);
  for (const method of ['list', 'get', 'create', 'update', 'remove']) assert.equal(typeof api.TW.admin.trips[method], 'function', method);
  for (const method of ['get', 'updateLoginMethods', 'updateSso', 'testSso', 'updateAi', 'testAi', 'updateHuawei', 'updateAccess', 'updateSessions', 'updateOta', 'testOta']) assert.equal(typeof api.TW.admin.settings[method], 'function', method);
  assert.equal('bootstrap' in api.TW.admin, false, 'the bootstrap-code client was removed');
  assert.equal(typeof api.TW.admin.events.list, 'function');
  assert.equal('sso' in api.TW, false, 'api.js no longer stores browser-side SSO entries');
});

test('user list sends query parameters, skips empty filters and carries the bearer token', async () => {
  const api = await signedIn({ body: { items: [], total: 0 } });
  await api.TW.admin.users.list({ q: 'a b', role: 'admin', status: 'all', page: 2, pageSize: '' });
  assert.deepEqual(api.calls().map((call) => [call.method, call.path]),
    [['GET', '/api/admin/users?q=a+b&role=admin&page=2']]);
  assert.equal(api.calls()[0].auth, 'Bearer admin-access');
});

test('user mutations use PUT/DELETE with encoded ids and JSON bodies', async () => {
  const api = await signedIn({ body: { user: { id: 'u 1' } } });
  await api.TW.admin.users.create({ account: 'a@example.com', nickname: '甲', password: 'secret1', role: 'admin', disabled: true });
  await api.TW.admin.users.update('u 1', { nickname: '乙', disabled: false, password: 'secret2' });
  await api.TW.admin.users.remove('u 1');
  const calls = api.calls();
  assert.deepEqual(calls.map((call) => [call.method, call.path]), [
    ['POST', '/api/admin/users'], ['PUT', '/api/admin/users/u%201'], ['DELETE', '/api/admin/users/u%201'],
  ]);
  assert.deepEqual(calls[0].body, { account: 'a@example.com', nickname: '甲', password: 'secret1', role: 'admin', disabled: true });
  assert.deepEqual(calls[1].body, { nickname: '乙', disabled: false, password: 'secret2' });
  assert.equal(calls[0].auth, 'Bearer admin-access');
  assert.equal(calls[2].auth, 'Bearer admin-access');
});

test('trip and destination clients hit the documented paths', async () => {
  const api = await signedIn({ body: { items: [], total: 0, trip: {}, destination: {} } });
  await api.TW.admin.trips.list({ q: '京都', status: 'upcoming', page: 1 });
  await api.TW.admin.trips.get('t 1');
  await api.TW.admin.trips.create({ userId: 'u-1', title: '京都', destination: '京都', startDate: '2026-01-01', endDate: '2026-01-02' });
  await api.TW.admin.trips.update('t 1', { userId: 'u-2', title: '京都 · 冬' });
  await api.TW.admin.destinations.list({ q: '古都', published: false });
  await api.TW.admin.destinations.create({ name: '岚山', region: '日本 · 京都', summary: '竹林', suggestedDays: 2, published: false });
  await api.TW.admin.destinations.update('a b', { published: true });
  const paths = api.calls().map((call) => call.method + ' ' + call.path);
  assert.deepEqual(paths, [
    'GET /api/admin/trips?q=%E4%BA%AC%E9%83%BD&status=upcoming&page=1',
    'GET /api/admin/trips/t%201',
    'POST /api/admin/trips',
    'PUT /api/admin/trips/t%201',
    'GET /api/admin/destinations?q=%E5%8F%A4%E9%83%BD&published=false',
    'POST /api/admin/destinations',
    'PUT /api/admin/destinations/a%20b',
  ]);
});

test('settings and events clients use the settings and cursor endpoints', async () => {
  const api = await signedIn({ body: { items: [] } });
  await api.TW.admin.settings.get();
  await api.TW.admin.settings.updateLoginMethods({ password: false, register: false, huawei: false });
  await api.TW.admin.settings.updateSso({ enabled: true, allowedEmailDomains: ['example.com'] });
  await api.TW.admin.settings.testSso();
  await api.TW.admin.events.list({ limit: 50, before: '2026-12-04T00:00:00.000Z' });
  await api.TW.admin.events.list({ limit: 20 });
  assert.deepEqual(api.calls().map((call) => call.method + ' ' + call.path), [
    'GET /api/admin/settings',
    'PUT /api/admin/settings/login-methods',
    'PUT /api/admin/settings/sso',
    'POST /api/admin/settings/sso/test',
    'GET /api/admin/events?limit=50&before=2026-12-04T00%3A00%3A00.000Z',
    'GET /api/admin/events?limit=20',
  ]);
  assert.deepEqual(api.calls()[2].body, { enabled: true, allowedEmailDomains: ['example.com'] });
});

test('app settings clients preserve draft and secret request bodies', async () => {
  const api = await signedIn();
  const ai = { baseUrl: 'https://llm.example.test/v1', model: 'test-model', timeoutMs: 30000, apiKey: 'dummy-api-key' };
  const huawei = { clientId: 'test-client', clientSecret: 'dummy-client-secret', tokenUrl: 'https://huawei.example.test/token', userInfoUrl: 'https://huawei.example.test/userinfo' };
  const access = { corsOrigins: ['https://front.example.test'], webApiOrigins: ['https://api.example.test'], webImageOrigins: ['https://img.example.test'] };
  const sessions = { accessTokenTtl: 3600, refreshTokenTtl: 86400 };
  const ota = { ctripEnabled: true, ctripAllianceId: '1001', ctripSiteId: '2002', rail12306Enabled: true, imageOrigins: ['https://dimg04.c-ctrip.com'] };
  await api.TW.admin.settings.updateAi(ai);
  await api.TW.admin.settings.updateAi({ apiKey: '' });
  await api.TW.admin.settings.updateAi({ apiKey: null });
  await api.TW.admin.settings.testAi(ai);
  await api.TW.admin.settings.testAi();
  await api.TW.admin.settings.updateHuawei(huawei);
  await api.TW.admin.settings.updateHuawei({ clientSecret: null });
  await api.TW.admin.settings.updateAccess(access);
  await api.TW.admin.settings.updateSessions(sessions);
  await api.TW.admin.settings.updateOta(ota);
  await api.TW.admin.settings.testOta({ channel: 'rail12306' });
  assert.deepEqual(api.calls().map((call) => [call.method, call.path, call.body]), [
    ['PUT', '/api/admin/settings/ai', ai],
    ['PUT', '/api/admin/settings/ai', { apiKey: '' }],
    ['PUT', '/api/admin/settings/ai', { apiKey: null }],
    ['POST', '/api/admin/settings/ai/test', ai],
    ['POST', '/api/admin/settings/ai/test', {}],
    ['PUT', '/api/admin/settings/huawei', huawei],
    ['PUT', '/api/admin/settings/huawei', { clientSecret: null }],
    ['PUT', '/api/admin/settings/access', access],
    ['PUT', '/api/admin/settings/sessions', sessions],
    ['PUT', '/api/admin/settings/ota', ota],
    ['POST', '/api/admin/settings/ota/test', { channel: 'rail12306' }],
  ]);
  assert.ok(api.calls().every((call) => call.auth === 'Bearer admin-access'), 'use shared authenticated requests');
});

test('a 403 from the admin api keeps the server message and status', async () => {
  const api = await signedIn();
  api.context.fetch = async () => response(403, { error: 'forbidden', error_description: '需要管理员权限' });
  await assert.rejects(api.TW.admin.overview, { status: 403, code: 'forbidden', message: '需要管理员权限' });
});

test('settings errors retain safe field feedback through the shared api client', async () => {
  const api = await signedIn();
  api.context.fetch = async () => response(400, {
    error: 'invalid_request', error_description: '请修正跨域设置',
    fields: { corsOrigins: '第 2 行不是纯 origin', webApiOrigins: '最多 50 条', ignored: { internal: true } },
  });
  await assert.rejects(() => api.TW.admin.settings.updateAccess({ corsOrigins: [], webApiOrigins: [] }), (error) => {
    assert.equal(error.status, 400);
    assert.equal(error.code, 'invalid_request');
    assert.equal(error.message, '请修正跨域设置');
    assert.deepEqual(JSON.parse(JSON.stringify(error.fields)), { corsOrigins: '第 2 行不是纯 origin', webApiOrigins: '最多 50 条' });
    return true;
  });
});

test('demo mode adapts the browser snapshot into admin shapes', async () => {
  const api = await loadAdmin({ href: 'https://trip.example.com/admin?demo=1', fetchImpl: () => healthy() });
  assert.equal(api.TW.conn().mode, 'demo');
  await api.TW.login('13800138000', 'tripwise');
  const users = await api.TW.admin.users.list({ pageSize: 20 });
  assert.equal(users.total, 1);
  assert.equal(users.items[0].tripCount, 4);
  assert.equal(users.items[0].role, 'admin');
  assert.equal(users.items[0].source, 'local');
  const trips = await api.TW.admin.trips.list({ pageSize: 20 });
  assert.equal(trips.total, 4);
  assert.equal(trips.items[0].owner.nickname, '林夏');
  assert.equal(trips.items[0].counts.activities >= 1, true);
  assert.equal(typeof trips.items[0].counts.members, 'number');
  const active = await api.TW.admin.trips.list({ status: 'past' });
  assert.ok(active.total >= 1);
  const drafts = await api.TW.admin.destinations.list({ published: 'false' });
  assert.equal(drafts.total, 0);
  const overview = await api.TW.admin.overview();
  assert.equal(overview.counts.trips, 4);
  assert.ok(overview.recentTrips.length <= 5);
});

test('demo mode rejects settings and events instead of faking success', async () => {
  const api = await loadAdmin({ href: 'https://trip.example.com/admin?demo=1' });
  await api.TW.login('13800138000', 'tripwise');
  const cases = [['settings.get', api.TW.admin.settings.get], ['settings.updateLoginMethods', () => api.TW.admin.settings.updateLoginMethods({ password: true, register: true, huawei: false })],
    ['settings.updateSso', () => api.TW.admin.settings.updateSso({ enabled: true })],
    ['settings.testSso', api.TW.admin.settings.testSso],
    ['settings.updateAi', () => api.TW.admin.settings.updateAi({ model: 'test-model' })],
    ['settings.testAi', api.TW.admin.settings.testAi],
    ['settings.updateHuawei', () => api.TW.admin.settings.updateHuawei({ clientId: 'test-client' })],
    ['settings.updateAccess', () => api.TW.admin.settings.updateAccess({ corsOrigins: [], webApiOrigins: [], webImageOrigins: [] })],
    ['settings.updateSessions', () => api.TW.admin.settings.updateSessions({ accessTokenTtl: 7200, refreshTokenTtl: 2592000 })],
    ['settings.updateOta', () => api.TW.admin.settings.updateOta({ ctripEnabled: false })],
    ['settings.testOta', api.TW.admin.settings.testOta],
    ['events.list', () => api.TW.admin.events.list({ limit: 50 })]];
  for (const [name, call] of cases) {
    const pending = call();
    assert.equal(typeof pending.then, 'function', name + ' rejects instead of throwing');
    await assert.rejects(async () => pending, { code: 'demo_unsupported', status: 0, message: '离线演示不支持此项设置' });
  }
});

test('demo mode writes go through the shared demo store', async () => {
  const api = await loadAdmin({ href: 'https://trip.example.com/admin?demo=1' });
  await api.TW.login('13800138000', 'tripwise');
  const created = await api.TW.admin.users.create({ account: 'new@example.com', nickname: '新用户', password: 'secret1' });
  assert.equal(created.user.account, 'new@example.com');
  const list = await api.TW.admin.users.list({ q: '新用户' });
  assert.equal(list.total, 1);
  await api.TW.admin.users.update(created.user.id, { nickname: '改名', account: 'new@example.com', disabled: true });
  const relisted = await api.TW.admin.users.list({ status: 'disabled' });
  assert.deepEqual(JSON.parse(JSON.stringify(relisted.items.map((user) => user.nickname))), ['改名']);
  await api.TW.admin.users.remove(created.user.id);
  assert.equal((await api.TW.admin.users.list()).total, 1);
});

test('demo mode filters destinations by a boolean or string published flag', async () => {
  const api = await loadAdmin({ href: 'https://trip.example.com/admin?demo=1' });
  await api.TW.login('13800138000', 'tripwise');
  const first = (await api.TW.admin.destinations.list({ pageSize: 100 })).items[0];
  await api.TW.admin.destinations.update(first.id, { published: false });
  const total = (await api.TW.admin.destinations.list({ pageSize: 100 })).total;
  assert.equal(total, 6);
  for (const flag of [false, 'false']) {
    const drafts = (await api.TW.admin.destinations.list({ published: flag, pageSize: 100 })).items;
    assert.deepEqual(JSON.parse(JSON.stringify(drafts.map((item) => item.id))), [first.id], 'published=' + JSON.stringify(flag));
  }
  for (const flag of [true, 'true']) {
    const published = (await api.TW.admin.destinations.list({ published: flag, pageSize: 100 })).items;
    assert.equal(published.length, total - 1, 'published=' + JSON.stringify(flag));
    assert.equal(published.some((item) => item.id === first.id), false);
  }
  const all = (await api.TW.admin.destinations.list({ published: 'all', pageSize: 100 })).items;
  assert.equal(all.length, total, 'all 不过滤');
});

test('demo trip details include the owner like the real admin endpoint', async () => {
  const api = await loadAdmin({ href: 'https://trip.example.com/admin?demo=1' });
  await api.TW.login('13800138000', 'tripwise');
  const listed = await api.TW.admin.trips.list({ pageSize: 1 });
  const summary = listed.items[0];
  const { trip } = await api.TW.admin.trips.get(summary.id);
  assert.equal(trip.id, summary.id);
  assert.ok(trip.owner, '详情必须带归属');
  assert.equal(trip.owner.id, summary.owner.id);
  assert.equal(trip.owner.nickname, summary.owner.nickname);
  assert.equal(trip.owner.account, summary.owner.account);
});

test('demo partial updates keep untouched trip and user fields', async () => {
  const api = await loadAdmin({ href: 'https://trip.example.com/admin?demo=1' });
  await api.TW.login('13800138000', 'tripwise');
  const listed = (await api.TW.admin.trips.list({ status: 'past', pageSize: 100 })).items[0];
  const before = (await api.TW.admin.trips.get(listed.id)).trip;
  assert.ok(before.activities.length > 0);
  assert.ok(before.note);
  const after = (await api.TW.admin.trips.update(listed.id, { title: '只改标题' })).trip;
  assert.equal(after.title, '只改标题');
  assert.equal(after.note, before.note);
  assert.equal(after.destination, before.destination);
  assert.equal(after.startDate, before.startDate);
  assert.equal(after.endDate, before.endDate);
  assert.equal(after.activities.length, before.activities.length);
  assert.equal(after.owner.id, before.owner.id, '不传 userId 时归属不变');
  const users = (await api.TW.admin.users.list({ pageSize: 100 })).items;
  const owner = users[0];
  const updated = (await api.TW.admin.users.update(owner.id, { nickname: '改名' })).user;
  assert.equal(updated.nickname, '改名');
  assert.equal(updated.account, owner.account, '不传 account 时账号不变');
  assert.equal(updated.role, owner.role);
  assert.equal(updated.tripCount, owner.tripCount);
  await assert.rejects(async () => api.TW.admin.trips.update('missing-trip', { title: 'x' }), { status: 404, code: 'not_found' });
  await assert.rejects(async () => api.TW.admin.users.update('missing-user', { nickname: 'x' }), { status: 404, code: 'not_found' });
});

test('demo user writes keep roles and make password and account changes real', async () => {
  const api = await loadAdmin({ href: 'https://trip.example.com/admin?demo=1' });
  await api.TW.login('13800138000', 'tripwise');
  const created = await api.TW.admin.users.create({ account: 'member@example.com', nickname: '成员', password: 'secret1', role: 'user' });
  assert.equal(created.user.role, 'user', '创建时 role: user 不能被当成管理员');
  const admin = await api.TW.admin.users.create({ account: 'admin2@example.com', nickname: '管理员二', password: 'secret1', role: 'admin' });
  assert.equal(admin.user.role, 'admin');
  const promoted = await api.TW.admin.users.update(created.user.id, { role: 'admin' });
  assert.equal(promoted.user.role, 'admin');
  assert.equal(promoted.user.nickname, '成员', '不传昵称时保持原值');
  await api.TW.admin.users.update(created.user.id, { role: 'user', password: 'secret2' });
  await assert.rejects(async () => api.TW.login('member@example.com', 'secret1'), { status: 401 }, '旧密码必须失效');
  const me = await api.TW.login('member@example.com', 'secret2');
  assert.equal(me.id, created.user.id, '新密码可以登录且是同一账号');
  await api.TW.login('13800138000', 'tripwise');
  await api.TW.admin.users.update(created.user.id, { account: 'renamed@example.com' });
  await api.TW.logout();
  await assert.rejects(async () => api.TW.login('member@example.com', 'secret2'), { status: 401 }, '改账号后旧账号不能登录');
  const renamed = await api.TW.login('renamed@example.com', 'secret2');
  assert.equal(renamed.id, created.user.id, '改账号保留同一用户');
});

async function demoRenameFixture() {
  const api = await loadAdmin({ href: 'https://trip.example.com/admin?demo=1' });
  await api.TW.login('13800138000', 'tripwise');
  const created = await api.TW.admin.users.create({
    account: 'member@example.com', nickname: '会话成员', password: 'secret1', role: 'user',
  });
  const sessions = [];
  for (let i = 0; i < 2; i += 1) {
    await api.TW.login('member@example.com', 'secret1');
    sessions.push(api.TW.session());
  }
  await api.TW.login('13800138000', 'tripwise');
  return { api, user: created.user, sessions, adminSession: api.TW.session() };
}

for (const kind of ['access_token', 'refresh_token']) {
  test('demo account rename revokes every old ' + kind + ' through the real adapter', async () => {
    const { api, user, sessions, adminSession } = await demoRenameFixture();
    const updated = (await api.TW.admin.users.update(user.id, { account: ' RENAMED@EXAMPLE.COM ' })).user;
    assert.equal(updated.account, 'renamed@example.com');
    for (const key of ['id', 'nickname', 'role', 'disabled']) assert.equal(updated[key], user[key]);
    assert.equal((await api.TW.me()).id, adminSession.user.id);
    assert.equal(api.TW.session().access_token, adminSession.access_token);
    for (const session of sessions) {
      assert.equal((await api.TW.post('/api/introspect', { token: session[kind] })).active, false);
    }
    // 新客户端读取已保存的 demo 数据，并恢复改名前真正签发的会话。
    const restored = await loadAdmin({ href: 'https://trip.example.com/?demo=1',
      storage: { ...api.localStorage.snapshot(), 'tw.session.demo': JSON.stringify(sessions[0]) } });
    if (kind === 'access_token') {
      const lost = [];
      restored.TW.onAuthLost((error) => lost.push(error.code));
      await assert.rejects(() => restored.TW.me(), { status: 401, code: 'session_expired' });
      assert.equal(restored.TW.session(), null);
      assert.deepEqual(lost, ['session_expired']);
    } else {
      await assert.rejects(() => restored.TW.post('/api/auth/refresh', { refresh_token: sessions[0].refresh_token }),
        { status: 401, code: 'invalid_grant' });
    }
    await assert.rejects(() => api.TW.login('member@example.com', 'secret1'), { status: 401, code: 'invalid_grant' });
    assert.equal((await api.TW.login('renamed@example.com', 'secret1')).id, user.id);
    assert.equal((await api.TW.me()).account, 'renamed@example.com');
  });
}

for (const [label, body, active] of [
  ['nickname only', { nickname: '保留会话' }, true],
  ['same normalized account', { account: ' MEMBER@EXAMPLE.COM ' }, true],
  ['password reset', { password: 'secret2' }, false],
  ['disabled account', { disabled: true }, false],
]) {
  test('demo ' + label + ' preserves its established session behavior', async () => {
    const { api, user, sessions, adminSession } = await demoRenameFixture();
    await api.TW.admin.users.update(user.id, body);
    for (const kind of ['access_token', 'refresh_token']) {
      assert.equal((await api.TW.post('/api/introspect', { token: sessions[0][kind] })).active, active);
    }
    assert.equal((await api.TW.me()).id, adminSession.user.id);
    const stored = await loadAdmin({ href: 'https://trip.example.com/?demo=1',
      storage: { ...api.localStorage.snapshot(), 'tw.session.demo': JSON.stringify(sessions[0]) } });
    assert.equal((await stored.TW.introspect()).active, active);
  });
}

for (const kind of ['access_token', 'refresh_token']) {
  test('an already open demo client observes renamed ' + kind + ' revocation', async () => {
    const { api: member, user } = await demoRenameFixture();
    await member.TW.login('member@example.com', 'secret1');
    const old = member.TW.session();
    const manager = await loadAdmin({ href: 'https://trip.example.com/admin?demo=1',
      storage: member.localStorage.snapshot() });
    // 两个真实 adapter VM 共用同一 localStorage；各自保留已有的模块内 demo 缓存。
    for (const method of ['getItem', 'setItem', 'removeItem']) {
      manager.localStorage[method] = member.localStorage[method];
    }
    await manager.TW.login('13800138000', 'tripwise');
    const adminSession = manager.TW.session();
    await manager.TW.admin.users.update(user.id, { account: 'renamed@example.com' });
    assert.equal((await member.TW.post('/api/introspect', { token: old[kind] })).active, false);
    const saved = JSON.parse(member.localStorage.getItem('tw.demo.db.v1'));
    assert.equal(saved.users.find((item) => item.id === user.id).account, 'renamed@example.com');
    assert.equal(Boolean(saved.tokens[old.access_token]), false);
    assert.equal(Boolean(saved.tokens[old.refresh_token]), false);
    assert.equal((await manager.TW.post('/api/introspect', { token: adminSession.access_token })).active, true);
  });
}

test('rejected duplicate demo rename preserves the account and issued credentials', async () => {
  const { api, user, sessions } = await demoRenameFixture();
  await assert.rejects(async () => api.TW.admin.users.update(user.id, { account: '13800138000' }), /该账号已存在/);
  assert.equal((await api.TW.admin.users.list({ q: 'member@example.com' })).items[0].id, user.id);
  for (const kind of ['access_token', 'refresh_token']) {
    assert.equal((await api.TW.post('/api/introspect', { token: sessions[0][kind] })).active, true);
  }
});

test('demo destination writes keep drafts, custom ids and daily plan', async () => {
  const api = await loadAdmin({ href: 'https://trip.example.com/admin?demo=1' });
  await api.TW.login('13800138000', 'tripwise');
  const created = await api.TW.admin.destinations.create({
    id: 'custom-place', name: '自定义目的地', region: '中国 · 测试', summary: '测试介绍', suggestedDays: 2,
    tags: ['测试', '草稿'], highlights: ['亮点一', '亮点二'], dailyPlan: [['上午', '下午'], ['返程']],
  });
  assert.equal(created.destination.id, 'custom-place', '自定义 id 新增时生效');
  assert.equal(created.destination.published, false, '默认保存为草稿');
  assert.deepEqual(JSON.parse(JSON.stringify(created.destination.highlights)), ['亮点一', '亮点二']);
  assert.deepEqual(JSON.parse(JSON.stringify(created.destination.dailyPlan)), [['上午', '下午'], ['返程']], '每日安排不被丢弃');
  const drafts = await api.TW.admin.destinations.list({ published: false, pageSize: 100 });
  assert.ok(drafts.items.some((item) => item.id === 'custom-place'));
  const updated = await api.TW.admin.destinations.update('custom-place', { published: true });
  assert.equal(updated.destination.published, true);
  assert.equal(updated.destination.summary, '测试介绍', '未改字段保持原值');
  assert.deepEqual(JSON.parse(JSON.stringify(updated.destination.dailyPlan)), [['上午', '下午'], ['返程']], '未改字段保持原值');
  assert.equal((await api.TW.admin.destinations.list({ published: false, pageSize: 100 })).items.some((item) => item.id === 'custom-place'), false);
  await assert.rejects(async () => api.TW.admin.destinations.create({ id: 'bad id!', name: '错误', region: 'x', summary: 'y', suggestedDays: 1 }), /目的地 id/);
});

test('demo trip writes keep notes, days and ownership on partial updates', async () => {
  const api = await loadAdmin({ href: 'https://trip.example.com/admin?demo=1' });
  await api.TW.login('13800138000', 'tripwise');
  const users = (await api.TW.admin.users.list({ pageSize: 100 })).items;
  const other = await api.TW.admin.users.create({ account: 'owner2@example.com', nickname: '新归属', password: 'secret1' });
  const created = await api.TW.admin.trips.create({ userId: users[0].id, title: '新行程', destination: '京都', startDate: '2026-12-20', endDate: '2026-12-22', note: '带备注', budget: 1000 });
  assert.equal(created.trip.note, '带备注');
  assert.equal(created.trip.owner.id, users[0].id);
  const moved = await api.TW.admin.trips.update(created.trip.id, { userId: other.user.id });
  assert.equal(moved.trip.owner.id, other.user.id, '转移归属');
  assert.equal(moved.trip.title, '新行程', '未改字段保持');
  assert.equal(moved.trip.note, '带备注');
  assert.equal(moved.trip.budget, 1000);
  const owned = await api.TW.admin.trips.list({ userId: other.user.id, pageSize: 100 });
  assert.ok(owned.items.some((item) => item.id === created.trip.id), '新归属用户能查到该行程');
});

/** 仅在 vm 中暴露视图；最小 DOM 记录局部替换，避免把测试入口发布到页面。 */
function adminViews() {
  const api = loadApi({ href: 'https://trip.example.com/admin' });
  const elements = new Map();
  const listeners = new Map();
  const element = (id, value = '') => {
    if (elements.has(id)) return elements.get(id);
    const node = { id, value, checked: false, hidden: false, disabled: false, textContent: '', innerHTML: '', outerHTML: '',
      attrs: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {} },
      setAttribute(name, val) { this.attrs[name] = val; }, removeAttribute(name) { delete this.attrs[name]; },
      focus() { this.focused = true; }, closest() { return null; }, addEventListener() {} };
    elements.set(id, node);
    return node;
  };
  for (const id of ['admin-dialog', 'admin-auth', 'admin-boot', 'admin-shell', 'admin-me', 'admin-toast']) element(id);
  api.context.document = {
    querySelector(selector) { return selector.startsWith('#') ? elements.get(selector.slice(1)) || null : null; },
    querySelectorAll() { return []; },
    addEventListener(name, handler) { listeners.set(name, handler); },
  };
  api.context.addEventListener = () => {};
  // 不等待 toast 动画，测试仍检查其文本。
  api.context.setTimeout = () => 0;
  api.context.clearTimeout = () => {};
  const source = fs.readFileSync(path.resolve(__dirname, '../web/assets/admin.js'), 'utf8').replace(/\r\n/g, '\n');
  const marker = "  document.addEventListener('DOMContentLoaded', () => { show('boot'); applyTheme(TW.store.get('tw.theme')); boot(); });";
  assert.equal(source.split(marker).length, 2, 'admin startup marker stays unique');
  vm.runInContext(source.replace(marker,
    '  window.adminViews = { S, settingsHTML, appSettingsHTML, aiDraftFrom, huaweiDraftFrom, accessDraftFrom, sessionsDraftFrom, otaDraftFrom, collectAppSettings, settingsError, saveAppSettings, testAi, testOta, readSsoAdmins, boot, submitLogin, ssoPanelHTML, collectSso, ssoPayload };'), api.context);
  const v = api.context.adminViews;
  v.S.phase = 'ready'; v.S.view = 'settings'; v.S.seq = 1;
  v.S.settings = {
    loginMethods: { password: true, register: true, huawei: false },
    effectiveMethods: { password: true, register: true, huawei: false, sso: false },
    sso: { configured: false }, ai: { configured: true, hasApiKey: true }, huawei: { configured: true, hasClientSecret: true }, access: {}, sessions: {}, ota: {},
  };
  v.S.loginDraft = { ...v.S.settings.loginMethods };
  v.S.ssoDraft = { providerName: '', issuer: '', clientId: '', clientSecret: '', scope: 'openid profile email' };
  v.S.aiDraft = v.aiDraftFrom(v.S.settings.ai);
  v.S.huaweiDraft = v.huaweiDraftFrom(v.S.settings.huawei);
  v.S.accessDraft = v.accessDraftFrom({});
  v.S.sessionsDraft = v.sessionsDraftFrom({});
  v.S.otaDraft = v.otaDraftFrom({});
  for (const [id, value] of Object.entries({ 'ai-base-url': 'https://llm.example.test/v1', 'ai-model': 'test-model', 'ai-timeout': '60000',
    'ai-api-key': '', 'huawei-client-id': 'test-client', 'huawei-client-secret': '',
    'huawei-token-url': 'https://huawei.example.test/token', 'huawei-userinfo-url': 'https://huawei.example.test/userinfo',
    'access-cors-origins': '', 'access-web-api-origins': '', 'access-web-image-origins': '',
    'sessions-access-ttl': '7200', 'sessions-refresh-ttl': '2592000',
    'ota-ctrip-alliance-id': '', 'ota-ctrip-site-id': '', 'ota-ctrip-api-base-url': 'https://openservice.ctrip.com',
    'ota-ctrip-api-key': '', 'ota-ctrip-api-secret': '',
    'ota-fliggy-app-key': '', 'ota-fliggy-adzone-id': '', 'ota-fliggy-api-base-url': 'https://eco.taobao.com/router/rest',
    'ota-fliggy-app-secret': '', 'ota-image-origins': '', 'ota-disclaimer-text': '价格及房态以官方平台实时页面为准', 'ota-disclaimer-version': 'v1' })) {
    element(id, value); element(id + '-error');
  }
  for (const group of ['ai', 'huawei', 'access', 'sessions', 'ota']) { element(group + '-error'); element('settings-' + group); }
  return { ...v, api, element, listeners };
}

test('admin settings render the specified panel order and never refill secret inputs', () => {
  const { S, settingsHTML } = adminViews();
  S.aiDraft.apiKey = 'dummy-must-not-render';
  S.huaweiDraft.clientSecret = 'dummy-secret-must-not-render';
  S.aiDraft.model = '<img src=x>';
  const html = settingsHTML();
  const titles = ['SSO 提供方', '登录方式', '只保留 SSO 登录', 'AI 行程助手', '华为账号', '跨域与连接', '登录会话', 'OTA 渠道与比价'];
  const positions = titles.map((title) => html.indexOf('<h2>' + title + '</h2>'));
  assert.ok(positions.every((position, index) => position >= 0 && (!index || position > positions[index - 1])));
  for (const id of ['ai-api-key', 'huawei-client-secret']) {
    assert.match(html, new RegExp('type="password" value="" id="' + id + '"'));
  }
  assert.match(html, /已保存，留空不修改/);
  assert.match(html, /<details class="admin-details"><summary>高级地址/);
  assert.match(html, /当前约 2 小时/);
  assert.match(html, /当前约 30 天/);
  assert.match(html, /&lt;img src=x&gt;/);
  assert.doesNotMatch(html, /dummy-must-not-render|dummy-secret-must-not-render|网关认证|本地认证|ADMIN_ACCOUNTS/);
});

test('settings forms keep, replace and explicitly clear secrets without storing their text in drafts', () => {
  const { S, collectAppSettings, element } = adminViews();
  for (const [group, key, id] of [['ai', 'apiKey', 'ai-api-key'], ['huawei', 'clientSecret', 'huawei-client-secret']]) {
    assert.equal(key in collectAppSettings(group).body, false);
    element(group + '-clear-secret').checked = true;
    assert.equal(collectAppSettings(group).body[key], null);
    element(id).value = 'dummy-replacement';
    const form = collectAppSettings(group);
    assert.equal(form.body[key], 'dummy-replacement');
    assert.deepEqual(Object.keys(form.errors), []);
    assert.equal(key in S[group + 'Draft'], false);
  }
});

test('origin and session forms normalize valid values and reject field-level invalid input', () => {
  const { collectAppSettings, element } = adminViews();
  element('access-cors-origins').value = 'https://front.example.test/\n https://front.example.test\nhttp://localhost:17652';
  element('access-web-image-origins').value = 'https://dimg04.c-ctrip.com/\nhttps://dimg04.c-ctrip.com';
  const access = collectAppSettings('access');
  assert.deepEqual(JSON.parse(JSON.stringify(access.body)), {
    corsOrigins: ['https://front.example.test', 'http://localhost:17652'],
    webApiOrigins: [],
    webImageOrigins: ['https://dimg04.c-ctrip.com'],
  });
  assert.deepEqual(Object.keys(access.errors), []);
  for (const invalid of ['https://front.example.test/path', 'https://user:dummy@example.test', 'https://*.example.test', 'https://api.example.test?x=1', 'ftp://api.example.test']) {
    element('access-web-api-origins').value = invalid;
    assert.match(collectAppSettings('access').errors.webApiOrigins, /第 1 行/);
    element('access-web-image-origins').value = invalid;
    assert.match(collectAppSettings('access').errors.webImageOrigins, /第 1 行/);
  }
  element('access-cors-origins').value = Array.from({ length: 51 }, (_, n) => 'https://host' + n + '.example.test').join('\n');
  assert.match(collectAppSettings('access').errors.corsOrigins, /50/);
  assert.deepEqual(JSON.parse(JSON.stringify(collectAppSettings('sessions').body)), { accessTokenTtl: 7200, refreshTokenTtl: 2592000 });
  element('sessions-access-ttl').value = '299';
  assert.ok(collectAppSettings('sessions').errors.accessTokenTtl);
  element('sessions-access-ttl').value = '86400';
  element('sessions-refresh-ttl').value = '3600';
  assert.match(collectAppSettings('sessions').errors.refreshTokenTtl, /不得短于/);
  element('ai-timeout').value = '120001';
  assert.ok(collectAppSettings('ai').errors.timeoutMs);
  element('huawei-token-url').value = 'http://huawei.example.test/token';
  assert.ok(collectAppSettings('huawei').errors.tokenUrl);
});

test('saving one settings panel preserves other inputs and server field errors target their controls', async () => {
  const { S, api, element, saveAppSettings, settingsError } = adminViews();
  element('huawei-client-secret').value = 'dummy-unsaved-huawei';
  element('admin-main', '');
  element('admin-main').innerHTML = 'untouched main';
  api.TW.admin = { settings: { updateAi: async (body) => ({ ai: { ...body, hasApiKey: true, configured: true } }) } };
  await saveAppSettings('ai');
  assert.equal(element('huawei-client-secret').value, 'dummy-unsaved-huawei');
  assert.equal(element('admin-main').innerHTML, 'untouched main');
  assert.match(element('settings-ai').outerHTML, /AI 行程助手/);
  assert.equal(S.aiDraft.secretSaved, true);
  settingsError('access', { 'access.corsOrigins': '来源无效' }, '请修正来源');
  assert.equal(element('access-cors-origins').attrs['aria-invalid'], 'true');
  assert.equal(element('access-cors-origins-error').textContent, '来源无效');
  assert.equal(element('access-cors-origins').focused, true);
  assert.equal(element('access-error').textContent, '请修正来源');
  settingsError('access', {});
  assert.equal(element('access-cors-origins').attrs['aria-invalid'], undefined);
  assert.equal(element('access-error').hidden, true);
});

test('AI test checks the ok flag, escapes result text and does not replace inputs', async () => {
  const { api, element, testAi } = adminViews();
  const result = element('ai-test-result');
  element('ai-api-key').value = 'dummy-draft-key';
  let draft;
  api.TW.admin = { settings: { testAi: async (body) => { draft = body; return { ok: false, error_description: '<bad-provider>' }; } } };
  await testAi();
  assert.equal(draft.apiKey, 'dummy-draft-key');
  assert.match(result.innerHTML, /连接失败：&lt;bad-provider&gt;/);
  assert.equal(element('ai-api-key').value, 'dummy-draft-key');
  api.TW.admin.settings.testAi = async () => ({ ok: true, model: 'test-model' });
  await testAi();
  assert.match(result.innerHTML, /连接成功：test-model/);
});

test('the login card points to the initial admin in the startup log and non-admins are forbidden', async () => {
  const { S, api, element, boot, submitLogin } = adminViews();
  api.TW.connect = async () => ({ mode: 'remote' });
  api.TW.finishSsoReturn = async () => null;
  api.TW.authConfig = async () => ({ methods: { password: true } });
  api.TW.session = () => null;
  await boot();
  assert.equal(S.phase, 'login');
  assert.match(element('admin-auth').innerHTML, /初始管理员账号和密码打印在服务启动日志里/);
  assert.doesNotMatch(element('admin-auth').innerHTML, /初始化码/);

  element('admin-acc', 'first@example.test');
  element('admin-pw', 'dummy-password');
  api.TW.login = async () => ({});
  api.TW.me = async () => ({ id: 'first-user', nickname: '<first-user>', role: 'user' });
  await submitLogin();
  assert.equal(S.phase, 'forbidden');
  assert.match(element('admin-auth').innerHTML, /当前账号没有管理员权限/);
  assert.match(element('admin-auth').innerHTML, /&lt;first-user&gt;/);
});

test('background SSO admin statistics update only their guide and ignore stale responses', async () => {
  const { S, api, element, readSsoAdmins } = adminViews();
  const guide = element('settings-sso-guide');
  element('ai-api-key').value = 'dummy-unsaved-key';
  api.TW.admin = { users: { list: async () => ({ items: [{ source: 'sso', disabled: false }] }) } };
  await readSsoAdmins(S.seq);
  assert.match(guide.outerHTML, /已有 1 个/);
  assert.equal(element('ai-api-key').value, 'dummy-unsaved-key');
  guide.outerHTML = 'unchanged';
  await readSsoAdmins(S.seq - 1);
  assert.equal(guide.outerHTML, 'unchanged');
});

test('custom SSO callback becomes editable in place, keeps unsaved inputs and can be cleared again', () => {
  const { S, element, listeners, ssoPanelHTML, collectSso, ssoPayload } = adminViews();
  S.settings.callbackUrl = 'http://localhost/api/auth/oidc/callback';
  S.ssoDraft = { ...S.ssoDraft, enabled: false, autoCreateUsers: true, callbackUrl: '', customCallback: false };
  // 自动生成的地址只读，并提示 localhost 需要设置对外地址。
  assert.match(ssoPanelHTML(), /id="sso-callback"[^>]*" readonly/);
  assert.match(ssoPanelHTML(), /PUBLIC_URL=https:\/\/你的域名/);
  for (const id of ['sso-client-secret', 'sso-scope', 'sso-domains', 'sso-admin-subjects', 'sso-admin-emails']) element(id, '');
  element('sso-name', '公司 SSO');
  element('sso-client-id', 'tripwise');
  element('sso-issuer', 'https://login.example.test');
  const input = element('sso-callback', S.settings.callbackUrl);
  const hint = element('sso-callback-hint');
  const panel = element('settings-sso');
  panel.outerHTML = 'untouched panel';
  const box = element('sso-custom-callback');

  box.checked = true;
  listeners.get('change')({ target: box });
  assert.equal(input.readOnly, false, 'checking custom callback must make the input editable');
  assert.equal(panel.outerHTML, 'untouched panel', 'toggling must not re-render the panel');
  assert.equal(element('sso-issuer').value, 'https://login.example.test');
  assert.doesNotMatch(hint.textContent, /PUBLIC_URL/);
  input.value = 'https://trip.example.com/api/auth/oidc/callback';
  const custom = collectSso();
  assert.deepEqual(Object.keys(custom.errors), []);
  assert.equal(ssoPayload(custom.value).callbackUrl, 'https://trip.example.com/api/auth/oidc/callback');
  assert.doesNotMatch(ssoPanelHTML(), /id="sso-callback"[^>]*" readonly/);

  box.checked = false;
  listeners.get('change')({ target: box });
  assert.equal(input.readOnly, true);
  assert.equal(input.value, S.settings.callbackUrl);
  // 取消自定义必须提交空值，否则服务端保留旧的自定义地址。
  assert.equal(ssoPayload(collectSso().value).callbackUrl, '');
});

test('the admin client stays dependency free and parses as a single IIFE', () => {
  assert.match(adminSource, /^\/\* 行程有谱 · 管理 API 客户端/);
  assert.equal(adminSource.includes('require('), false);
  assert.equal(adminSource.includes('import '), false);
});

function rejectDemoDatabaseWrites(api) {
  const key = 'tw.demo.db.v1';
  const persisted = api.localStorage.getItem(key);
  const setItem = api.localStorage.setItem;
  let failures = 0;
  assert.ok(persisted, 'the demo database was persisted before the write failure');
  // 只拒绝初始化后的演示库写入，读取仍返回真实旧值，会话存储继续正常工作。
  api.localStorage.setItem = (name, value) => {
    if (name === key) { failures++; throw new Error('demo database write rejected'); }
    return setItem(name, value);
  };
  return { key, persisted, failures: () => failures };
}

for (const operation of ['create', 'update']) {
  test('demo trip ' + operation + ' survives subsequent requests when database writes fail', async () => {
    const api = await loadAdmin({ href: 'https://trip.example.com/?demo=1' });
    await api.TW.login('13800138000', 'tripwise');
    const before = (await api.TW.get('/api/trips')).trips[0];
    const fault = rejectDemoDatabaseWrites(api);
    const body = { title: '保留内存行程', destination: '京都', startDate: '2026-12-20', endDate: '2026-12-22', note: '写入失败后保留备注' };
    const { trip } = operation === 'create'
      ? await api.TW.post('/api/trips', body)
      : await api.TW.put('/api/trips/' + before.id, body);
    assert.equal(trip.title, body.title, 'the real mutation returned the updated trip');
    assert.ok(fault.failures() > 0);
    assert.equal(api.localStorage.getItem(fault.key) === fault.persisted, true, 'persistent reads still return the old snapshot');
    const listed = (await api.TW.get('/api/trips')).trips.find((item) => item.id === trip.id);
    assert.equal(listed && listed.title, body.title, 'a subsequent list must retain the successful mutation');
    const detail = (await api.TW.get('/api/trips/' + trip.id)).trip;
    assert.equal(detail.title, body.title);
    assert.equal(detail.note, body.note);
    assert.equal(api.localStorage.getItem(fault.key) === fault.persisted, true);
  });
}

for (const operation of ['login', 'refresh']) {
  test('new demo ' + operation + ' credentials remain usable when database writes fail', async () => {
    const api = await loadAdmin({ href: 'https://trip.example.com/?demo=1' });
    await api.TW.login('13800138000', 'tripwise');
    const old = api.TW.session();
    const fault = rejectDemoDatabaseWrites(api);
    let issued;
    if (operation === 'login') {
      await api.TW.login('13800138000', 'tripwise');
      issued = api.TW.session();
    } else {
      issued = await api.TW.post('/api/auth/refresh', { refresh_token: old.refresh_token });
    }
    assert.ok(fault.failures() > 0);
    assert.equal(api.localStorage.getItem(fault.key) === fault.persisted, true);
    assert.equal(issued.access_token !== old.access_token, true);
    assert.equal(issued.refresh_token !== old.refresh_token, true);
    for (const kind of ['access_token', 'refresh_token']) {
      assert.equal((await api.TW.post('/api/introspect', { token: issued[kind] })).active, true);
    }
    assert.equal((await api.TW.me()).id, old.user.id);
    const rotated = await api.TW.post('/api/auth/refresh', { refresh_token: issued.refresh_token });
    assert.equal((await api.TW.post('/api/introspect', { token: rotated.access_token })).active, true);
    assert.equal((await api.TW.post('/api/introspect', { token: rotated.refresh_token })).active, true);
    assert.equal(api.localStorage.getItem(fault.key) === fault.persisted, true);
  });
}

test('demo write fallback still observes a later rename and revocation from another open client', async () => {
  const { api: member, user } = await demoRenameFixture();
  await member.TW.login('member@example.com', 'secret1');
  const old = member.TW.session();
  const manager = await loadAdmin({ href: 'https://trip.example.com/admin?demo=1', storage: member.localStorage.snapshot() });
  for (const method of ['getItem', 'setItem', 'removeItem']) manager.localStorage[method] = member.localStorage[method];
  await manager.TW.login('13800138000', 'tripwise');
  const adminSession = manager.TW.session();
  const fault = rejectDemoDatabaseWrites(member);
  assert.deepEqual(JSON.parse(JSON.stringify(await member.TW.put('/api/favorites', { ids: ['kyoto'] }))), { ids: ['kyoto'] });
  assert.ok(fault.failures() > 0);
  assert.equal(member.localStorage.getItem(fault.key) === fault.persisted, true);
  // 管理员页面仍能写共享存储；一次失败不能永久关闭另一页面的实时刷新。
  await manager.TW.admin.users.update(user.id, { account: 'renamed@example.com' });
  const changed = member.localStorage.getItem(fault.key);
  assert.equal(changed !== fault.persisted, true);
  for (const kind of ['access_token', 'refresh_token']) {
    assert.equal((await member.TW.post('/api/introspect', { token: old[kind] })).active, false);
  }
  assert.equal(member.localStorage.getItem(fault.key) === changed, true, 'the old page must not restore its pending snapshot over the rename');
  assert.equal((await manager.TW.post('/api/introspect', { token: adminSession.access_token })).active, true);
});

for (const [state, pauseAt] of [['cached request', 1], ['initial database load', 2]]) {
  test('a demo ' + state + ' cannot write back a snapshot captured before another client renamed its user', async () => {
    const { api: manager, user, sessions } = await demoRenameFixture();
    const old = sessions[0];
    const adminSession = manager.TW.session();
    const member = await loadAdmin({ href: 'https://trip.example.com/?demo=1',
      storage: { ...manager.localStorage.snapshot(), 'tw.session.demo': JSON.stringify(old) } });
    for (const method of ['getItem', 'setItem', 'removeItem']) member.localStorage[method] = manager.localStorage[method];
    // 热客户端先真正读完当前 S0；新客户端保持 db 尚未加载。两者均没有写入故障。
    if (state === 'cached request') assert.equal((await member.TW.me()).id, user.id);
    const getItem = manager.localStorage.getItem;
    const key = 'tw.demo.db.v1';
    const before = JSON.parse(getItem(key));
    assert.equal(before.users.find((item) => item.id === user.id).account, 'member@example.com');
    for (const kind of ['access_token', 'refresh_token']) assert.equal(Boolean(before.tokens[old[kind]]), true);
    let reads = 0;
    let triggered = 0;
    let renamed;
    member.localStorage.getItem = (name) => {
      const snapshot = getItem(name);
      if (name === key && ++reads === pauseAt) {
        triggered++;
        // admin.users.update 实际调用的同步入口；在旧读取返回前真实保存改名及吊销。
        const result = manager.TW.demoAdmin.saveUser({ id: user.id, account: 'renamed@example.com' });
        const saved = JSON.parse(getItem(key));
        renamed = { id: result.id, account: saved.users.find((item) => item.id === user.id).account,
          accessPresent: Boolean(saved.tokens[old.access_token]), refreshPresent: Boolean(saved.tokens[old.refresh_token]) };
      }
      return snapshot;
    };
    // 热缓存停在 reloadDemo 的读取；首次加载停在 loadDb 的第二次读取，避免前次重读绕过窗口。
    await member.TW.post('/api/introspect', { token: old.access_token });
    assert.equal(triggered, 1, 'the shared storage read must actually interleave with a real rename');
    assert.deepEqual(renamed, { id: user.id, account: 'renamed@example.com', accessPresent: false, refreshPresent: false });
    const after = JSON.parse(getItem(key));
    assert.equal(after.users.find((item) => item.id === user.id).account, 'renamed@example.com');
    assert.equal(Boolean(after.tokens[old.access_token]), false);
    assert.equal(Boolean(after.tokens[old.refresh_token]), false);
    for (const kind of ['access_token', 'refresh_token']) {
      assert.equal((await member.TW.post('/api/introspect', { token: old[kind] })).active, false);
    }
    await assert.rejects(() => member.TW.me(), { status: 401, code: 'session_expired' });
    assert.equal(member.TW.session(), null);
    assert.equal((await manager.TW.me()).id, adminSession.user.id);
  });
}

async function warmSharedDemoClients() {
  const { api: manager, user, sessions } = await demoRenameFixture();
  const old = sessions[0];
  const member = await loadAdmin({ href: 'https://trip.example.com/?demo=1',
    storage: { ...manager.localStorage.snapshot(), 'tw.session.demo': JSON.stringify(old) } });
  for (const method of ['getItem', 'setItem', 'removeItem']) member.localStorage[method] = manager.localStorage[method];
  assert.equal((await member.TW.me()).id, user.id);
  return { manager, member, user, old };
}

test('explicit demo reset still replaces a newer snapshot saved by another client', async () => {
  const { manager, member, user } = await warmSharedDemoClients();
  manager.TW.demoAdmin.saveUser({ id: user.id, account: 'renamed@example.com' });
  assert.equal(JSON.parse(manager.localStorage.getItem('tw.demo.db.v1')).users.find((item) => item.id === user.id).account, 'renamed@example.com');
  member.TW.resetDemo();
  const saved = JSON.parse(manager.localStorage.getItem('tw.demo.db.v1'));
  assert.equal(saved.users.length, 1);
  assert.equal(saved.users[0].account, member.TW.DEMO_ACCOUNT.account);
  assert.equal(saved.users.some((item) => item.id === user.id), false);
  assert.equal(Object.keys(saved.tokens).length, 0);
  assert.equal(member.TW.session(), null);
  const signedIn = await member.TW.login(member.TW.DEMO_ACCOUNT.account, member.TW.DEMO_ACCOUNT.password);
  assert.equal(signedIn.id, saved.users[0].id);
  assert.equal((await member.TW.me()).id, signedIn.id);
});

test('pending demo memory cannot overwrite an observed rename when storage becomes writable', async () => {
  const { manager, member, user, old } = await warmSharedDemoClients();
  const setItem = member.localStorage.setItem;
  const fault = rejectDemoDatabaseWrites(member);
  assert.deepEqual(JSON.parse(JSON.stringify(await member.TW.put('/api/favorites', { ids: ['kyoto'] }))), { ids: ['kyoto'] });
  assert.ok(fault.failures() > 0);
  assert.equal(member.localStorage.getItem(fault.key) === fault.persisted, true);
  member.localStorage.setItem = setItem;
  const getItem = manager.localStorage.getItem;
  let triggered = false;
  member.localStorage.getItem = (name) => {
    const snapshot = getItem(name);
    if (name === fault.key && !triggered) {
      triggered = true;
      manager.TW.demoAdmin.saveUser({ id: user.id, account: 'renamed@example.com' });
      const saved = JSON.parse(getItem(fault.key));
      assert.equal(saved.users.find((item) => item.id === user.id).account, 'renamed@example.com');
      assert.equal(Boolean(saved.tokens[old.access_token]), false);
      assert.equal(Boolean(saved.tokens[old.refresh_token]), false);
    }
    return snapshot;
  };
  // 首个读取仍返回 S0，待保存的 S1 必须在重试前检查已可见的 S2。
  await member.TW.post('/api/introspect', { token: old.access_token });
  assert.equal(triggered, true);
  const saved = JSON.parse(getItem(fault.key));
  assert.equal(saved.users.find((item) => item.id === user.id).account, 'renamed@example.com');
  assert.equal(Boolean(saved.tokens[old.access_token]), false);
  assert.equal(Boolean(saved.tokens[old.refresh_token]), false);
  await assert.rejects(() => member.TW.me(), { status: 401, code: 'session_expired' });
  assert.equal((await member.TW.login('renamed@example.com', 'secret1')).id, user.id);
  assert.equal((await member.TW.me()).id, user.id);
});
