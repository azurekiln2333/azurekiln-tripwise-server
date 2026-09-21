'use strict';

/**
 * 冒烟测试:随机端口拉起服务器,顺序调用全部接口并断言。
 * 运行:npm run smoke
 */

const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const PORT = 8899 + Math.floor(Math.random() * 100);
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tripwise-smoke-'));

let passed = 0;
let failed = 0;

function check(name, cond, detail) {
  if (cond) { passed += 1; console.log(`  ok   ${name}`); }
  else { failed += 1; console.error(`  FAIL ${name} ${detail || ''}`); }
}

async function api(method, pathname, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(BASE + pathname, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function main() {
  const server = spawn(process.execPath, [path.join(__dirname, '..', 'src', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA_DIR },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stderr.on('data', (d) => console.error('[server-err]', String(d).trim()));

  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('server boot timeout')), 8000);
      server.stdout.on('data', (d) => {
        if (String(d).includes('listening')) { clearTimeout(timer); resolve(); }
      });
      server.on('exit', (code) => reject(new Error(`server exited early: ${code}`)));
    });

    console.log('> health');
    let r = await api('GET', '/api/health');
    check('health 200', r.status === 200 && r.json.status === 'ok');
    check('authMode=local', r.json.authMode === 'local');

    console.log('> auth');
    r = await api('POST', '/api/auth/register',
      { account: '13800138000', nickname: '小游', password: '123456' });
    check('register 201', r.status === 201, JSON.stringify(r.json));
    check('register returns user', r.json.user && r.json.user.nickname === '小游');

    r = await api('POST', '/api/auth/register',
      { account: '13800138000', nickname: '重复', password: '123456' });
    check('duplicate register 409', r.status === 409);

    r = await api('POST', '/api/auth/register',
      { account: 'bad', nickname: 'x', password: '123456' });
    check('bad account 400', r.status === 400);

    r = await api('POST', '/api/auth/huawei', { authorizationCode: 'not-real' });
    check('unconfigured huawei 501', r.status === 501 && r.json.error === 'huawei_login_failed');

    r = await api('POST', '/api/auth/login', { account: '13800138000', password: '000000' });
    check('wrong password 401', r.status === 401 && r.json.error === 'invalid_grant');

    r = await api('POST', '/api/auth/login', { account: '13800138000', password: '123456' });
    check('login 200', r.status === 200, JSON.stringify(r.json));
    check('token_type Bearer', r.json.token_type === 'Bearer');
    const access = r.json.access_token;
    const refresh = r.json.refresh_token;
    const userId = r.json.user.id;

    r = await api('GET', '/api/me', undefined, 'bad-token');
    check('me with bad token 401', r.status === 401);
    r = await api('GET', '/api/me', undefined, access);
    check('me 200', r.status === 200 && r.json.user.id === userId);

    console.log('> introspect');
    r = await api('POST', '/api/introspect', { token: access });
    check('introspect active', r.status === 200 && r.json.active === true);
    r = await api('POST', '/api/introspect', { token: 'garbage' });
    check('introspect inactive', r.json.active === false);

    console.log('> trips');
    r = await api('POST', '/api/trips', {
      title: '大理慢游', destination: '大理',
      startDate: '2026-10-01', endDate: '2026-10-03', budget: 500, note: '环海骑行',
    }, access);
    check('create trip 201', r.status === 201, JSON.stringify(r.json));
    const tripId = r.json.trip.id;
    check('trip fields', r.json.trip.dayCount === undefined && r.json.trip.budget === 500);

    r = await api('POST', '/api/trips', {
      title: 'x', destination: 'y', startDate: '2026-10-05', endDate: '2026-10-01',
    }, access);
    check('end before start 400', r.status === 400);

    r = await api('GET', '/api/trips', undefined, access);
    check('list trips 1', r.status === 200 && r.json.trips.length === 1);

    r = await api('PUT', `/api/trips/${tripId}`, { title: '大理环海慢游' }, access);
    check('update trip', r.status === 200 && r.json.trip.title === '大理环海慢游');

    console.log('> nested');
    r = await api('POST', `/api/trips/${tripId}/activities`,
      { dayIndex: 0, title: '洱海门', time: '上午' }, access);
    check('add activity', r.status === 201);
    const activityId = r.json.activity.id;
    r = await api('PUT', `/api/trips/${tripId}/activities/${activityId}`, { done: true }, access);
    check('toggle activity', r.status === 200 && r.json.activity.done === true);

    r = await api('POST', `/api/trips/${tripId}/todos`, { title: '订机票' }, access);
    const todoId = r.json.todo.id;
    check('add todo', r.status === 201);
    r = await api('PUT', `/api/trips/${tripId}/todos/${todoId}`, { done: true }, access);
    check('toggle todo', r.json.todo.done === true);

    r = await api('POST', `/api/trips/${tripId}/packing/template`, {}, access);
    check('packing template fills 10', r.json.trip.packing.length === 10,
      `got ${r.json.trip.packing.length}`);
    r = await api('POST', `/api/trips/${tripId}/packing`, { name: '泳衣' }, access);
    check('add packing', r.status === 201);
    const itemId = r.json.item.id;

    r = await api('POST', `/api/trips/${tripId}/expenses`,
      { title: '客栈', amount: 200.5, category: 'hotel' }, access);
    check('add expense', r.status === 201);
    const expenseId = r.json.expense.id;
    r = await api('POST', `/api/trips/${tripId}/expenses`,
      { title: 'x', amount: -5, category: 'food' }, access);
    check('bad expense 400', r.status === 400);
    r = await api('PUT', `/api/trips/${tripId}/budget`, { budget: 300 }, access);
    check('set budget', r.status === 200 && r.json.trip.budget === 300);

    console.log('> bookings / journal / members');
    r = await api('POST', `/api/trips/${tripId}/bookings`, {
      type: 'flight', title: 'MU5137 浦东-大阪',
      provider: '东航', confirmationNo: 'PNR123',
      start: '2026-10-01T08:00:00Z', note: 'T1 值机',
    }, access);
    check('add booking', r.status === 201, JSON.stringify(r.json));
    const bookingId = r.json.booking.id;
    r = await api('POST', `/api/trips/${tripId}/bookings`, { title: 'x', type: 'bad' }, access);
    check('bad booking type 400', r.status === 400);
    r = await api('POST', `/api/trips/${tripId}/journal`,
      { dayIndex: 0, text: '到大阪了,风很舒服', mood: 'happy', title: '落地' }, access);
    check('add journal', r.status === 201);
    const entryId = r.json.entry.id;
    r = await api('POST', `/api/trips/${tripId}/journal`, { dayIndex: 0, text: '' }, access);
    check('empty journal 400', r.status === 400);
    r = await api('PUT', `/api/trips/${tripId}/members`,
      { members: ['妈妈', '老王', ' '] }, access);
    check('set members', r.status === 200 && r.json.trip.members.join(',') === '妈妈,老王');

    console.log('> favorites & stats & destinations');
    r = await api('POST', '/api/favorites/dali', undefined, access);
    check('favorite dali', r.status === 200 && r.json.ids.includes('dali'));
    r = await api('POST', '/api/favorites/nope', undefined, access);
    check('favorite unknown 404', r.status === 404);
    r = await api('GET', '/api/favorites', undefined, access);
    check('list favorites', r.json.ids.length === 1);

    r = await api('GET', '/api/destinations');
    check('destinations 6', r.status === 200 && r.json.destinations.length === 6);
    r = await api('GET', '/api/destinations/kyoto');
    check('destination detail', r.status === 200 && r.json.destination.name === '京都');

    r = await api('GET', '/api/stats', undefined, access);
    check('stats', r.status === 200 && r.json.stats.trips === 1
      && r.json.stats.favorites === 1 && r.json.stats.totalSpent === 200.5,
      JSON.stringify(r.json));

    console.log('> refresh & logout');
    r = await api('POST', '/api/auth/refresh', { refresh_token: refresh });
    check('refresh rotates', r.status === 200 && r.json.access_token !== access);
    const newAccess = r.json.access_token;
    r = await api('POST', '/api/auth/refresh', { refresh_token: refresh });
    check('old refresh revoked', r.status === 401);

    r = await api('DELETE', `/api/trips/${tripId}/expenses/${expenseId}`, undefined, newAccess);
    check('delete expense', r.status === 200);
    r = await api('DELETE', `/api/trips/${tripId}/bookings/${bookingId}`, undefined, newAccess);
    check('delete booking', r.status === 200);
    r = await api('DELETE', `/api/trips/${tripId}/journal/${entryId}`, undefined, newAccess);
    check('delete journal', r.status === 200);
    r = await api('DELETE', `/api/trips/${tripId}/packing/${itemId}`, undefined, newAccess);
    check('delete packing', r.status === 200);
    r = await api('DELETE', `/api/trips/${tripId}/todos/${todoId}`, undefined, newAccess);
    check('delete todo', r.status === 200);
    r = await api('DELETE', `/api/trips/${tripId}/activities/${activityId}`, undefined, newAccess);
    check('delete activity', r.status === 200);
    r = await api('DELETE', `/api/trips/${tripId}`, undefined, newAccess);
    check('delete trip', r.status === 200);
    r = await api('GET', '/api/trips', undefined, newAccess);
    check('trips empty', r.json.trips.length === 0);

    r = await api('POST', '/api/auth/logout',
      { refresh_token: r.json && undefined, access_token: newAccess });
    check('logout', r.status === 200 && r.json.revoked === true);
    r = await api('GET', '/api/me', undefined, newAccess);
    check('token dead after logout', r.status === 401);

    r = await api('GET', '/api/nope');
    check('unknown route 404', r.status === 404);
  } finally {
    server.kill();
  }

  console.log(`\nsmoke result: ${passed} passed, ${failed} failed`);
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('smoke crashed:', err);
  process.exit(1);
});
