'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./helpers/server');

async function setup(t) {
  const server = await startServer({ ADMIN_ACCOUNTS: 'admin@example.com' });
  t.after(() => server.stop());
  async function api(method, url, body, token) {
    const response = await fetch(server.base + url, {
      method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await response.json();
    assert.doesNotMatch(JSON.stringify(data), /passwordHash|huaweiUnionId|huaweiOpenId|clientSecretEnc/);
    return { status: response.status, data };
  }
  async function register(account, nickname) {
    const created = await api('POST', '/api/auth/register', { account, nickname, password: '123456' });
    assert.equal(created.status, 201);
    const login = await api('POST', '/api/auth/login', { account, password: '123456' });
    assert.equal(login.status, 200);
    return { ...login.data, id: created.data.user.id };
  }
  const admin = await register('admin@example.com', '管理员');
  const user = await register('user@example.com', '用户');
  return { server, api, admin, user };
}

test('admin users CRUD enforces permissions, safe shapes, session resets and cascades', async (t) => {
  const { api, admin, user } = await setup(t);
  const token = admin.access_token;
  assert.equal((await api('GET', '/api/admin/users')).status, 401);
  assert.equal((await api('GET', '/api/admin/users', undefined, user.access_token)).status, 403);
  let result = await api('GET', '/api/admin/users?q=USER&pageSize=1&role=user&status=active', undefined, token);
  assert.equal(result.data.total, 1);
  assert.equal(result.data.items[0].account, 'user@example.com');
  result = await api('POST', '/api/admin/users', { account: 'new@example.com', nickname: '新增', password: '654321', role: 'admin' }, token);
  assert.equal(result.status, 201);
  const createdId = result.data.user.id;
  assert.equal(result.data.user.role, 'admin');
  assert.equal((await api('PUT', '/api/admin/users/' + createdId, { nickname: '编辑', role: 'user' }, token)).status, 200);
  for (const body of [{ disabled: true }, { role: 'user' }]) {
    assert.equal((await api('PUT', '/api/admin/users/' + admin.id, body, token)).status, 409);
  }
  assert.equal((await api('DELETE', '/api/admin/users/' + admin.id, undefined, token)).status, 409);
  result = await api('PUT', '/api/admin/users/' + user.id, { password: 'new-password' }, token);
  assert.equal(result.status, 200);
  assert.equal((await api('GET', '/api/me', undefined, user.access_token)).status, 401);
  assert.equal((await api('POST', '/api/auth/refresh', { refresh_token: user.refresh_token })).status, 401);
  const login = await api('POST', '/api/auth/login', { account: 'user@example.com', password: 'new-password' });
  assert.equal(login.status, 200);
  assert.equal((await api('GET', '/api/me', undefined, login.data.access_token)).status, 200);
  assert.equal((await api('PUT', '/api/admin/users/' + user.id, { disabled: true }, token)).status, 200);
  assert.equal((await api('GET', '/api/me', undefined, login.data.access_token)).status, 401);
  result = await api('POST', '/api/auth/refresh', { refresh_token: login.data.refresh_token });
  assert.equal(result.status, 403);
  assert.equal(result.data.error, 'account_disabled');
  assert.equal((await api('POST', '/api/auth/login', { account: 'user@example.com', password: 'new-password' })).status, 403);
  assert.equal((await api('PUT', '/api/admin/users/' + user.id, { disabled: false }, token)).status, 200);
  assert.equal((await api('GET', '/api/me', undefined, login.data.access_token)).status, 401);
  const next = await api('POST', '/api/auth/login', { account: 'user@example.com', password: 'new-password' });
  assert.equal(next.status, 200);
  assert.equal((await api('POST', '/api/trips', { title: '待删除', destination: '京都', startDate: '2030-01-01', endDate: '2030-01-02' }, next.data.access_token)).status, 201);
  assert.equal((await api('POST', '/api/favorites/kyoto', {}, next.data.access_token)).status, 200);
  assert.equal((await api('DELETE', '/api/admin/users/' + user.id, undefined, token)).status, 200);
  assert.equal((await api('GET', '/api/admin/trips?userId=' + user.id, undefined, token)).data.total, 0);
  assert.equal((await api('GET', '/api/me', undefined, next.data.access_token)).status, 401);
});

test('admin edits, transfers and deletes trips using shared date validation', async (t) => {
  const { api, admin, user } = await setup(t);
  const token = admin.access_token;
  const created = await api('POST', '/api/trips', {
    title: '京都之行', destination: '京都', startDate: '2030-01-02', endDate: '2030-01-04', budget: 100,
  }, user.access_token);
  const id = created.data.trip.id;
  const route = '/api/admin/trips/' + id;
  let response = await api('GET', '/api/admin/trips?q=京都&status=upcoming&userId=' + user.id, undefined, token);
  assert.equal(response.data.total, 1);
  assert.equal(response.data.items[0].owner.id, user.id);
  assert.equal(response.data.items[0].counts.activities, 0);
  assert.equal((await api('PUT', route, { startDate: '2030-01-05' }, token)).status, 400);
  assert.equal((await api('PUT', route, { userId: 'missing' }, token)).status, 404);
  response = await api('PUT', route, { userId: admin.id, title: '转移行程', startDate: '2030-01-01', budget: 200 }, token);
  assert.equal(response.status, 200);
  assert.equal(response.data.trip.owner.id, admin.id);
  assert.equal(response.data.trip.startDate, '2030-01-01');
  assert.equal((await api('GET', '/api/trips/' + id, undefined, user.access_token)).status, 404);
  assert.equal((await api('GET', '/api/trips/' + id, undefined, token)).status, 200);
  assert.equal((await api('GET', route, undefined, token)).data.trip.title, '转移行程');
  assert.equal((await api('DELETE', route, undefined, token)).status, 200);
  assert.equal((await api('GET', route, undefined, token)).status, 404);
});

test('admin destination CRUD supports drafts, publication and favorite cleanup', async (t) => {
  const { api, admin, user } = await setup(t);
  const token = admin.access_token;
  let response = await api('POST', '/api/admin/destinations', { name: '测试城市', region: '测试地区', summary: '简介', suggestedDays: 3, published: false }, token);
  assert.equal(response.status, 201);
  const id = response.data.destination.id;
  assert.match(id, /^dest-[a-f0-9]{8}$/);
  assert.equal((await api('GET', '/api/destinations/' + id)).status, 404);
  assert.equal((await api('POST', '/api/favorites/' + id, {}, user.access_token)).status, 404);
  assert.equal((await api('GET', '/api/admin/destinations?q=测试', undefined, token)).data.total, 1);
  response = await api('PUT', '/api/admin/destinations/' + id, { published: true, tags: ['自然'], dailyPlan: [['景点']] }, token);
  assert.equal(response.status, 200);
  assert.equal((await api('GET', '/api/destinations/' + id)).status, 200);
  assert.equal((await api('POST', '/api/favorites/' + id, {}, user.access_token)).status, 200);
  assert.equal((await api('PUT', '/api/admin/destinations/' + id, { id: 'changed' }, token)).status, 400);
  assert.equal((await api('DELETE', '/api/admin/destinations/' + id, undefined, token)).status, 200);
  assert.deepEqual((await api('GET', '/api/favorites', undefined, user.access_token)).data.ids, []);
});

test('admin overview, settings and audit endpoints expose live sanitized data', async (t) => {
  const { api, admin, user } = await setup(t);
  const token = admin.access_token;
  assert.equal((await api('GET', '/api/admin/overview')).status, 401);
  const created = await api('POST', '/api/trips', {
    title: '概览行程', destination: '京都', startDate: '2030-01-02', endDate: '2030-01-04',
  }, user.access_token);
  assert.equal(created.status, 201);
  const overview = await api('GET', '/api/admin/overview', undefined, token);
  assert.equal(overview.status, 200);
  assert.equal(overview.data.counts.users, 2);
  assert.equal(overview.data.counts.admins, 1);
  assert.equal(overview.data.counts.trips, 1);
  assert.equal(overview.data.recentTrips[0].title, '概览行程');
  assert.deepEqual(overview.data.destinationDistribution, [{ destination: '京都', count: 1 }]);
  const settings = await api('GET', '/api/admin/settings', undefined, token);
  assert.equal(settings.status, 200);
  assert.equal(settings.data.authMode, 'local');
  assert.equal(settings.data.effectiveMethods.huawei, false);
  assert.equal(settings.data.sso.clientSecret, undefined);
  const changed = await api('PUT', '/api/admin/settings/login-methods', {
    password: true, register: false, huawei: false,
  }, token);
  assert.equal(changed.status, 200);
  assert.equal(changed.data.loginMethods.register, false);
  const events = await api('GET', '/api/admin/events?limit=10', undefined, token);
  assert.equal(events.status, 200);
  assert.equal(events.data.items[0].action, 'settings.login_methods');
  const updated = await api('GET', '/api/admin/overview', undefined, token);
  assert.equal(updated.data.events[0].action, 'settings.login_methods');
});
