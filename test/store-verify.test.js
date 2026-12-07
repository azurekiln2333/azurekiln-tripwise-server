'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { databaseOrSkip, bailWithoutDatabase, createDatabase } = require('./helpers/db');
const { runScript } = require('./helpers/proc');

if (bailWithoutDatabase()) return;

test('verify mode skips the comparison when another request is mid-write', async (t) => {
  if (!databaseOrSkip(t)) return;
  const database = await createDatabase();
  t.after(() => database.drop().catch(() => {}));
  const result = await runScript(`
    const assert = require('node:assert/strict');
    const db = require('./src/db');
    await db.init();
    db.createUser({ account: 'verified@example.com', nickname: '校验' });
    await db.flush();
    // 合法但未提交的改动：verify 不得把它当成“忘记标脏”。
    db.createUser({ account: 'pending@example.com', nickname: '待提交' });
    await db.flush();
    assert.equal(db.isDirty(), false);
    await db.close();
  `, { DATABASE_URL: database.url, TRIPWISE_STORE_VERIFY: '1' });
  assert.equal(result.status, 0, result.stderr);
});
