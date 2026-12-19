'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApi, response } = require('./helpers/web-sandbox');

/**
 * 批量导入：一次请求 + 一次事务把 AI 方案/推荐路线的全部安排写进行程。
 *
 * 拆分两个部分：
 * - 纯 JS 演示模式（web/assets/api.js 的 demoHandle）无需数据库，本地可直接跑；
 * - 真实 SQL 用例需要 TEST_DATABASE_URL，未设置时整块跳过（CI 中不允许跳过）。
 */

const TRIP_BYTE_LIMIT = 4 * 1024 * 1024;
const MAX_ACTIVITIES = 200;
// api.js 在 vm 上下文里执行，返回的数组/对象来自另一个 realm：跨上下文比较前先落回本 realm。
const plain = (value) => JSON.parse(JSON.stringify(value));
const activities = (count, overrides = {}) => Array.from({ length: count }, (_, index) => ({
  dayIndex: Math.floor(index / 4),
  title: '安排 ' + index,
  time: index % 2 ? '上午' : '14:00',
  type: 'sightseeing',
  note: index % 3 ? null : '备注 ' + index,
  ...overrides,
}));

// ---------------------------------------------------------------------------
// 演示模式（纯 JS，无数据库）
// ---------------------------------------------------------------------------

const demoHealthy = () => response(200, { status: 'ok', service: 'tripwise', authMode: 'local' });

async function demoClient() {
  const api = loadApi({ href: 'https://trip.example.com/?demo=1', fetchImpl: demoHealthy });
  assert.equal((await api.TW.connect()).mode, 'demo');
  const demo = api.TW.DEMO_ACCOUNT;
  await api.TW.login(demo.account, demo.password);
  const tripBody = {
    title: '批量演示', destination: '京都', startDate: '2090-01-01', endDate: '2090-01-05',
  };
  async function post(path, body) {
    try {
      return { ok: true, data: await api.TW.post(path, body) };
    } catch (err) {
      return { ok: false, status: err.status, code: err.code, message: err.message };
    }
  }
  const trips = () => plain(api.TW.demoAdmin.snapshot().trips);
  return { api, post, tripBody, trips };
}

test('demo createTrip accepts activities and members in one request', async () => {
  const { api, post, tripBody } = await demoClient();
  const acts = activities(60);
  const created = await post('/api/trips', { ...tripBody, members: [' 林夏 ', '', '阿哲'], activities: acts });
  assert.equal(created.ok, true, created.message);
  const trip = plain(created.data.trip);
  assert.equal(trip.activities.length, 60);
  assert.deepEqual(trip.members, ['林夏', '阿哲']);
  acts.forEach((act, index) => {
    const stored = trip.activities[index];
    assert.deepEqual(
      { dayIndex: stored.dayIndex, title: stored.title, time: stored.time, type: stored.type, note: stored.note, done: stored.done },
      { dayIndex: act.dayIndex, title: act.title, time: act.time || null, type: act.type, note: act.note || null, done: false },
    );
    assert.match(stored.id, /^[0-9a-f-]{36}$/);
  });
  const fetched = plain(await api.TW.get('/api/trips/' + encodeURIComponent(trip.id)));
  assert.deepEqual(fetched.trip, trip);
});

test('demo createTrip keeps every legacy shape when activities and members are omitted', async () => {
  const { post, tripBody } = await demoClient();
  const created = await post('/api/trips', tripBody);
  assert.equal(created.ok, true, created.message);
  const trip = plain(created.data.trip);
  assert.deepEqual(trip.activities, []);
  assert.deepEqual(trip.members, []);
  assert.deepEqual(Object.keys(created.data), ['trip']);
});

test('demo createTrip rejects an invalid activity before writing anything', async () => {
  const { post, tripBody, trips } = await demoClient();
  const before = trips();
  const bad = activities(10);
  bad[9] = { dayIndex: -1, title: '非法天' };
  const result = await post('/api/trips', { ...tripBody, activities: bad });
  assert.equal(result.ok, false);
  assert.equal(result.status, 400);
  assert.equal(result.code, 'invalid_request');
  assert.deepEqual(trips(), before);
});

