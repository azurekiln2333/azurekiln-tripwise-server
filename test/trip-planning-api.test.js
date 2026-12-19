'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const TRIP_BYTE_LIMIT = 4 * 1024 * 1024;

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
    console.error(`\n!!!!!!!! 跳过数据库测试：无法加载数据库依赖（${err.message}） !!!!!!!!\n`);
    return;
  }

  const { bailWithoutDatabase } = helpers.db;
  if (bailWithoutDatabase()) return;

  const { startServer } = helpers.server;
  const { openStore } = helpers.store;

  const ACCOUNT = 'trip-planning-api@example.com';

  async function setup(t, initialData = null) {
    const server = await startServer({ seed: { admins: [{ account: ACCOUNT, password: '123456' }] } }, initialData);
    t.after(() => server.stop());
    let token;
    async function api(method, pathname, body) {
      const response = await fetch(server.base + pathname, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    }
    const login = await api('POST', '/api/auth/login', { account: ACCOUNT, password: '123456' });
    assert.equal(login.status, 200);
    token = login.body.access_token;
    assert.ok(token);

    async function createTrip(fields = {}) {
      const res = await api('POST', '/api/trips', {
        title: '江浙沪对齐测试',
        destination: '上海',
        startDate: '2026-08-01',
        endDate: '2026-08-04',
        ...fields,
      });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      return res.body.trip;
    }

    async function persisted(id) {
      const reader = openStore(server.database);
      try {
        await reader.connect({ timeoutMs: 10000, retryMs: 200 });
        return (await reader.readAll()).trips.find((trip) => trip.id === id);
      } finally {
        await reader.close();
      }
    }

    return { server, api, createTrip, persisted };
  }

  test('app-aligned activity types and legacy activities persist through SQL and restart', async (t) => {
    const { server, api, createTrip, persisted } = await setup(t);
    const created = await createTrip({
      members: [' 林夏 ', '阿哲'],
      activities: [
        {
          dayIndex: 0,
          title: '杭州东站',
          type: 'location',
          locationTag: '高铁站',
          address: '杭州市上城区全福桥路',
          description: '出发集合点',
          time: '08:00',
          longitude: 120.2126,
          latitude: 30.2909,
          placeId: 'poi-hzd',
          note: '西进站口',
        },
        {
          dayIndex: 0,
          title: '高铁',
          type: 'transport',
          fromLocation: '杭州东站',
          toLocation: '上海虹桥站',
          vehicleNumber: 'G103',
          departureDate: '2026-08-01',
          arrivalDate: '2026-08-02',
          departureTime: '08:30',
          arrivalTime: '10:15',
          description: '跨天联程测试',
        },
      ],
    });
    assert.deepEqual(created.members, ['林夏', '阿哲']);
    assert.equal(created.activities.length, 2);
    assert.equal(created.activities[0].type, 'location');
    assert.equal(created.activities[0].locationTag, 'highSpeedRail');
    assert.equal(created.activities[0].longitude, 120.2126);
    assert.equal(created.activities[0].latitude, 30.2909);
    assert.equal(created.activities[0].placeId, 'poi-hzd');
    assert.equal(created.activities[1].fromLocation, '杭州东站');
    assert.equal(created.activities[1].toLocation, '上海虹桥站');
    assert.equal(created.activities[1].vehicleNumber, 'G103');
    assert.equal(created.activities[1].departureDate, '2026-08-01');
    assert.equal(created.activities[1].arrivalDate, '2026-08-02');
    assert.equal(created.activities[1].departureTime, '08:30');
    assert.equal(created.activities[1].arrivalTime, '10:15');
    assert.equal(created.activities[1].time, null);

    const hotel = await api('POST', `/api/trips/${created.id}/activities`, {
      dayIndex: 1,
      title: '外滩华尔道夫',
      type: 'hotel',
      address: '中山东一路 2 号',
      checkInTime: '15:00',
      checkOutTime: '12:00',
    });
    assert.equal(hotel.status, 201, JSON.stringify(hotel.body));
    assert.equal(hotel.body.activity.checkInTime, '15:00');
    assert.equal(hotel.body.activity.checkOutTime, '12:00');

    const batch = await api('POST', `/api/trips/${created.id}/activities/batch`, {
      activities: [
        {
          dayIndex: 1,
          title: '豫园',
          type: 'sightseeing',
          address: '福佑路 168 号',
          time: '16:00',
          ticketInfo: {
            price: 40,
            currency: 'cny',
            validFrom: '2026-08-01',
            validUntil: '2026-08-31',
            reservationRequired: true,
            reservationAdvanceDays: 3,
          },
        },
        // 兼容旧版：任意文本 time 与无扩展键。
        { dayIndex: 2, title: '外滩晨跑', time: '上午' },
      ],
    });
    assert.equal(batch.status, 201, JSON.stringify(batch.body));
    assert.deepEqual(batch.body.activities[0].ticketInfo, {
      price: 40,
      currency: 'CNY',
      validFrom: '2026-08-01',
      validUntil: '2026-08-31',
      reservationRequired: true,
      reservationAdvanceDays: 3,
    });
    assert.equal(batch.body.activities[1].time, '上午');
    assert.equal('address' in batch.body.activities[1], false);
    assert.equal('ticketInfo' in batch.body.activities[1], false);

    const latest = (await api('GET', `/api/trips/${created.id}`)).body.trip;
    assert.deepEqual(await persisted(created.id), latest);

    await server.restart();
    const afterRestart = (await api('GET', `/api/trips/${created.id}`)).body.trip;
    assert.deepEqual(afterRestart, latest);
  });

  test('invalid extension fields are rejected with 400 without mutating the database', async (t) => {
    const { server, api, createTrip, persisted } = await setup(t);
    const trip = await createTrip();
    const before = (await api('GET', `/api/trips/${trip.id}`)).body.trip;

    const badPayloads = [
      { dayIndex: 0, title: '坏标签', type: 'location', locationTag: 'spaceport' },
      { dayIndex: 0, title: '日期倒挂', type: 'transport', departureDate: '2026-08-02', arrivalDate: '2026-08-01' },
      { dayIndex: 0, title: '时间倒挂', type: 'transport', departureDate: '2026-08-01', arrivalDate: '2026-08-01', departureTime: '14:00', arrivalTime: '12:00' },
      { dayIndex: 0, title: '入住时间错', type: 'hotel', checkInTime: '25:00' },
      { dayIndex: 0, title: '退房时间错', type: 'hotel', checkOutTime: '9:30' },
      { dayIndex: 0, title: '半个坐标', longitude: 120.2 },
      { dayIndex: 0, title: '越界坐标', longitude: 181, latitude: 30 },
      { dayIndex: 0, title: '负票价', type: 'sightseeing', ticketInfo: { price: -1 } },
      { dayIndex: 0, title: '票期倒挂', type: 'sightseeing', ticketInfo: { validFrom: '2026-08-10', validUntil: '2026-08-01' } },
      { dayIndex: 0, title: '预约天数错', type: 'sightseeing', ticketInfo: { reservationRequired: true, reservationAdvanceDays: 0 } },
    ];

    for (const payload of badPayloads) {
      const single = await api('POST', `/api/trips/${trip.id}/activities`, payload);
      assert.equal(single.status, 400, JSON.stringify(payload));
      assert.equal(single.body.error, 'invalid_request');
    }

    const badBatch = await api('POST', `/api/trips/${trip.id}/activities/batch`, {
      activities: [
        { dayIndex: 0, title: '合法景点' },
        { dayIndex: 0, title: '非法酒店', type: 'hotel', checkInTime: 'bad' },
      ],
    });
    assert.equal(badBatch.status, 400);
    assert.deepEqual((await api('GET', `/api/trips/${trip.id}`)).body.trip, before);
    assert.deepEqual(await persisted(trip.id), before);

    await server.restart();
    assert.deepEqual((await api('GET', `/api/trips/${trip.id}`)).body.trip, before);
  });

  test('PUT activity patches all fields, clears optional keys and moves across days with order updates', async (t) => {
    const { server, api, createTrip, persisted } = await setup(t);
    const trip = await createTrip();
    const first = (await api('POST', `/api/trips/${trip.id}/activities`, {
      dayIndex: 0,
      title: '清水寺',
      time: '09:00',
      type: 'sightseeing',
      address: '东山区',
      ticketInfo: { price: 400, currency: 'JPY' },
    })).body.activity;
    const second = (await api('POST', `/api/trips/${trip.id}/activities`, {
      dayIndex: 0,
      title: '锦市场',
      time: '11:30',
      type: 'food',
      address: '中京区',
    })).body.activity;

    const ordered = await api('PUT', `/api/trips/${trip.id}/days/0/order`, {
      activityIds: [second.id, first.id],
    });
    assert.equal(ordered.status, 200);
    assert.deepEqual(ordered.body.trip.dayActivityOrder, { 0: [second.id, first.id] });

    const moved = await api('PUT', `/api/trips/${trip.id}/activities/${first.id}`, {
      dayIndex: 2,
      title: '清水寺夜游',
      longitude: 135.785,
      latitude: 34.9949,
      done: true,
    });
    assert.equal(moved.status, 200, JSON.stringify(moved.body));
    assert.equal(moved.body.activity.dayIndex, 2);
    assert.equal(moved.body.activity.title, '清水寺夜游');
    assert.equal(moved.body.activity.time, '09:00', 'unpatched fields must stay intact');
    assert.deepEqual(moved.body.activity.ticketInfo, {
      price: 400, currency: 'JPY', reservationRequired: false, reservationAdvanceDays: 0,
    });
    assert.equal(moved.body.activity.longitude, 135.785);
    assert.equal(moved.body.activity.done, true);

    const afterMove = (await api('GET', `/api/trips/${trip.id}`)).body.trip;
    assert.deepEqual(afterMove.dayActivityOrder, { 0: [second.id], 2: [first.id] });

    // 空字符串与 null 都能清空可选扩展字段。
    const cleared = await api('PUT', `/api/trips/${trip.id}/activities/${first.id}`, {
      address: '',
      ticketInfo: null,
      longitude: null,
      latitude: null,
    });
    assert.equal(cleared.status, 200, JSON.stringify(cleared.body));
    assert.equal('address' in cleared.body.activity, false);
    assert.equal('ticketInfo' in cleared.body.activity, false);
    assert.equal('longitude' in cleared.body.activity, false);
    assert.equal('latitude' in cleared.body.activity, false);

    // 404 与 400 均不改库。
    const beforeBad = (await api('GET', `/api/trips/${trip.id}`)).body.trip;
    assert.equal((await api('PUT', `/api/trips/${trip.id}/activities/missing`, { title: 'x' })).status, 404);
    assert.equal((await api('PUT', `/api/trips/${trip.id}/activities/${first.id}`, { longitude: 999, latitude: 10 })).status, 400);
    assert.deepEqual(await persisted(trip.id), beforeBad);

    await server.restart();
    assert.deepEqual((await api('GET', `/api/trips/${trip.id}`)).body.trip, beforeBad);
  });

  test('day order persists, delete prunes order, invalid order returns 400 and 4 MB cap returns 413', async (t) => {
    const nearCapTrip = {
      id: 'planning-order-cap',
      userId: `seed-admin-${ACCOUNT}`,
      title: '接近上限',
      destination: '京都',
      startDate: '2026-08-01',
      endDate: '2026-08-03',
      note: 'x'.repeat(TRIP_BYTE_LIMIT - 256),
      budget: null,
      activities: [
        { id: 'a1', dayIndex: 0, title: '项一', time: '09:00', type: 'sightseeing', note: null, done: false },
        { id: 'a2', dayIndex: 0, title: '项二', time: '10:00', type: 'food', note: null, done: false },
      ],
      todos: [],
      packing: [],
      expenses: [],
      bookings: [],
      journal: [],
      members: [],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const { server, api, createTrip, persisted } = await setup(t, { trips: [nearCapTrip] });

    // 先测普通行程的顺序持久化、去重、删除清理与 400。
    const trip = await createTrip();
    const a = (await api('POST', `/api/trips/${trip.id}/activities`, { dayIndex: 0, title: '第一项', time: '09:00' })).body.activity;
    const b = (await api('POST', `/api/trips/${trip.id}/activities`, { dayIndex: 0, title: '第二项', time: '10:00' })).body.activity;

    const saved = await api('PUT', `/api/trips/${trip.id}/days/0/order`, {
      activityIds: [b.id, 'foreign-id', b.id, a.id],
    });
    assert.equal(saved.status, 200);
    assert.deepEqual(saved.body.trip.dayActivityOrder, { 0: [b.id, a.id] });

    for (const [path, body] of [
      [`/api/trips/${trip.id}/days/9/order`, { activityIds: [a.id] }],
      [`/api/trips/${trip.id}/days/-1/order`, { activityIds: [a.id] }],
      [`/api/trips/${trip.id}/days/abc/order`, { activityIds: [a.id] }],
      [`/api/trips/${trip.id}/days/0/order`, { activityIds: [123] }],
      [`/api/trips/${trip.id}/days/0/order`, {}],
    ]) {
      assert.equal((await api('PUT', path, body)).status, 400, path);
    }

    assert.equal((await api('DELETE', `/api/trips/${trip.id}/activities/${b.id}`)).status, 200);
    const afterOneDel = (await api('GET', `/api/trips/${trip.id}`)).body.trip;
    assert.deepEqual(afterOneDel.dayActivityOrder, { 0: [a.id] });

    await server.restart();
    assert.deepEqual((await api('GET', `/api/trips/${trip.id}`)).body.trip, afterOneDel);

    assert.equal((await api('DELETE', `/api/trips/${trip.id}/activities/${a.id}`)).status, 200);
    const afterAllDel = (await api('GET', `/api/trips/${trip.id}`)).body.trip;
    assert.equal('dayActivityOrder' in afterAllDel, false);

    // 接近 4 MB 上限时写大数组顺序触发 413 且不改库。
    const beforeCap = (await api('GET', `/api/trips/${nearCapTrip.id}`)).body.trip;
    const tooBig = await api('PUT', `/api/trips/${nearCapTrip.id}/days/0/order`, {
      activityIds: ['a2', 'a1'],
    });
    // candidate 增加了 dayActivityOrder + updatedAt 字节，确保在超限时返回 413 或未超限时合法；再补一个保证超限的场景：
    if (tooBig.status === 200) {
      // 若恰好未越界，用大 patch 精确触发 413。
      const oversizePatch = await api('PUT', `/api/trips/${nearCapTrip.id}/activities/a1`, {
        description: '字'.repeat(120),
      });
      assert.equal(oversizePatch.status, 413);
      assert.equal(oversizePatch.body.error, 'trip_too_large');
    } else {
      assert.equal(tooBig.status, 413);
      assert.equal(tooBig.body.error, 'trip_too_large');
      assert.deepEqual(await persisted(nearCapTrip.id), beforeCap);
    }
    assert.equal(server.child.exitCode, null);
  });

  test('swap days and trip startDate shift keep transport dates and orders aligned across restart', async (t) => {
    const { server, api, createTrip, persisted } = await setup(t);
    const trip = await createTrip({ startDate: '2026-08-01', endDate: '2026-08-05' });

    const train = (await api('POST', `/api/trips/${trip.id}/activities`, {
      dayIndex: 0,
      title: '夜行高铁',
      type: 'transport',
      fromLocation: '北京南',
      toLocation: '上海虹桥',
      departureDate: '2026-08-01',
      arrivalDate: '2026-08-02',
      departureTime: '22:00',
      arrivalTime: '06:10',
    })).body.activity;
    const spot = (await api('POST', `/api/trips/${trip.id}/activities`, {
      dayIndex: 2,
      title: '迪士尼',
      time: '09:00',
    })).body.activity;
    assert.equal((await api('PUT', `/api/trips/${trip.id}/days/0/order`, { activityIds: [train.id] })).status, 200);
    assert.equal((await api('PUT', `/api/trips/${trip.id}/days/2/order`, { activityIds: [spot.id] })).status, 200);

    // 非法交换参数回 400 且不改库。
    const beforeSwap = (await api('GET', `/api/trips/${trip.id}`)).body.trip;
    for (const body of [{ dayA: 0, dayB: 0 }, { dayA: '0', dayB: 2 }, { dayA: 0, dayB: 9 }, { dayA: -1, dayB: 1 }]) {
      const bad = await api('POST', `/api/trips/${trip.id}/days/swap`, body);
      assert.equal(bad.status, 400, JSON.stringify(body));
      assert.equal(bad.body.error, 'invalid_request');
    }
    assert.deepEqual(await persisted(trip.id), beforeSwap);

    // 交换 Day 1 (0) 与 Day 3 (2)：交通日期顺延 +2 天，自定义顺序同步交换。
    const swapped = await api('POST', `/api/trips/${trip.id}/days/swap`, { dayA: 0, dayB: 2 });
    assert.equal(swapped.status, 200, JSON.stringify(swapped.body));
    const movedTrain = swapped.body.trip.activities.find((a) => a.id === train.id);
    const movedSpot = swapped.body.trip.activities.find((a) => a.id === spot.id);
    assert.equal(movedTrain.dayIndex, 2);
    assert.equal(movedTrain.departureDate, '2026-08-03');
    assert.equal(movedTrain.arrivalDate, '2026-08-04');
    assert.equal(movedSpot.dayIndex, 0);
    // 交换后旧自定义顺序失效并随 cleanDayActivityOrder 清理（对齐 App swapDayActivities）。
    assert.equal('dayActivityOrder' in swapped.body.trip, false);

    // 修改行程 startDate（顺延 7 天）：交通日期同步顺延 7 天。
    const shifted = await api('PUT', `/api/trips/${trip.id}`, {
      startDate: '2026-08-08',
      endDate: '2026-08-12',
    });
    assert.equal(shifted.status, 200, JSON.stringify(shifted.body));
    const shiftedTrain = shifted.body.trip.activities.find((a) => a.id === train.id);
    assert.equal(shiftedTrain.departureDate, '2026-08-10');
    assert.equal(shiftedTrain.arrivalDate, '2026-08-11');
    assert.deepEqual(await persisted(trip.id), shifted.body.trip);

    await server.restart();
    assert.deepEqual((await api('GET', `/api/trips/${trip.id}`)).body.trip, shifted.body.trip);
  });
}

registerDatabaseTests();
