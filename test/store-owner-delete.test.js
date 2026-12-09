'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const databases = require('./helpers/db');
if (databases.bailWithoutDatabase()) return;

const db = require('../src/db');
const { openStore } = require('../src/store');

async function world(t, verify = true) {
  const database = await databases.createDatabase();
  const previous = { DATABASE_URL: process.env.DATABASE_URL, TRIPWISE_STORE_VERIFY: process.env.TRIPWISE_STORE_VERIFY };
  const reader = openStore(database.url);
  t.after(async () => {
    const errors = [];
    try {
      for (const close of [() => db.close(), () => reader.close(), () => database.drop()]) {
        try { await close(); } catch (error) { errors.push(error); }
      }
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
    }
    if (errors.length) throw new AggregateError(errors, 'Trip ownership fixture cleanup failed');
  });
  process.env.DATABASE_URL = database.url;
  process.env.TRIPWISE_STORE_VERIFY = verify ? '1' : '0';
  await db.init();
  await reader.connect();
  const owner = db.createUser({ account: 'owner@example.test' });
  const other = db.createUser({ account: 'other@example.test' });
  await db.flush();
  return { owner, other, read: () => reader.readAll() };
}

const trip = (id, userId) => ({
  id, userId, title: id, destination: 'test', startDate: '2030-01-01', endDate: '2030-01-02',
  updatedAt: '2030-01-01T00:00:00.000Z',
});

async function assertTripsSurviveRestart(world, expected) {
  assert.deepEqual((await world.read()).trips, expected, 'SQL rows must match the accepted memory state');
  await db.close();
  await db.init();
  assert.deepEqual(db.listAllTrips(), expected, 'restarting must retain the same trip data and order');
}

for (const verify of [false, true]) {
  test(`wrong-owner deletion preserves a committed trip with verification ${verify ? 'on' : 'off'}`, async (t) => {
    const w = await world(t, verify);
    db.insertTrip(trip('z-protected', w.owner.id));
    db.insertTrip(trip('a-unrelated', w.other.id));
    await db.flush();
    const before = await w.read();
    assert.equal(db.deleteTrip(w.other.id, 'z-protected'), false);
    assert.deepEqual(db.listAllTrips(), before.trips);
    // 不捕获 storage_inconsistent：错误所有者的失败请求必须能正常提交。
    await db.flush();
    assert.deepEqual(await w.read(), before, 'a rejected delete must not change persisted collections');
    await assertTripsSurviveRestart(w, before.trips);
  });
}

for (const pending of ['insert', 'update']) {
  test(`wrong-owner deletion retains a pending trip ${pending}`, async (t) => {
    const w = await world(t);
    const protectedTrip = trip('protected-trip', w.owner.id);
    db.insertTrip(protectedTrip);
    if (pending === 'update') {
      await db.flush();
      protectedTrip.title = 'accepted pending edit';
      db.saveTrip(protectedTrip);
    }
    assert.equal(db.deleteTrip(w.other.id, protectedTrip.id), false);
    const expected = structuredClone(db.listAllTrips());
    await db.flush();
    await assertTripsSurviveRestart(w, expected);
  });
}

test('owned, missing and repeated deletions preserve other trips and transferred ownership', async (t) => {
  const w = await world(t);
  for (const id of ['z-keep', 'a-remove', 'm-transfer']) db.insertTrip(trip(id, w.owner.id));
  await db.flush();
  assert.equal(db.deleteTrip(w.other.id, 'missing-trip'), false);
  assert.equal(db.deleteTrip(w.owner.id, 'a-remove'), true);
  assert.equal(db.deleteTrip(w.owner.id, 'a-remove'), false);
  db.setTripOwner(db.findTrip('m-transfer'), w.other.id);
  await db.flush();
  assert.equal(db.deleteTrip(w.other.id, 'm-transfer'), true);
  await db.flush();
  const expected = structuredClone(db.listAllTrips());
  assert.deepEqual(expected.map((item) => item.id), ['z-keep']);
  await assertTripsSurviveRestart(w, expected);
});