test('demo createTrip rejects malformed batches and members atomically', async () => {
  const { post, tripBody, trips } = await demoClient();
  const before = trips();
  const cases = [
    [{ ...tripBody, activities: 'nope' }, 'activities'],
    [{ ...tripBody, activities: null }, 'activities'],
    [{ ...tripBody, activities: activities(MAX_ACTIVITIES + 1) }, '200'],
    [{ ...tripBody, activities: [{ dayIndex: 0, title: '   ' }] }, '安排'],
    [{ ...tripBody, activities: [{ dayIndex: 0, title: 'x', type: 'other' }] }, '类型'],
    [{ ...tripBody, activities: [null] }, '格式'],
    [{ ...tripBody, members: 'nope' }, 'members'],
    [{ ...tripBody, members: ['林夏', 1] }, 'members'],
  ];
  for (const [body, keyword] of cases) {
    const result = await post('/api/trips', body);
    assert.equal(result.ok, false, JSON.stringify(body).slice(0, 80));
    assert.equal(result.status, 400);
    assert.match(result.message, new RegExp(keyword));
    assert.deepEqual(trips(), before);
  }
});

test('demo createTrip keeps the legacy coercion for non-string time and note', async () => {
  const { post, tripBody } = await demoClient();
  const created = await post('/api/trips', { ...tripBody, activities: [{ dayIndex: 1, title: ' 渡月桥 ', time: 9, note: { x: 1 } }] });
  assert.equal(created.ok, true, created.message);
  const [activity] = plain(created.data.trip).activities;
  assert.deepEqual(
    { dayIndex: activity.dayIndex, title: activity.title, time: activity.time, type: activity.type, note: activity.note, done: activity.done },
    { dayIndex: 1, title: '渡月桥', time: null, type: 'sightseeing', note: null, done: false },
  );
});

test('demo createTrip rejects a trip beyond 4 MB without leftovers', async () => {
  const { post, tripBody, trips } = await demoClient();
  const before = trips();
  const result = await post('/api/trips', {
    ...tripBody,
    note: '字'.repeat(Math.floor(TRIP_BYTE_LIMIT / 3)),
    activities: activities(3),
  });
  assert.equal(result.ok, false);
  assert.equal(result.status, 413);
  assert.equal(result.code, 'trip_too_large');
  assert.match(result.message, /4 MB/);
  assert.deepEqual(trips(), before);
});

test('demo batch activities append atomically and keep the legacy single-activity route', async () => {
  const { api, post, tripBody, trips } = await demoClient();
  const created = await post('/api/trips', tripBody);
  const tripId = plain(created.data.trip).id;
  const path = '/api/trips/' + encodeURIComponent(tripId) + '/activities/batch';

  const first = await post(path, { activities: activities(5) });
  assert.equal(first.ok, true, first.message);
  assert.equal(plain(first.data.activities).length, 5);
  assert.equal(plain(first.data.trip).activities.length, 5);

  const added = await post(path, { activities: activities(2) });
  assert.equal(added.ok, true, added.message);
  const afterAdded = plain(added.data.trip);
  assert.equal(afterAdded.activities.length, 7);
  assert.deepEqual(plain((await api.TW.get('/api/trips/' + encodeURIComponent(tripId))).trip), afterAdded);

  const before = trips();
  const bad = activities(10);
  bad[9] = { dayIndex: 0, title: '' };
  const rejected = await post(path, { activities: bad });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.status, 400);
  assert.deepEqual(trips(), before);

  for (const body of [{}, { activities: [] }, { activities: 'nope' }, { activities: activities(MAX_ACTIVITIES + 1) }]) {
    const result = await post(path, body);
    assert.equal(result.ok, false, JSON.stringify(body).slice(0, 40));
    assert.equal(result.status, 400);
  }
  assert.deepEqual(trips(), before);

  const nearCap = await post('/api/trips', { ...tripBody, note: 'x'.repeat(TRIP_BYTE_LIMIT - 2048) });
  assert.equal(nearCap.ok, true, nearCap.message);
  const nearCapId = plain(nearCap.data.trip).id;
  const beforeNearCap = trips();
  const oversized = await post('/api/trips/' + encodeURIComponent(nearCapId) + '/activities/batch', { activities: activities(30) });
  assert.equal(oversized.ok, false);
  assert.equal(oversized.status, 413);
  assert.equal(oversized.code, 'trip_too_large');
  assert.deepEqual(trips(), beforeNearCap);

  // 旧接口仍然可用，且批量写入的活动与单条活动形状一致。
  const single = await post('/api/trips/' + encodeURIComponent(tripId) + '/activities', { dayIndex: 0, title: '单条', time: '上午' });
  assert.equal(single.ok, true, single.message);
  assert.equal(plain(single.data.activity).time, '上午');
});

