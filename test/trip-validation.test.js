'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./helpers/server');
const { bailWithoutDatabase } = require('./helpers/db');
const { openStore } = require('../src/store');

if (bailWithoutDatabase()) return;

async function setup(t, initialData = null) {
  const account = 'trip-validation@example.com';
  const server = await startServer({ seed: { admins: [{ account, password: '123456' }] } }, initialData);
  t.after(() => server.stop());
  let token;
  async function api(method, pathname, body) {
    const response = await fetch(server.base + pathname, {
      method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }
  const login = await api('POST', '/api/auth/login', { account, password: '123456' });
  assert.equal(login.status, 200);
  token = login.body.access_token;
  assert.ok(token);
  async function create(fields = {}) {
    const result = await api('POST', '/api/trips', {
      title: '日期回归', destination: '京都', startDate: '2090-01-01', endDate: '2090-01-10', ...fields,
    });
    assert.equal(result.status, 201);
    return result.body.trip;
  }
  async function persisted(id) {
    const reader = openStore(server.database);
    try {
      await reader.connect({ timeoutMs: 10000, retryMs: 200 });
      return (await reader.readAll()).trips.find((trip) => trip.id === id);
    } finally { await reader.close(); }
  }
  return { server, api, create, persisted };
}

test('ordinary trip date edits retain civil date strings through SQL and restart', async (t) => {
  const { server, api, create, persisted } = await setup(t);
  const trip = await create();
  const updated = await api('PUT', `/api/trips/${trip.id}`, {
    startDate: '2090-01-03T15:30:00+08:00', endDate: '2090-01-12T08:00:00Z',
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.trip.startDate, '2090-01-03');
  assert.equal(updated.body.trip.endDate, '2090-01-12');
  assert.deepEqual(await persisted(trip.id), updated.body.trip);
  assert.deepEqual((await api('GET', `/api/trips/${trip.id}`)).body.trip, updated.body.trip);
  await server.restart();
  assert.deepEqual((await api('GET', `/api/trips/${trip.id}`)).body.trip, updated.body.trip);
  const noteOnly = await api('PUT', `/api/trips/${trip.id}`, { note: '只改备注' });
  assert.equal(noteOnly.status, 200);
  assert.equal(noteOnly.body.trip.startDate, '2090-01-03');
  assert.equal(noteOnly.body.trip.endDate, '2090-01-12');
});

test('ordinary date edits keep upcoming and past trip lists sortable before restart', async (t) => {
  const { server, api, create } = await setup(t);
  const first = await create();
  const second = await create({ startDate: '2090-01-02', endDate: '2090-01-08' });
  assert.equal((await api('PUT', `/api/trips/${first.id}`, { startDate: '2090-01-03' })).status, 200);
  const upcoming = await api('GET', '/api/trips?scope=upcoming');
  assert.equal(upcoming.status, 200);
  assert.deepEqual(upcoming.body.trips.map((trip) => trip.id), [second.id, first.id]);
  assert.equal((await api('PUT', `/api/trips/${first.id}`, { startDate: '2000-01-01', endDate: '2000-01-10' })).status, 200);
  assert.equal((await api('PUT', `/api/trips/${second.id}`, { startDate: '2000-01-02', endDate: '2000-01-08' })).status, 200);
  const past = await api('GET', '/api/trips?scope=past');
  assert.equal(past.status, 200);
  assert.deepEqual(past.body.trips.map((trip) => trip.id), [first.id, second.id]);
  await server.restart();
  assert.deepEqual((await api('GET', '/api/trips?scope=past')).body.trips, past.body.trips);
});

for (const [field, value] of [['startDate', '2090-01-11'], ['endDate', '2089-12-31']]) {
  test(`partial ${field} cannot cross the stored opposite date`, async (t) => {
    const { server, api, create, persisted } = await setup(t);
    const trip = await create();
    const rejected = await api('PUT', `/api/trips/${trip.id}`, { [field]: value, note: '不可写入' });
    assert.equal(rejected.status, 400);
    assert.equal(rejected.body.error, 'invalid_request');
    assert.deepEqual((await api('GET', `/api/trips/${trip.id}`)).body.trip, trip);
    assert.deepEqual(await persisted(trip.id), trip);
    await server.restart();
    assert.deepEqual((await api('GET', `/api/trips/${trip.id}`)).body.trip, trip);
    const sameDay = await api('PUT', `/api/trips/${trip.id}`, { [field]: field === 'startDate' ? trip.endDate : trip.startDate });
    assert.equal(sameDay.status, 200);
    assert.equal(sameDay.body.trip.startDate, sameDay.body.trip.endDate);
  });
}

const PACKING_NAMES = [
  '身份证 / 护照', '充电器与充电宝', '换洗衣物', '舒适步行鞋', '洗漱包',
  '常用药', '防晒霜', '雨伞', '水杯', '相机 / 存储卡',
];
const TRIP_BYTE_LIMIT = 4 * 1024 * 1024;
const bytes = (value) => Buffer.byteLength(JSON.stringify(value));

function packingFixture(character, expandedBytes) {
  const trip = {
    id: 'packing-boundary', userId: 'seed-admin-trip-validation@example.com',
    title: '行李边界', destination: '京都', startDate: '2090-01-01', endDate: '2090-01-10',
    note: '', budget: null, activities: [], todos: [],
    packing: [{ id: 'existing-passport', name: PACKING_NAMES[0], done: true },
      { id: 'custom-item', name: '手绘地图', done: true }],
    expenses: [], bookings: [], journal: [], members: [],
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  };
  // UUID 与 ISO 时间长度固定；按完整最终记录分配字节，不把请求体当作新增行李。
  const expanded = { ...trip, packing: [...trip.packing, ...PACKING_NAMES.slice(1).map((name) => ({
    id: '00000000-0000-4000-8000-000000000000', name, done: false,
  }))] };
  const remaining = expandedBytes - bytes(expanded);
  const width = Buffer.byteLength(character);
  trip.note = character.repeat(Math.floor(remaining / width)) + 'x'.repeat(remaining % width);
  assert.equal(bytes({ ...expanded, note: trip.note }), expandedBytes);
  assert.ok(bytes(trip) < TRIP_BYTE_LIMIT);
  return trip;
}

for (const character of ['x', '字']) {
  for (const offset of [-1, 0, 1]) {
    test(`packing template checks complete UTF-8 record at cap ${offset} with ${character}`, async (t) => {
      const trip = packingFixture(character, TRIP_BYTE_LIMIT + offset);
      const { server, api, persisted } = await setup(t, { trips: [trip] });
      assert.deepEqual((await api('GET', `/api/trips/${trip.id}`)).body.trip, trip);
      const result = await api('POST', `/api/trips/${trip.id}/packing/template`, {});
      let expected = trip;
      if (offset > 0) {
        assert.equal(result.status, 413);
        assert.equal(result.body.error, 'trip_too_large');
        assert.match(result.body.error_description, /4 MB/);
      } else {
        assert.equal(result.status, 200);
        expected = result.body.trip;
        assert.equal(bytes(expected), TRIP_BYTE_LIMIT + offset);
        assert.deepEqual(expected.packing.slice(0, 2), trip.packing);
        assert.deepEqual(expected.packing.slice(2).map((item) => item.name), PACKING_NAMES.slice(1));
        assert.ok(expected.packing.slice(2).every((item) => item.done === false && /^[0-9a-f-]{36}$/.test(item.id)));
        assert.equal(new Set(expected.packing.map((item) => item.id)).size, expected.packing.length);
        const repeated = await api('POST', `/api/trips/${trip.id}/packing/template`, {});
        assert.equal(repeated.status, 200);
        assert.deepEqual(repeated.body.trip.packing, expected.packing);
        expected = repeated.body.trip;
        assert.equal(bytes(expected), TRIP_BYTE_LIMIT + offset);
      }
      assert.deepEqual((await api('GET', `/api/trips/${trip.id}`)).body.trip, expected);
      assert.deepEqual(await persisted(trip.id), expected);
      await server.restart();
      assert.deepEqual((await api('GET', `/api/trips/${trip.id}`)).body.trip, expected);
      assert.equal((await api('GET', '/api/health')).status, 200);
    });
  }
}

for (const [label, dates, message] of [
  ['start', { start: 'not-a-date', end: '2090-01-02' }, '开始日期无效'],
  ['end', { start: '2090-01-01', end: 'not-a-date' }, '结束日期无效'],
  ['both', { start: 'not-a-date', end: 'not-a-date' }, '开始日期无效'],
  ['non-string invalid value', { start: {}, end: 1e100 }, '开始日期无效'],
]) {
  test(`invalid booking ${label} returns 400 without changing live or persisted state`, async (t) => {
    const { server, api, create, persisted } = await setup(t);
    const trip = await create();
    const events = await api('GET', '/api/admin/events');
    assert.equal(events.status, 200);
    const result = await api('POST', `/api/trips/${trip.id}/bookings`, { title: '无效预订', ...dates });
    assert.equal(result.status, 400);
    assert.equal(result.body.error, 'invalid_request');
    assert.equal(result.body.error_description, message);
    assert.deepEqual((await api('GET', `/api/trips/${trip.id}`)).body.trip, trip);
    assert.deepEqual((await api('GET', '/api/trips')).body.trips, [trip]);
    assert.deepEqual((await api('GET', '/api/admin/events')).body, events.body);
    assert.deepEqual(await persisted(trip.id), trip);
    assert.equal((await api('GET', '/api/health')).status, 200);
    await server.restart();
    assert.deepEqual((await api('GET', `/api/trips/${trip.id}`)).body.trip, trip);
  });
}

test('booking dates retain omitted, nullable, valid and reversed-range behavior', async (t) => {
  const { server, api, create, persisted } = await setup(t);
  const trip = await create();
  const cases = [
    [{}, null, null],
    [{ start: null, end: null }, null, null],
    [{ start: '', end: '' }, null, null],
    [{ start: 0, end: false }, null, null],
    [{ start: '2031-02-03T09:45:00+08:00', end: '2031-02-03T05:30:00Z' },
      '2031-02-03T01:45:00.000Z', '2031-02-03T05:30:00.000Z'],
    [{ start: '2031-02-01', end: Date.UTC(2031, 1, 2) }, '2031-02-01T00:00:00.000Z', '2031-02-02T00:00:00.000Z'],
    [{ start: '2031-02-05', end: '2031-02-04' }, '2031-02-05T00:00:00.000Z', '2031-02-04T00:00:00.000Z'],
  ];
  const bookings = [];
  for (const [dates, start, end] of cases) {
    const result = await api('POST', `/api/trips/${trip.id}/bookings`, {
      type: 'hotel', title: ' 预订 ', provider: ' 酒店 ', confirmationNo: ' TEST ', note: ' 备注 ', ...dates,
    });
    assert.equal(result.status, 201);
    const booking = result.body.booking;
    assert.ok(booking.id);
    assert.deepEqual(booking, { id: booking.id, type: 'hotel', title: '预订', provider: '酒店',
      confirmationNo: 'TEST', start, end, note: '备注' });
    bookings.push(booking);
  }
  const current = (await api('GET', `/api/trips/${trip.id}`)).body.trip;
  assert.deepEqual(current.bookings, [5, 4, 6, 0, 1, 2, 3].map((index) => bookings[index]));
  assert.deepEqual(await persisted(trip.id), current);
  await server.restart();
  assert.deepEqual((await api('GET', `/api/trips/${trip.id}`)).body.trip, current);
});
