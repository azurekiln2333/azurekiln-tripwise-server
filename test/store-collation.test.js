'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./helpers/server');
const { databaseOrSkip, bailWithoutDatabase, createDatabase } = require('./helpers/db');

if (bailWithoutDatabase()) return;

/**
 * 排序规则必须和 JS 的 === 一致。
 *
 * MySQL 只写 CHARSET=utf8mb4 时列默认是 utf8mb4_0900_ai_ci（大小写、重音都不敏感，
 * 'ß' 等于 'ss'）：内存里两个不同账号能通过 409 检查，提交时唯一索引报 duplicate key，
 * 直接 fail-stop。列必须显式 COLLATE=utf8mb4_0900_bin（NO PAD、逐字节）。
 */
test('cafe@example.com and café@example.com are two different accounts on both dialects', async (t) => {
  if (!databaseOrSkip(t)) return;
  const database = await createDatabase();
  t.after(() => database.drop().catch(() => {}));
  const server = await startServer({ DATABASE_URL: database.url });
  const register = (account) => fetch(server.base + '/api/auth/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ account, nickname: '用户', password: '123456' }),
  });
  try {
    const plain = await register('cafe@example.com');
    assert.equal(plain.status, 201, await plain.text());
    const accented = await register('café@example.com');
    assert.equal(accented.status, 201, await accented.text());
    assert.equal(server.child.exitCode, null, 'a second account must never fail-stop the process');
  } finally {
    await server.stop();
  }

  // 重启后两个账号都还在，并且都能登录。
  const second = await startServer({ DATABASE_URL: database.url });
  try {
    for (const account of ['cafe@example.com', 'café@example.com']) {
      const login = await fetch(second.base + '/api/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ account, password: '123456' }),
      });
      assert.equal(login.status, 200, `${account} must still be able to log in`);
    }
  } finally {
    await second.stop();
  }

  if (database.dialect === 'mysql') {
    const mysql = require('mysql2/promise');
    const connection = await mysql.createConnection({ uri: database.url });
    try {
      const [rows] = await connection.query(
        'SELECT COLLATION_NAME AS name FROM information_schema.COLUMNS '
        + 'WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?',
        [database.database, 'tw_users', 'account'],
      );
      assert.equal(rows[0].name, 'utf8mb4_0900_bin');
    } finally {
      await connection.end();
    }
  }
});