test('demo batch rejects unknown trips before validating its payload', async () => {
  const { post } = await demoClient();
  const missing = await post('/api/trips/missing/activities/batch', { activities: activities(1) });
  assert.equal(missing.ok, false);
  assert.equal(missing.status, 404);
  // 行程不存在时先回 404（与服务端 tripGuard 在归一化之前一致）。
  const missingSized = await post('/api/trips/missing/activities/batch', { activities: [{ dayIndex: 0, title: 'x', note: '字'.repeat(Math.floor(TRIP_BYTE_LIMIT / 3)) }] });
  assert.equal(missingSized.ok, false);
  assert.equal(missingSized.status, 404);
});

// ---------------------------------------------------------------------------
// 真实数据库（TEST_DATABASE_URL）
// ---------------------------------------------------------------------------
// 数据库 helper 依赖 pg / mysql2；本地没装 node_modules 或没配 TEST_DATABASE_URL 时
// 只跳过这一段，上面的纯 JS 演示用例照样能跑。CI（CI=true）不允许静默跳过。

function registerDatabaseTests() {
  let helpers;
  try {
    helpers = {
      db: require('./helpers/db'),
      server: require('./helpers/server'),
      store: require('../src/store'),
    };
  } catch (err) {
    if (process.env.CI === 'true' || process.env.CI === '1') throw err;
    process.stderr.write(`\n${'!'.repeat(8)} 跳过数据库测试：无法加载数据库依赖（${err.message}） ${'!'.repeat(8)}\n\n`);
    return;
  }
  if (helpers.db.bailWithoutDatabase()) return;
  const { startServer } = helpers.server;
  const { openStore } = helpers.store;

  async function setup(t, initialData = null) {
    const account = 'trip-batch@example.com';
    const server = await startServer({ seed: { admins: [{ account, password: '123456' }] } }, initialData);
    t.after(() => server.stop());
    let token;
    async function api(method, pathname, body) {
      const result = await fetch(server.base + pathname, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: result.status, body: await result.json().catch(() => ({})) };
    }
    const login = await api('POST', '/api/auth/login', { account, password: '123456' });
    assert.equal(login.status, 200);
    token = login.body.access_token;
    assert.ok(token);
    async function persistedAll() {
      const reader = openStore(server.database);
      try {
        await reader.connect({ timeoutMs: 10000, retryMs: 200 });
        return (await reader.readAll()).trips;
      } finally { await reader.close(); }
    }
    async function persisted(id) {
      return (await persistedAll()).find((trip) => trip.id === id);
    }
    const tripBody = { title: '批量导入', destination: '京都', startDate: '2090-01-01', endDate: '2090-01-10' };
    return { server, api, persistedAll, persisted, tripBody };
  }

  test('createTrip persists 60 activities and members atomically through SQL and restart', async (t) => {
    const { server, api, persisted, tripBody } = await setup(t);
    const acts = activities(60);
    const created = await api('POST', '/api/trips', { ...tripBody, members: [' 林夏 ', '', '阿哲'], activities: acts });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const trip = created.body.trip;
    assert.equal(trip.activities.length, 60);
    assert.deepEqual(trip.members, ['林夏', '阿哲']);
    assert.deepEqual(trip.activities.map((a) => a.title), acts.map((a) => a.title));
    assert.ok(trip.activities.every((a) => a.done === false && /^[0-9a-f-]{36}$/.test(a.id)));

    assert.deepEqual(await persisted(trip.id), trip);
    assert.deepEqual((await api('GET', `/api/trips/${trip.id}`)).body.trip, trip);

    await server.restart();
    assert.deepEqual((await api('GET', `/api/trips/${trip.id}`)).body.trip, trip);
    assert.deepEqual(await persisted(trip.id), trip);
    assert.equal((await api('GET', '/api/health')).status, 200);
  });

  test('createTrip keeps the legacy response and defaults when activities are omitted', async (t) => {
    const { api, persisted, tripBody } = await setup(t);
    const created = await api('POST', '/api/trips', tripBody);
    assert.equal(created.status, 201);
    assert.deepEqual(Object.keys(created.body), ['trip']);
    assert.deepEqual(created.body.trip.activities, []);
    assert.deepEqual(created.body.trip.members, []);
    assert.deepEqual(await persisted(created.body.trip.id), created.body.trip);
  });

  test('createTrip rolls back the whole request when the 10th activity is invalid', async (t) => {
    const { server, api, persistedAll, tripBody } = await setup(t);
    const before = await persistedAll();
    const acts = activities(60);
    acts[9] = { dayIndex: 0, title: '   ' };
    const rejected = await api('POST', '/api/trips', { ...tripBody, activities: acts });
    assert.equal(rejected.status, 400);
    assert.equal(rejected.body.error, 'invalid_request');
    assert.deepEqual((await api('GET', '/api/trips')).body.trips, []);
    assert.deepEqual(await persistedAll(), before);
    await server.restart();
    assert.deepEqual((await api('GET', '/api/trips')).body.trips, []);
  });

  test('createTrip rejects an oversized HTTP body without creating any trip', async (t) => {
    const { server, api, persistedAll, tripBody } = await setup(t);
    const before = await persistedAll();
    // server.js 单请求体上限为 1 MB（readBody）；超过时在落库前拒绝且不留脏数据。
    const huge = [{ dayIndex: 0, title: 'x', note: '字'.repeat(Math.floor((1024 * 1024) / 3) + 100) }];
    let status = null;
    try {
      const rejected = await api('POST', '/api/trips', { ...tripBody, activities: huge });
      status = rejected.status;
    } catch (_) {
      // req.destroy() 在 Windows/Linux 上可能先于响应关闭连接，属预期拒绝。
      status = 413;
    }
    assert.equal(status, 413);
    assert.deepEqual((await api('GET', '/api/trips')).body.trips, []);
    assert.deepEqual(await persistedAll(), before);
    assert.equal(server.child.exitCode, null, 'the process must stay up');
    await server.restart();
    assert.deepEqual((await api('GET', '/api/trips')).body.trips, []);
  });

  test('createTrip rejects malformed activity batches and members with 400', async (t) => {
    const { api, persistedAll, tripBody } = await setup(t);
    const cases = [
      { ...tripBody, activities: 'nope' },
      { ...tripBody, activities: activities(MAX_ACTIVITIES + 1) },
      { ...tripBody, activities: [{ dayIndex: 0, title: 'x', type: 'other' }] },
      { ...tripBody, members: 'nope' },
      { ...tripBody, members: ['林夏', 1] },
    ];
    for (const body of cases) {
      const rejected = await api('POST', '/api/trips', body);
      assert.equal(rejected.status, 400, JSON.stringify(body).slice(0, 80));
      assert.equal(rejected.body.error, 'invalid_request');
    }
    assert.deepEqual(await persistedAll(), []);
  });

  test('batch activities append atomically, persist across restart and validate bounds', async (t) => {
    const { server, api, persisted, tripBody } = await setup(t);
    const created = await api('POST', '/api/trips', tripBody);
    assert.equal(created.status, 201);
    const tripId = created.body.trip.id;
    const batch = `/api/trips/${tripId}/activities/batch`;

    const added = await api('POST', batch, { activities: activities(60) });
    assert.equal(added.status, 201, JSON.stringify(added.body).slice(0, 200));
    assert.equal(added.body.activities.length, 60);
    assert.equal(added.body.trip.activities.length, 60);
    assert.deepEqual(await persisted(tripId), added.body.trip);

    const second = await api('POST', batch, { activities: activities(5) });
    assert.equal(second.status, 201);
    assert.equal(second.body.trip.activities.length, 65);
    assert.deepEqual(await persisted(tripId), second.body.trip);

    await server.restart();
    assert.deepEqual((await api('GET', `/api/trips/${tripId}`)).body.trip, second.body.trip);
    assert.deepEqual(await persisted(tripId), second.body.trip);
  });

  test('batch activities roll back the whole request when one item is invalid', async (t) => {
    const { server, api, persisted, tripBody } = await setup(t);
    const created = await api('POST', '/api/trips', tripBody);
    const tripId = created.body.trip.id;
    const batch = `/api/trips/${tripId}/activities/batch`;
    assert.equal((await api('POST', batch, { activities: activities(3) })).status, 201);
    const before = (await api('GET', `/api/trips/${tripId}`)).body.trip;

    const bad = activities(10);
    bad[9] = { dayIndex: 0, title: '' };
    const rejected = await api('POST', batch, { activities: bad });
    assert.equal(rejected.status, 400);
    assert.equal(rejected.body.error, 'invalid_request');
    assert.deepEqual((await api('GET', `/api/trips/${tripId}`)).body.trip, before);
    assert.deepEqual(await persisted(tripId), before);
    await server.restart();
    assert.deepEqual((await api('GET', `/api/trips/${tripId}`)).body.trip, before);
  });

  test('batch activities reject empty, oversized and too-large payloads without changes', async (t) => {
    const nearCapTrip = {
      id: 'batch-cap-trip',
      userId: 'seed-admin-trip-batch@example.com',
      title: '接近上限的行程',
      destination: '京都',
      startDate: '2090-01-01',
      endDate: '2090-01-10',
      note: 'x'.repeat(TRIP_BYTE_LIMIT - 2048),
      budget: null,
      activities: [],
      todos: [],
      packing: [],
      expenses: [],
      bookings: [],
      journal: [],
      members: [],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const { server, api, persisted } = await setup(t, { trips: [nearCapTrip] });
    const tripId = nearCapTrip.id;
    const batch = `/api/trips/${tripId}/activities/batch`;
    const before = (await api('GET', `/api/trips/${tripId}`)).body.trip;

    for (const body of [{}, { activities: [] }, { activities: 'nope' }, { activities: activities(MAX_ACTIVITIES + 1) }]) {
      const rejected = await api('POST', batch, body);
      assert.equal(rejected.status, 400, JSON.stringify(body).slice(0, 40));
      assert.equal(rejected.body.error, 'invalid_request');
    }
    assert.deepEqual((await api('GET', `/api/trips/${tripId}`)).body.trip, before);
    assert.deepEqual(await persisted(tripId), before);

    // 小请求体（~4 KB）即可让完整行程突破 4 MB 上限，精确覆盖 tripTooLarge 413 分支而不撞 1 MB HTTP 限制。
    const oversized = await api('POST', batch, { activities: activities(30) });
    assert.equal(oversized.status, 413);
    assert.equal(oversized.body.error, 'trip_too_large');
    assert.match(oversized.body.error_description, /4 MB/);
    assert.deepEqual((await api('GET', `/api/trips/${tripId}`)).body.trip, before);
    assert.deepEqual(await persisted(tripId), before);
    assert.equal(server.child.exitCode, null, 'the process must stay up');
    await server.restart();
    assert.deepEqual((await api('GET', `/api/trips/${tripId}`)).body.trip, before);
  });

  test('batch activities require an existing trip', async (t) => {
    const { api } = await setup(t);
    assert.equal((await api('POST', '/api/trips/missing/activities/batch', { activities: activities(1) })).status, 404);
  });
}

registerDatabaseTests();
