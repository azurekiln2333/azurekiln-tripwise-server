'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./helpers/server');
const { bailWithoutDatabase } = require('./helpers/db');
const { openStore } = require('../src/store');

if (bailWithoutDatabase()) return;

async function setup(t) {
  const account = 'trip-validation@example.com';
  const server = await startServer({ seed: { admins: [{ account, password: '123456' }] } });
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
