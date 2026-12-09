'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { bailWithoutDatabase } = require('../helpers/db');
const { check, gen } = require('../helpers/prop');
const { replay, routes, call } = require('./helpers');
const { rejectMutant } = require('./mutants');

if (bailWithoutDatabase()) return;

async function batchRule(w, length) {
  const store = require('../../src/store').openStore(w.database.url);
  try {
    await store.connect();
    const now = '2030-01-01T00:00:00.000Z';
    const values = {
      users: Array.from({ length }, (_, index) => ({ id: `bulk-${index}`, account: `bulk-${index}@example.test`, updatedAt: now })),
      trips: [{ id: 'batch-trip', userId: 'bulk-0', updatedAt: now }],
      favorites: [{ userId: 'bulk-0', ids: ['kyoto', 'dali'] }],
      destinations: [{ id: 'batch-destination', name: '目的地' }],
      settings: [{ name: 'batch', value: { text: '😀\0' } }],
      events: [{ id: 'batch-event', at: now }],
      revoked: [{ jti: 'batch-jti', exp: 2000000000 }],
    };
    await store.write(Object.fromEntries(Object.entries(values).map(([collection, set]) => [collection, { set, del: [] }])));
    const stored = await store.readAll();
    assert.equal(stored.users.length, length);
    assert.deepEqual(stored.favorites['bulk-0'], ['kyoto', 'dali']);
    assert.equal(stored.settings.batch.text, '😀\0');
    assert.equal(stored.revoked[0].jti, 'batch-jti');
    await store.write({ users: { set: [], del: values.users.map((user) => user.id) } });
    assert.deepEqual((await store.readAll()).users, []);
  } finally { await store.close(); }
}

test('property: whole-row batch sizing works for every collection across row-count boundaries', async () => {
  for (const length of [1, 499, 500, 501, 1001]) await replay({}, (w) => batchRule(w, length), { verify: false });
  const dialect = process.env.TEST_DATABASE_URL.startsWith('mysql') ? 'mysql' : 'postgres';
  const change = { id: '629de8f', file: `src/store/${dialect}.js`,
    before: 'Buffer.byteLength(json(rowOf(collection, record)))', after: 'Buffer.byteLength(rowOf(collection, record)[2])' };
  await rejectMutant('629de8f', () => replay({}, (w) => batchRule(w, 1), { verify: false, mutant: change }), { code: 'ERR_INVALID_ARG_TYPE' });
  console.log('mutant killed: 629de8f assuming the document is always row[2]');
});

test('property: batch partitions preserve every row and obey both row and UTF-8 budgets', async () => {
  await replay({}, async () => {
    const { batches } = require('../../src/store/batches');
    async function rule(partition) {
      await check('bounded batches', gen.record({ lengths: gen.array(gen.int(0, 120), 40), rows: gen.int(1, 10), bytes: gen.int(1, 200) }),
        async ({ lengths, rows, bytes }) => {
          const records = lengths.map((length, id) => ({ id, text: '字'.repeat(length) }));
          const sizeOf = (record) => Buffer.byteLength(record.text);
          const parts = partition(records, { rows, bytes, sizeOf });
          assert.deepEqual(parts.flat(), records);
          for (const part of parts) {
            assert.ok(part.length <= rows, 'batch exceeds row budget');
            assert.ok(part.length === 1 || part.reduce((sum, record) => sum + sizeOf(record), 0) <= bytes, 'batch exceeds byte budget');
          }
        }, { runs: 80 });
    }
    await rule(batches);
    await rejectMutant('55b64cb', () => rule((records) => records.length ? [records] : []), /batch exceeds/);
    console.log('mutant killed: 55b64cb unbounded single-statement change set');
  });
});

const MAX = 4 * 1024 * 1024;
const OWNER = { id: 'size-owner', account: 'size@example.test', role: 'user', nickname: '大小' };
async function tripRule(w) {
  const handlers = routes(w, 'trips');
  const input = { title: '大小', destination: '某地', startDate: new Date('2030-01-01'), endDate: new Date('2030-01-03') };
  const trip = w.routes('trips').newTrip(OWNER.id, input);
  trip.id = 'size-trip';
  // 记录本身小于 4MiB，以下任意一个合法追加都会跨上限；汉字验证按字节而非 .length。
  trip.note = '字'.repeat(Math.floor((MAX - Buffer.byteLength(JSON.stringify(trip)) - 10) / 3));
  assert.ok(Buffer.byteLength(JSON.stringify(trip)) < MAX);
  w.db.insertTrip(trip);
  await w.db.flush();
  const baseline = JSON.stringify(trip);
  const mutations = [
    ['POST', '/api/trips/:id/journal', { dayIndex: 0, text: '字'.repeat(30) }],
    ['POST', '/api/trips/:id/todos', { title: '字'.repeat(30) }],
    ['POST', '/api/trips/:id/packing', { name: '字'.repeat(30) }],
    ['POST', '/api/trips/:id/expenses', { title: '字'.repeat(30), amount: 1 }],
    ['POST', '/api/trips/:id/bookings', { title: '字'.repeat(30), type: 'hotel' }],
    ['POST', '/api/trips/:id/activities', { dayIndex: 0, title: '字'.repeat(30) }],
    ['PUT', '/api/trips/:id/members', { members: ['字'.repeat(30)] }],
  ];
  for (const [method, pathname, body] of mutations) {
    const result = await call(w, handlers, `${method} ${pathname}`, { actor: w.db.findUserById(OWNER.id), params: { id: trip.id }, body });
    assert.equal(result.status, 413, 'an oversized mutation must return 413');
    assert.equal(result.body.error, 'trip_too_large');
    assert.equal(JSON.stringify(w.db.findTrip(trip.id)), baseline, 'rejected mutation changed memory');
  }
  assert.equal(JSON.stringify((await w.read()).trips[0]), baseline, 'rejected mutation changed SQL');
}

test('property: every trip append refuses the UTF-8 cap without modifying memory or SQL', async () => {
  await replay({ users: [OWNER] }, tripRule);
  const change = { id: 'afff836', file: 'src/routes/trips.js', before: 'function tripTooLarge(ctx, trip, includeBody = true) {',
    after: 'function tripTooLarge(ctx, trip, includeBody = true) { return false;\n' };
  await rejectMutant('afff836', () => replay({ users: [OWNER] }, tripRule, { mutant: change }), /oversized mutation must return 413/);
  console.log('mutant killed: afff836 missing trip byte cap');
});
