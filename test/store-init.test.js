'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { databaseOrSkip, bailWithoutDatabase, createDatabase } = require('./helpers/db');

if (bailWithoutDatabase()) return;

/**
 * 启动时把超过上限的历史事件裁掉：normalize 会给被裁掉的事件 markDelete。
 * init() 若在 normalize 之后再 dirty.clear()，这些删除会被抹掉，数据库永远留下多余事件
 * （verify 模式下还会直接报“内存与数据库不一致”）。
 */
test('init deletes events beyond the cap instead of dropping the pending deletes', async (t) => {
  if (!databaseOrSkip(t)) return;
  const database = await createDatabase();
  t.after(() => database.drop().catch(() => {}));
  const { openStore } = require('../src/store');
  const store = openStore(database.url);
  const now = Date.now();
  const events = Array.from({ length: 1002 }, (unused, index) => ({
    id: `event-${index}`,
    at: new Date(now - index * 1000).toISOString(),
    actor: { id: 'seed', account: 'seed@example.com' },
    action: 'trip.create',
    target: { type: 'trip', id: `trip-${index}`, label: `trip-${index}` },
    detail: '',
  }));
  try {
    await store.connect({ timeoutMs: 10000, retryMs: 200 });
    await store.migrate();
    await store.write({ events: { set: events, del: [] } });
    const seeded = (await store.readAll()).events.length;
    assert.equal(seeded, 1002, 'the seed must actually store more events than the cap');
  } finally {
    await store.close();
  }

  process.env.DATABASE_URL = database.url;
  const db = require('../src/db');
  await db.init();
  t.after(() => db.close().catch(() => {}));
  await db.flush();
  assert.equal(db.listEvents({ limit: 5000 }).length, 1000);

  const check = openStore(database.url);
  try {
    await check.connect({ timeoutMs: 10000, retryMs: 200 });
    assert.equal((await check.readAll()).events.length, 1000, 'the pruned events must be deleted from the database');
  } finally {
    await check.close();
  }
});
