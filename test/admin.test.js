'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { startServer, makeTempDir, recycleTempDir } = require('./helpers/server');

async function setup(t) {
  const server = await startServer({ seed: { admins: [{ account: 'admin@example.com', password: '123456', nickname: '管理员' }] } });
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
  const adminLogin = await api('POST', '/api/auth/login', { account: 'admin@example.com', password: '123456' });
  assert.equal(adminLogin.status, 200);
  const admin = { ...adminLogin.data, id: adminLogin.data.user.id };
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

test('sso-only mode keeps one enabled sso administrator against a stale local session', async (t) => {
  const directory = makeTempDir('admin-sso-only-');
  let server;
  t.after(async () => {
    // 先停写入进程，再回收外部数据目录，避免 Windows 文件锁及退出时重新落盘。
    if (server) await server.stop();
    recycleTempDir(directory);
  });
  const seed = spawnSync(process.execPath, ['-e', `
    const db = require('./src/db');
    const passwords = require('./src/passwords');
    Object.assign(db.load().settings.loginMethods, { password: false });
    Object.assign(db.load().settings.sso, { enabled: true, issuer: 'https://idp.example', clientId: 'client' });
    db.createUser({ account: 'local-admin@example.com', nickname: '本地管理员', role: 'admin', passwordHash: passwords.hashPassword('123456') });
    db.createUser({ account: 'sso-admin@example.com', nickname: 'SSO 管理员', role: 'admin', ssoSubject: 'subject-1' });
    // 持久关闭状态下，未绑定 SSOSubject 与已停用管理员都不算可用入口。
    // createUser 固定 disabled=false，这里创建后再置为停用以构造真实停用账号。
    const ssoOff = db.createUser({ account: 'sso-off@example.com', nickname: '备用 SSO', role: 'admin', ssoSubject: 'subject-2' });
    ssoOff.disabled = true;
    db.saveNow();
    console.log(JSON.stringify(db.load().settings.loginMethods));
  `], { cwd: path.resolve(__dirname, '..'), env: { ...process.env, DATA_DIR: directory, OAUTH2_TOKEN_URL: '' }, encoding: 'utf8' });
  assert.equal(seed.status, 0, seed.stderr);
  assert.equal(seed.stdout.trim().split('\n').pop(), '{"password":false,"register":true,"huawei":true}', seed.stdout);
  server = await startServer({ DATA_DIR: directory, FORCE_PASSWORD_LOGIN: '1' });
  async function call(method, url, body, token) {
    const response = await fetch(server.base + url, {
      method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await response.json();
    assert.doesNotMatch(JSON.stringify(data), /passwordHash|huaweiUnionId|huaweiOpenId|clientSecretEnc/);
    return { status: response.status, data };
  }
  // FORCE_PASSWORD_LOGIN 只恢复本机登录，但不改变持久关闭状态，也不得绕过护栏。
  const login = await call('POST', '/api/auth/login', { account: 'local-admin@example.com', password: '123456' });
  assert.equal(login.status, 200);
  const token = login.data.access_token;
  // 有效开关被应急覆盖为开启，但持久设置仍为关闭，护栏按持久状态生效。
  assert.equal((await call('GET', '/api/auth/config')).data.methods.password, true);
  const users = (await call('GET', '/api/admin/users?pageSize=100', undefined, token)).data.items;
  const ssoAdmin = users.find((item) => item.account === 'sso-admin@example.com');
  const ssoOff = users.find((item) => item.account === 'sso-off@example.com');
  const localAdmin = users.find((item) => item.account === 'local-admin@example.com');
  // 目标账户确实处于管理员身份且未停用（否则用例断言无意义）。
  assert.equal(ssoAdmin.role, 'admin');
  assert.equal(ssoAdmin.disabled, false);
  // ssoOff 已停用，不属于可用入口：停用/降级/删除它不会减少可用管理员，应放行 200。
  assert.equal(ssoOff.disabled, true);
  assert.equal((await call('PUT', '/api/admin/users/' + ssoOff.id, { disabled: true }, token)).status, 200);
  assert.equal((await call('PUT', '/api/admin/users/' + ssoOff.id, { role: 'user' }, token)).status, 200);
  assert.equal((await call('PUT', '/api/admin/users/' + ssoOff.id, { role: 'admin' }, token)).status, 200);
  for (const target of [ssoAdmin]) {
    const disabled = await call('PUT', '/api/admin/users/' + target.id, { disabled: true }, token);
    assert.equal(disabled.status, 409, JSON.stringify({ target: target.account, disabled: disabled.data }));
    assert.equal(disabled.data.error, 'conflict');
    assert.match(disabled.data.error_description, /SSO/);
    const demoted = await call('PUT', '/api/admin/users/' + target.id, { role: 'user' }, token);
    assert.equal(demoted.status, 409);
    assert.equal(demoted.data.error, 'conflict');
    assert.equal((await call('DELETE', '/api/admin/users/' + target.id, undefined, token)).status, 409);
  }
  // 恢复 ssoOff 后有两个可用 SSO 管理员：停用其中一个仍会留另一个，应放行 200。
  assert.equal((await call('PUT', '/api/admin/users/' + ssoOff.id, { disabled: false }, token)).status, 200);
  assert.equal((await call('PUT', '/api/admin/users/' + ssoOff.id, { disabled: true }, token)).status, 200);
  // 剩最后一个可用 SSO 管理员后才拦截（FORCE_PASSWORD_LOGIN=1 不得绕过）。
  for (const action of [{ disabled: true }, { role: 'user' }]) {
    const blocked = await call('PUT', '/api/admin/users/' + ssoAdmin.id, action, token);
    assert.equal(blocked.status, 409, JSON.stringify(blocked.data));
    assert.equal(blocked.data.error, 'conflict');
    assert.match(blocked.data.error_description, /SSO/);
  }
  assert.equal((await call('DELETE', '/api/admin/users/' + ssoAdmin.id, undefined, token)).status, 409);
  const ssoCheck = await call('GET', '/api/admin/users?status=disabled', undefined, token);
  assert.equal(ssoCheck.data.total, 1);
  assert.equal(ssoCheck.data.items[0].account, 'sso-off@example.com');
  // 未绑定 SSO 的本地管理员仍可正常编辑。
  assert.equal((await call('PUT', '/api/admin/users/' + localAdmin.id, { nickname: '本地管理员' }, token)).status, 200);
  // 重新开启密码登录不被 SSO 护栏阻挡，可修复损坏的 SSO 配置。
  const reopen = await call('PUT', '/api/admin/settings/login-methods', { password: true, register: true, huawei: true }, token);
  assert.equal(reopen.status, 200, JSON.stringify(reopen.data));
  assert.equal(reopen.data.loginMethods.password, true);
  // 密码登录恢复后，唯一 SSO 管理员可正常停用。
  assert.equal((await call('PUT', '/api/admin/users/' + ssoAdmin.id, { disabled: true }, token)).status, 200);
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
  // 数字型 id 必须 400，不能先 201 创建再因路由永远找不到而 404。
  response = await api('POST', '/api/admin/destinations', { id: 123, name: '数字城市', region: '测试地区', summary: '简介', suggestedDays: 2 }, token);
  assert.equal(response.status, 400);
  assert.equal((await api('GET', '/api/destinations/123')).status, 404);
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


test('admin creates trips for a specified owner with the shared trip shape', async (t) => {
  const { api, admin, user } = await setup(t);
  const token = admin.access_token;
  const body = {
    userId: user.id, title: '远足', destination: '奈良', startDate: '2031-03-01', endDate: '2031-03-03',
    budget: 500, note: '备注内容', activities: [['忽略']], members: ['忽略'],
  };
  // 普通用户不能调用管理端创建。
  assert.equal((await api('POST', '/api/admin/trips', body, user.access_token)).status, 403);
  assert.equal((await api('POST', '/api/admin/trips', body)).status, 401);
  // 参数校验：缺 userId / 非字符串 / 用户不存在 / 日期错误。
  assert.equal((await api('POST', '/api/admin/trips', { ...body, userId: undefined }, token)).status, 400);
  assert.equal((await api('POST', '/api/admin/trips', { ...body, userId: 123 }, token)).status, 400);
  assert.equal((await api('POST', '/api/admin/trips', { ...body, userId: 'missing' }, token)).status, 404);
  assert.equal((await api('POST', '/api/admin/trips', { ...body, endDate: '2031-02-01' }, token)).status, 400);
  // 创建成功：归属目标用户、初始化空子集合、返回 owner。
  const created = await api('POST', '/api/admin/trips', body, token);
  assert.equal(created.status, 201);
  const trip = created.data.trip;
  assert.equal(trip.owner.id, user.id);
  assert.equal(trip.userId, user.id);
  assert.equal(trip.note, '备注内容');
  assert.equal(trip.budget, 500);
  for (const key of ['activities', 'todos', 'packing', 'expenses', 'bookings', 'journal', 'members']) {
    assert.deepEqual(trip[key], [], key + ' starts empty');
  }
  // 目标用户可通过普通行程接口读取。
  assert.equal((await api('GET', '/api/trips/' + trip.id, undefined, user.access_token)).status, 200);
  const detail = await api('GET', '/api/admin/trips/' + trip.id, undefined, token);
  assert.equal(detail.data.trip.owner.id, user.id);
  // 审计记录 trip.create，且不含凭据。
  const events = await api('GET', '/api/admin/events?limit=20', undefined, token);
  assert.equal(events.data.items[0].action, 'trip.create');
  assert.equal((await api('DELETE', '/api/admin/trips/' + trip.id, undefined, token)).status, 200);
});

test('admin renames a local account keeping id and data while gateway sources stay read-only', async (t) => {
  const { api, admin, user } = await setup(t);
  const token = admin.access_token;
  const created = await api('POST', '/api/trips', {
    title: '改名前的行程', destination: '大阪', startDate: '2030-05-01', endDate: '2030-05-02',
  }, user.access_token);
  assert.equal(created.status, 201);
  assert.equal((await api('POST', '/api/favorites/kyoto', {}, user.access_token)).status, 200);

  // 校验：非法账号 400，重复 409。
  assert.equal((await api('PUT', '/api/admin/users/' + user.id, { account: 'not-an-account' }, token)).status, 400);
  assert.equal((await api('PUT', '/api/admin/users/' + user.id, { account: 'admin@example.com' }, token)).status, 409);
  // 同值视为无操作，不吊销会话。
  assert.equal((await api('PUT', '/api/admin/users/' + user.id, { account: ' USER@example.com ' }, token)).status, 200);
  assert.equal((await api('GET', '/api/me', undefined, user.access_token)).status, 200);

  const renamed = await api('PUT', '/api/admin/users/' + user.id, { account: ' Renamed@Example.com ' }, token);
  assert.equal(renamed.status, 200);
  assert.equal(renamed.data.user.id, user.id);
  assert.equal(renamed.data.user.account, 'renamed@example.com');
  // 旧会话吊销、原账号不能登录、新账号可登录且关联数据不变。
  assert.equal((await api('GET', '/api/me', undefined, user.access_token)).status, 401);
  assert.equal((await api('POST', '/api/auth/refresh', { refresh_token: user.refresh_token })).status, 401);
  assert.equal((await api('POST', '/api/auth/login', { account: 'user@example.com', password: '123456' })).status, 401);
  const login = await api('POST', '/api/auth/login', { account: 'renamed@example.com', password: '123456' });
  assert.equal(login.status, 200);
  assert.equal(login.data.user.id, user.id);
  assert.deepEqual((await api('GET', '/api/favorites', undefined, login.data.access_token)).data.ids, ['kyoto']);
  assert.equal((await api('GET', '/api/trips/' + created.data.trip.id, undefined, login.data.access_token)).status, 200);
  // 审计不含凭据。
  const events = await api('GET', '/api/admin/events?limit=10', undefined, token);
  assert.equal(events.data.items.find((item) => item.action === 'user.update').detail.includes('旧会话'), true);

  // 非本地来源（网关/华为/SSO）的账号由外部身份提供方确定，管理端不允许改写。
  const directory = makeTempDir('admin-rename-gateway-');
  let gatewayServer;
  t.after(async () => {
    if (gatewayServer) await gatewayServer.stop();
    recycleTempDir(directory);
  });
  const fs = require('node:fs');
  fs.writeFileSync(path.join(directory, 'db.json'), JSON.stringify({
    users: [
      { id: 'user-gateway', account: 'gw@example.com', nickname: '网关用户', role: 'user', disabled: false, source: 'gateway' },
    ],
  }));
  gatewayServer = await startServer({ DATA_DIR: directory, seed: { admins: [{ account: 'root@example.com', password: '123456' }] } });
  const call = async (method, url, body, token) => {
    const res = await fetch(gatewayServer.base + url, {
      method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, data: await res.json() };
  };
  const rootLogin = await call('POST', '/api/auth/login', { account: 'root@example.com', password: '123456' });
  assert.equal(rootLogin.status, 200);
  const rootToken = rootLogin.data.access_token;
  const renamedGateway = await call('PUT', '/api/admin/users/user-gateway', { account: 'other@example.com' }, rootToken);
  assert.equal(renamedGateway.status, 409);
  assert.equal(renamedGateway.data.error, 'conflict');
  // 其余字段仍可正常修改；同值账号不变。
  assert.equal((await call('PUT', '/api/admin/users/user-gateway', { account: 'gw@example.com', nickname: '网关改名' }, rootToken)).status, 200);
  assert.equal((await call('GET', '/api/admin/users?q=gw@example.com', undefined, rootToken)).data.items[0].nickname, '网关改名');
});

test('admin creates disabled accounts and can re-enable them later', async (t) => {
  const { api, admin } = await setup(t);
  const token = admin.access_token;
  assert.equal((await api('POST', '/api/admin/users', {
    account: 'off@example.com', nickname: '停用', password: '123456', disabled: 'true',
  }, token)).status, 400);
  let response = await api('POST', '/api/admin/users', {
    account: 'off@example.com', nickname: '停用', password: '123456', disabled: true,
  }, token);
  assert.equal(response.status, 201);
  assert.equal(response.data.user.disabled, true);
  const id = response.data.user.id;
  // 登录返回 403 account_disabled。
  response = await api('POST', '/api/auth/login', { account: 'off@example.com', password: '123456' });
  assert.equal(response.status, 403);
  assert.equal(response.data.error, 'account_disabled');
  // 默认 disabled=false。
  response = await api('POST', '/api/admin/users', { account: 'on@example.com', nickname: '正常', password: '123456' }, token);
  assert.equal(response.status, 201);
  assert.equal(response.data.user.disabled, false);
  assert.equal((await api('POST', '/api/auth/login', { account: 'on@example.com', password: '123456' })).status, 200);
  // 启用后可登录。
  assert.equal((await api('PUT', '/api/admin/users/' + id, { disabled: false }, token)).status, 200);
  assert.equal((await api('POST', '/api/auth/login', { account: 'off@example.com', password: '123456' })).status, 200);
});

test('admin search matches owner nickname and destination tags with publication filters', async (t) => {
  const { api, admin, user } = await setup(t);
  const token = admin.access_token;
  // 归属用户昵称搜索，跨页总数正确（q 在两页过滤之后计数）。
  for (const title of ['第一程', '第二程', '第三程']) {
    assert.equal((await api('POST', '/api/admin/trips', {
      userId: user.id, title, destination: '京都', startDate: '2030-01-01', endDate: '2030-01-02',
    }, token)).status, 201);
  }
  let response = await api('GET', '/api/admin/trips?q=用户&pageSize=1', undefined, token);
  assert.equal(response.data.total, 3);
  assert.equal(response.data.items.length, 1);
  response = await api('GET', '/api/admin/trips?q=用户&page=2&pageSize=1', undefined, token);
  assert.equal(response.data.total, 3);
  assert.notEqual(response.data.items[0].id, undefined);
  assert.equal((await api('GET', '/api/admin/trips?q=不存在的昵称', undefined, token)).data.total, 0);

  // 目的地标签搜索与 published 过滤。
  assert.equal((await api('POST', '/api/admin/destinations', {
    name: '草稿城市', region: '北部', summary: '简介', suggestedDays: 2, tags: ['海滨', '安静'], published: false,
  }, token)).status, 201);
  assert.equal((await api('POST', '/api/admin/destinations', {
    name: '发布城市', region: '南部', summary: '简介', suggestedDays: 2, tags: ['山谷'], published: true,
  }, token)).status, 201);
  response = await api('GET', '/api/admin/destinations?q=海滨', undefined, token);
  assert.equal(response.data.total, 1);
  assert.equal(response.data.items[0].name, '草稿城市');
  assert.equal((await api('GET', '/api/admin/destinations?published=false', undefined, token)).data.items
    .every((item) => item.published === false), true);
  assert.equal((await api('GET', '/api/admin/destinations?published=true&q=城市', undefined, token)).data.total, 1);
  assert.equal((await api('GET', '/api/admin/destinations?published=yes', undefined, token)).status, 400);
  // 公开目录仍只暴露已发布目的地。
  const publicList = await api('GET', '/api/destinations');
  assert.equal(publicList.data.destinations.some((item) => item.name === '草稿城市'), false);
});
