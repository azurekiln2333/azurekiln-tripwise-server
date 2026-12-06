'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { databaseOrSkip, bailWithoutDatabase, createDatabase } = require('./helpers/db');
const { runScript } = require('./helpers/proc');

if (bailWithoutDatabase()) return;

test('one change set can delete an old user and create a new one with the same account', async (t) => {
  if (!databaseOrSkip(t)) return;
  const database = await createDatabase();
  t.after(() => database.drop().catch(() => {}));

  // 先放一个旧用户，再在**同一个** change set 里删掉它并插入同账号的新用户。
  // 事务里若先 upsert 后 delete，新行会撞 tw_users.account 唯一约束。
  const result = await runScript(`
    const assert = require('node:assert/strict');
    const db = require('./src/db');
    await db.init();
    const old = db.createUser({ account: 'same@example.com', nickname: '旧' });
    await db.flush();

    const now = new Date().toISOString();
    const fresh = { id: 'new-user', account: 'same@example.com', nickname: '新', role: 'user', disabled: false, updatedAt: now };
    db.deleteUser(old.id);
    db.load().users.push(fresh);
    db.saveUser(fresh);
    await db.flush();
    assert.equal(db.isFailed(), false);

    const users = db.load().users;
    assert.equal(users.length, 1);
    assert.equal(users[0].id, 'new-user');
    await db.close();
  `, { DATABASE_URL: database.url });
  assert.equal(result.status, 0, result.stderr);
});
