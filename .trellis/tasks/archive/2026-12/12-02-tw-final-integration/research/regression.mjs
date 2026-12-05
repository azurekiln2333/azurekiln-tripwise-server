import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const out = path.dirname(fileURLToPath(import.meta.url));
const repo = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: out, encoding: 'utf8' }).trim();
const require = createRequire(path.join(repo, 'package.json'));
const { startServer, makeTempDir, recycleTempDir } = require('./test/helpers/server');
const { startMockIdp } = require('./test/helpers/mock-idp');
const checks = [];
function pass(label) { checks.push(label); console.log('PASS ' + label); }
const dir = makeTempDir('c7-regression-');
const admin = { account: 'root@corp.test', nickname: '集成管理员', password: 'Regression-123456' };
const env = { DATA_DIR: dir, ADMIN_ACCOUNTS: admin.account, OIDC_ALLOW_INSECURE_HTTP: '1', SSO_ENABLED: '0', OIDC_ISSUER: '', PUBLIC_URL: '', FORCE_PASSWORD_LOGIN: '0' };
let server;
let idp;
let restarted;
async function api(method, route, body, token, base = server.base) {
  const response = await fetch(base + route, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
}
async function expect(method, route, body, token, status = 200) {
  const result = await api(method, route, body, token);
  assert.equal(result.status, status, `${method} ${route}: ${result.status}`);
  return result.data;
}

try {
  server = await startServer(env);
  for (const route of ['/', '/admin', '/share']) {
    const response = await fetch(server.base + route);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /text\/html/);
    pass(`single-port HTML ${route}`);
  }
  const asset = await fetch(server.base + '/assets/api.js');
  assert.equal(asset.status, 200);
  assert.match(asset.headers.get('content-type'), /javascript/);
  assert.equal((await fetch(server.base + '/.env')).status, 404);
  assert.equal((await api('GET', '/api/nope')).status, 404);
  assert.equal(typeof (await expect('GET', '/api/health')).version, 'string');
  pass('single-port JS, health version, private path and JSON 404');

  await expect('POST', '/api/auth/register', admin, undefined, 201);
  const login = await expect('POST', '/api/auth/login', admin);
  const access = login.access_token;
  assert.equal(login.user.role, 'admin');
  assert.deepEqual(Object.keys(login.user).sort(), ['id', 'account', 'nickname', 'source', 'role'].sort());
  assert.equal((await expect('GET', '/api/me', undefined, access)).user.id, login.user.id);
  pass('register, login, me and additive publicUser role contract');
  const regularAccount = { account: 'user@corp.test', nickname: '普通用户', password: admin.password };
  await expect('POST', '/api/auth/register', regularAccount, undefined, 201);
  const regular = await expect('POST', '/api/auth/login', regularAccount);
  const forbidden = await api('GET', '/api/admin/overview', undefined, regular.access_token);
  assert.equal(forbidden.status, 403);
  assert.equal(forbidden.data.error, 'forbidden');
  for (const route of ['overview', 'users', 'trips', 'destinations', 'settings', 'events']) await expect('GET', '/api/admin/' + route, undefined, access);
  pass('six admin read endpoints and non-admin 403');

  const { trip } = await expect('POST', '/api/trips', { title: '总集成回归', destination: '大理', startDate: '2026-12-10', endDate: '2026-12-12', note: '旧客户端字段校验', budget: 500 }, access, 201);
  const list = await expect('GET', '/api/trips', undefined, access);
  assert.equal(list.trips.length, 1);
  const actual = list.trips[0];
  for (const key of ['id', 'userId', 'title', 'destination', 'startDate', 'endDate', 'note', 'createdAt', 'updatedAt']) assert.equal(typeof actual[key], 'string', key);
  assert.equal(actual.budget, 500);
  for (const key of ['activities', 'todos', 'packing', 'expenses', 'bookings', 'journal', 'members']) assert.ok(Array.isArray(actual[key]), key);
  const route = '/api/trips/' + trip.id;
  assert.equal((await expect('GET', route, undefined, access)).trip.id, trip.id);
  assert.equal((await expect('PUT', route, { title: '已更新行程' }, access)).trip.title, '已更新行程');
  pass('nonempty trip list preserves pre-C1 mobile contract; create/read/update');
  for (const [collection, key, body, update] of [
    ['activities', 'activity', { dayIndex: 0, title: '步行', time: '09:00' }, { done: true }],
    ['todos', 'todo', { title: '预订' }, { done: true }],
    ['packing', 'item', { name: '帽子' }, { done: true }],
    ['expenses', 'expense', { title: '门票', amount: 120, category: 'ticket' }, null],
    ['bookings', 'booking', { title: '酒店', type: 'hotel' }, null],
    ['journal', 'entry', { dayIndex: 0, text: '日记' }, null],
  ]) {
    const added = (await expect('POST', route + '/' + collection, body, access, 201))[key];
    assert.equal(typeof added.id, 'string');
    const populated = (await expect('GET', route, undefined, access)).trip[collection];
    assert.ok(populated.some(item => item.id === added.id));
    if (update) assert.equal((await expect('PUT', route + '/' + collection + '/' + added.id, update, access))[key].done, true);
    await expect('DELETE', route + '/' + collection + '/' + added.id, undefined, access);
    assert.ok(!(await expect('GET', route, undefined, access)).trip[collection].some(item => item.id === added.id));
    pass(`${collection}: create, persisted read, supported update, delete`);
  }
  assert.equal((await expect('POST', route + '/packing/template', {}, access)).trip.packing.length, 10);
  assert.deepEqual((await expect('PUT', route + '/members', { members: ['旅伴'] }, access)).trip.members, ['旅伴']);
  assert.equal((await expect('PUT', route + '/budget', { budget: 300 }, access)).trip.budget, 300);
  pass('packing template, members and budget');
  // 直接从 C1 前的提交加载目录数据，验证原字段和值，而非把当前实现当作期望值。
  const baseline = execFileSync('git', ['show', '76e8744:src/catalog.js'], { cwd: repo, encoding: 'utf8' });
  const mod = { exports: {} };
  new Function('module', 'exports', baseline)(mod, mod.exports);
  const originals = mod.exports.kDestinations;
  assert.ok(Array.isArray(originals) && originals.length > 0);
  const catalog = await expect('GET', '/api/destinations');
  assert.equal(catalog.destinations.length, originals.length);
  for (const original of originals) {
    const listed = catalog.destinations.find(item => item.id === original.id);
    const detail = (await expect('GET', '/api/destinations/' + original.id)).destination;
    for (const [key, value] of Object.entries(original)) {
      assert.deepEqual(listed[key], value, 'list.' + key);
      assert.deepEqual(detail[key], value, 'detail.' + key);
    }
  }
  pass('all destination list/detail fields and values match pre-C1 76e8744');
  assert.ok((await expect('POST', '/api/favorites/dali', undefined, access)).ids.includes('dali'));
  assert.deepEqual((await expect('GET', '/api/favorites', undefined, access)).ids, ['dali']);
  const stats = (await expect('GET', '/api/stats', undefined, access)).stats;
  assert.equal(stats.trips, 1); assert.equal(stats.favorites, 1);
  assert.deepEqual((await expect('DELETE', '/api/favorites/dali', undefined, access)).ids, []);
  await expect('DELETE', route, undefined, access);
  assert.deepEqual((await expect('GET', '/api/trips', undefined, access)).trips, []);
  pass('favorites, statistics and trip deletion');
  assert.equal((await expect('GET', '/api/ai/status', undefined, access)).configured, false);
  for (const [endpoint, body] of [['chat', { message: '规划旅行' }], ['itinerary', { prompt: '大理三天' }]]) {
    const result = await api('POST', '/api/ai/' + endpoint, body, access);
    assert.equal(result.status, 503); assert.equal(result.data.error, 'ai_unavailable');
  }
  pass('unconfigured AI status and both 503 ai_unavailable endpoints');
  const refreshed = await expect('POST', '/api/auth/refresh', { refresh_token: login.refresh_token });
  assert.equal((await api('POST', '/api/auth/refresh', { refresh_token: login.refresh_token })).status, 401);
  const logout = await expect('POST', '/api/auth/logout', { access_token: refreshed.access_token, refresh_token: refreshed.refresh_token });
  assert.equal(logout.revoked, true);
  assert.equal((await api('GET', '/api/me', undefined, refreshed.access_token)).status, 401);
  const revoked = await api('POST', '/api/auth/refresh', { refresh_token: refreshed.refresh_token });
  assert.equal(revoked.status, 401); assert.equal(revoked.data.error, 'invalid_grant');
  pass('rotated access AND refresh revoked after logout');

  const adminToken = (await expect('POST', '/api/auth/login', admin)).access_token;
  idp = await startMockIdp({ clientId: 'c7-client', clientSecret: 'mock-c7-secret' });
  await expect('PUT', '/api/admin/settings/sso', { enabled: true, issuer: idp.issuer, clientId: 'c7-client', clientSecret: 'mock-c7-secret', adminSubjects: ['mock-subject'] }, adminToken);
  const start = await fetch(server.base + '/api/auth/oidc/login?next=/admin', { redirect: 'manual' });
  assert.equal(start.status, 302);
  const authorize = await fetch(start.headers.get('location'), { redirect: 'manual' });
  assert.equal(authorize.status, 302);
  const cookie = start.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
  const callback = await fetch(authorize.headers.get('location'), { redirect: 'manual', headers: { cookie } });
  assert.equal(callback.status, 302);
  const target = new URL(callback.headers.get('location'), server.base);
  assert.equal(target.pathname, '/admin');
  const code = new URLSearchParams(target.hash.slice(1)).get('sso_code');
  assert.ok(code);
  const sso = await expect('POST', '/api/auth/sso/exchange', { code });
  assert.equal(sso.user.source, 'sso'); assert.equal(sso.user.role, 'admin');
  assert.equal(idp.lastAuthorization.code_challenge_method, 'S256');
  pass('mock OIDC authorization-code + PKCE callback/exchange creates SSO admin');
  await expect('PUT', '/api/admin/settings/login-methods', { password: false, register: false, huawei: false }, sso.access_token);
  assert.deepEqual((await expect('GET', '/api/auth/config')).methods, { password: false, register: false, huawei: false, sso: true });
  for (const endpoint of ['login', 'register', 'huawei']) {
    const result = await api('POST', '/api/auth/' + endpoint, admin);
    assert.equal(result.status, 403); assert.equal(result.data.error, 'login_method_disabled');
  }
  const lockout = await api('PUT', '/api/admin/settings/sso', { enabled: false }, sso.access_token);
  assert.equal(lockout.status, 409); assert.equal(lockout.data.error, 'lockout_risk');
  pass('SSO-only exact method flags, three HTTP 403 refusals and lockout 409');
  const deadline = Date.now() + 5000;
  while (true) {
    try { if (JSON.parse(fs.readFileSync(path.join(dir, 'db.json'), 'utf8')).settings.loginMethods.password === false) break; } catch {}
    assert.ok(Date.now() < deadline, 'persisted settings deadline');
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.ok(!fs.readFileSync(path.join(dir, 'db.json'), 'utf8').includes('mock-c7-secret'));
  await server.stop();
  restarted = await startServer({ ...env, FORCE_PASSWORD_LOGIN: '1' });
  const recovery = await api('POST', '/api/auth/login', admin, undefined, restarted.base);
  assert.equal(recovery.status, 200); assert.equal(recovery.data.user.role, 'admin');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'db.json'), 'utf8')).settings.loginMethods.password, false);
  pass('same persisted database: emergency password login works without changing stored switch');
  const command = `node ${path.relative(repo, fileURLToPath(import.meta.url)).split(path.sep).join('/')}`;
  fs.writeFileSync(path.join(out, 'regression.md'), '# C7 总集成 API 回归\n\n基线：`a05d444`（C1–C6 全部合入）。命令：`' + command + '`。\n\n' + checks.map(label => '- PASS ' + label).join('\n') + `\n\n合计 ${checks.length} 组通过；临时服务、IdP 与数据目录均关闭/回收，不调用真实 IdP。\n`);
} finally {
  if (restarted) await restarted.stop();
  if (server) await server.stop();
  if (idp) await idp.stop();
  recycleTempDir(dir);
}
