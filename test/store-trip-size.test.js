'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./helpers/server');
const { databaseOrSkip, bailWithoutDatabase } = require('./helpers/db');

if (bailWithoutDatabase()) return;

/**
 * 单个行程不能无限增长：一行 trip 就是一个数据库行，超过单语句上限会让提交失败并 fail-stop
 * （重启后可以再来一遍，等于可重复的拒绝服务）。超过 4 MB 时必须 413 且不改内存。
 */
test('a trip beyond 4 MB rejects further appends with 413 and stays unchanged', async (t) => {
  if (!databaseOrSkip(t)) return;
  const server = await startServer({ seed: { admins: [{ account: 'admin@example.com', password: '123456' }] } });
  t.after(() => server.stop());
  const api = async (method, pathname, body, token) => {
    const response = await fetch(server.base + pathname, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json().catch(() => ({})) };
  };

  const login = await api('POST', '/api/auth/login', { account: 'admin@example.com', password: '123456' });
  const token = login.body.access_token;
  assert.ok(token);
  const created = await api('POST', '/api/trips', {
    title: '大行程', destination: '某地', startDate: '2030-01-01', endDate: '2030-01-10',
  }, token);
  assert.equal(created.status, 201);
  const tripId = created.body.trip.id;

  // 每次请求体接近 1 MB（服务端上限），一直追加日记直到接近 4 MB。
  const chunk = '字'.repeat(Math.floor(900 * 1024 / 3));
  let appended = 0;
  for (let index = 0; index < 10; index += 1) {
    const added = await api('POST', `/api/trips/${tripId}/journal`, { dayIndex: 0, text: chunk }, token);
    if (added.status !== 201) break;
    appended += 1;
    const current = await api('GET', `/api/trips/${tripId}`, undefined, token);
    if (Buffer.byteLength(JSON.stringify(current.body.trip)) > 3.2 * 1024 * 1024) break;
  }
  assert.ok(appended >= 3, `the trip must have grown with several journal entries (added ${appended})`);

  const before = await api('GET', `/api/trips/${tripId}`, undefined, token);
  const beforeJournal = before.body.trip.journal.length;
  // 再追加一条就会超过 4 MB：必须是 413，而不是写库失败导致进程退出。
  const tooLarge = await api('POST', `/api/trips/${tripId}/journal`, { dayIndex: 0, text: chunk }, token);
  assert.equal(tooLarge.status, 413);
  assert.equal(tooLarge.body.error, 'trip_too_large');
  assert.match(tooLarge.body.error_description, /4 MB/);

  const after = await api('GET', `/api/trips/${tripId}`, undefined, token);
  assert.equal(after.body.trip.journal.length, beforeJournal, 'the rejected entry must not be stored');
  assert.equal(server.child.exitCode, null, 'the process must stay up');
  assert.equal((await api('GET', '/api/health')).status, 200);
});
