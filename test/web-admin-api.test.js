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
  for (const method of ['get', 'updateLoginMethods', 'updateSso', 'testSso', 'updateAi', 'testAi', 'updateHuawei', 'updateAccess', 'updateSessions']) assert.equal(typeof api.TW.admin.settings[method], 'function', method);
  assert.equal(typeof api.TW.admin.bootstrap, 'function');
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

test('app settings clients preserve draft, secret and bootstrap request bodies', async () => {
  const api = await signedIn();
  const ai = { baseUrl: 'https://llm.example.test/v1', model: 'test-model', timeoutMs: 30000, apiKey: 'dummy-api-key' };
  const huawei = { clientId: 'test-client', clientSecret: 'dummy-client-secret', tokenUrl: 'https://huawei.example.test/token', userInfoUrl: 'https://huawei.example.test/userinfo' };
  const access = { corsOrigins: ['https://front.example.test'], webApiOrigins: ['https://api.example.test'] };
  const sessions = { accessTokenTtl: 3600, refreshTokenTtl: 86400 };
  await api.TW.admin.settings.updateAi(ai);
  await api.TW.admin.settings.updateAi({ apiKey: '' });
  await api.TW.admin.settings.updateAi({ apiKey: null });
  await api.TW.admin.settings.testAi(ai);
  await api.TW.admin.settings.testAi();
  await api.TW.admin.settings.updateHuawei(huawei);
  await api.TW.admin.settings.updateHuawei({ clientSecret: null });
  await api.TW.admin.settings.updateAccess(access);
  await api.TW.admin.settings.updateSessions(sessions);
  await api.TW.admin.bootstrap({ code: 'dummy-bootstrap-code' });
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
    ['POST', '/api/admin/bootstrap', { code: 'dummy-bootstrap-code' }],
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
    ['settings.updateAccess', () => api.TW.admin.settings.updateAccess({ corsOrigins: [], webApiOrigins: [] })],
    ['settings.updateSessions', () => api.TW.admin.settings.updateSessions({ accessTokenTtl: 7200, refreshTokenTtl: 2592000 })],
    ['bootstrap', () => api.TW.admin.bootstrap({ code: 'dummy-bootstrap-code' })],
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

test('the admin client stays dependency free and parses as a single IIFE', () => {
  assert.match(adminSource, /^\/\* 行程有谱 · 管理 API 客户端/);
  assert.equal(adminSource.includes('require('), false);
  assert.equal(adminSource.includes('import '), false);
});
