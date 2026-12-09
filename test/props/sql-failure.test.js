'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { bailWithoutDatabase } = require('../helpers/db');
const { replay } = require('./helpers');
const { rejectMutant } = require('./mutants');

if (bailWithoutDatabase()) return;

async function concurrentRule(w) {
  let release;
  let entered;
  const gate = new Promise((resolve) => { release = resolve; });
  const observed = new Promise((resolve) => { entered = resolve; });
  const restore = w.db.__wrapAdapterForTests((write) => async (changes) => {
    entered(); await gate; return write(changes);
  });
  w.db.createUser({ account: 'committing@example.test', nickname: '提交中' });
  const pending = w.db.flush();
  try {
    await observed;
    w.db.createUser({ account: 'dirty@example.test', nickname: '尚未提交' });
  } finally { release(); }
  try { await pending; } finally { restore(); }
  assert.equal(w.db.isDirty(), true);
  await w.db.flush();
  assert.equal((await w.read()).users.length, 2);
}

test('property: verify mode never compares a committed snapshot with pending concurrent memory', async () => {
  await replay({}, concurrentRule);
  const mutant = { id: '4653953', file: 'src/db.js', before: '  if (isDirty()) return;\n  const before = markCount;',
    after: '  const before = markCount;' };
  // 同时去掉 readAll 后的第二次检查，恢复“直接比较并发内存”的缺陷。
  const second = { id: '4653953-after-read', file: 'src/db.js', before: '  if (markCount !== before || isDirty()) return;', after: '' };
  await rejectMutant('4653953', () => replay({}, concurrentRule, { mutant: [mutant, second] }), { code: 'storage_inconsistent' });
  console.log('mutant killed: 4653953 verification against dirty concurrent memory');
});

async function retriesRule(w, failures) {
  let attempts = 0;
  const restore = w.db.__wrapAdapterForTests((write) => async (changes) => {
    attempts += 1;
    if (attempts <= failures) throw new Error('property transient commit failure');
    return write(changes);
  });
  try {
    w.db.createUser({ account: 'retry@example.test', nickname: '重试' });
    await w.db.flush();
    assert.equal(attempts, failures + 1);
    assert.equal(w.db.isFailed(), false);
    assert.equal((await w.read()).users[0].account, 'retry@example.test');
  } finally { restore(); }
}

test('property: every recoverable commit failure count persists exactly one row', async () => {
  for (const failures of [0, 1, 2, 3]) await replay({}, (w) => retriesRule(w, failures));
});

async function failStopRule(w) {
  w.db.createUser({ account: 'committed@example.test', nickname: '已提交' });
  await w.db.flush();
  const error = new Error('property permanent commit failure');
  const restore = w.db.__wrapAdapterForTests(() => async () => { throw error; });
  w.db.createUser({ account: 'failed@example.test', nickname: '未提交' });
  try {
    await assert.rejects(() => w.db.flush(), /property permanent commit failure/);
    assert.equal(w.db.isFailed(), true, 'permanent failure must latch fail-stop');
    assert.equal(w.db.failure(), error);
    await assert.rejects(() => w.db.flush(), /property permanent commit failure/);
    assert.deepEqual((await w.read()).users.map((user) => user.account), ['committed@example.test']);
    assert.equal(w.db.listUsers().length, 2, 'shared memory must not be silently rolled back');
  } finally { restore(); }
}

test('property: exhausted retries latch failure, preserve earlier SQL and refuse all later commits', async () => {
  await replay({}, failStopRule);
  const mutant = { id: 'ad9c544', file: 'src/db.js',
    before: "      failed = last instanceof Error ? last : new Error('数据库提交失败');\n      failed.code = failed.code || 'storage_unavailable';\n      throw failed;",
    after: '      throw last;' };
  await rejectMutant('ad9c544', () => replay({}, failStopRule, { mutant }), /permanent failure must latch fail-stop/);
  console.log('mutant killed: ad9c544 commit failure without a failure latch');
});
