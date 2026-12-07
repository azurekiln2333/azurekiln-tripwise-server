'use strict';

// 先把 DATA_DIR 指到临时目录：任何测试进程里 require 的 src 模块都不会在仓库里建 data/。
require('./tmp').useTempDataDir();

const { openStore, dialectOf } = require('../../src/store');

/**
 * 每个测试用一个独立数据库：`TEST_DATABASE_URL` 是管理员连接串，
 * 本模块负责 CREATE / DROP 数据库，并给出该库的 `DATABASE_URL`。
 *
 * 未设置 TEST_DATABASE_URL 时：普通本地运行跳过数据库测试并大声提示；
 * CI=true 时直接抛错，保证 CI 永不静默跳过。
 */

let counter = 0;
const quiet = { logger: { error() {}, warn() {}, log() {} } };

function adminUrl() {
  const url = (process.env.TEST_DATABASE_URL || '').trim();
  if (url) return url;
  if (process.env.CI === 'true' || process.env.CI === '1') {
    throw new Error('CI 必须提供 TEST_DATABASE_URL（PostgreSQL 或 MySQL 管理员连接串），数据库测试不允许跳过');
  }
  return '';
}

function requireDatabase() {
  if (!adminUrl()) return false;
  return true;
}

/**
 * 模块顶层调用：没有 TEST_DATABASE_URL 时返回 true，调用方立即 `return` 跳过整个文件
 * （大声提示）；CI=true 时直接抛错。CJS 模块体是函数，顶层 return 合法。
 */
function bailWithoutDatabase() {
  if (adminUrl()) return false;
  process.stderr.write(`\n${'!'.repeat(8)} 跳过数据库测试文件：未设置 TEST_DATABASE_URL ${'!'.repeat(8)}\n\n`);
  return true;
}

/** 只在需要数据库的测试里调用：没有 TEST_DATABASE_URL 就返回 null 并打印醒目提示。 */
function databaseOrSkip(t) {
  if (!adminUrl()) {
    const message = '跳过数据库测试：未设置 TEST_DATABASE_URL（CI 中此情况会直接失败）';
    process.stderr.write(`\n${'!'.repeat(8)} ${message} ${'!'.repeat(8)}\n\n`);
    t.skip(message);
    return null;
  }
  return true;
}

function quoteIdentifier(name, dialect) {
  return dialect === 'mysql' ? `\`${name}\`` : `"${name}"`;
}

// CI 的数据库服务可能还在启动：每个进程第一次建库前带重试地等它就绪。
let ready = null;
function waitForAdmin() {
  if (!ready) ready = (async () => {
    const store = openStore(adminUrl(), quiet);
    try {
      await store.connect({ timeoutMs: Number(process.env.TEST_DATABASE_TIMEOUT_MS || 30000), retryMs: 500 });
    } finally {
      await store.close().catch(() => {});
    }
  })();
  return ready;
}

/** 用管理员连接执行一条语句（建库/删库）。 */
async function adminQuery(sql) {
  await waitForAdmin();
  const url = adminUrl();
  const dialect = dialectOf(url);
  if (dialect === 'postgres') {
    const { Client } = require('pg');
    const client = new Client({ connectionString: url });
    await client.connect();
    try {
      await client.query(sql(dialect));
    } finally {
      await client.end();
    }
  } else {
    const mysql = require('mysql2/promise');
    const connection = await mysql.createConnection({ uri: url });
    try {
      await connection.query(sql(dialect));
    } finally {
      await connection.end();
    }
  }
  return dialect;
}

/**
 * 建库。返回 { url, database, dialect, drop }。
 * `url` 适合作为子进程的 DATABASE_URL。
 */
async function createDatabase() {
  counter += 1;
  const name = `tw_t_${process.pid}_${counter}`;
  const dialect = await adminQuery((kind) => (kind === 'postgres'
    ? `CREATE DATABASE ${quoteIdentifier(name, kind)}`
    // utf8mb4_0900_bin：NO PAD、逐字节比较，和 JS 的 === 一样；utf8mb4_bin 是 PAD SPACE（'a' 等于 'a '）。
    : `CREATE DATABASE IF NOT EXISTS ${quoteIdentifier(name, kind)} DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin`));
  const parsed = new URL(adminUrl());
  parsed.pathname = `/${name}`;
  const url = parsed.toString();
  return {
    url,
    database: name,
    dialect,
    drop: () => dropDatabase({ name }),
  };
}

async function dropDatabase({ name }) {
  await adminQuery((kind) => (kind === 'postgres'
    ? `DROP DATABASE IF EXISTS ${quoteIdentifier(name, kind)} WITH (FORCE)`
    : `DROP DATABASE IF EXISTS ${quoteIdentifier(name, kind)}`));
}

/**
 * 把给出的行直接写进测试库（建表后用 src/store 的写入函数），不补任何默认值：
 * 默认设置、目的地播种都由服务启动时的迁移完成，和生产路径一致。
 * 形状：{ users, trips, favorites, destinations, settings, events, revoked }。
 */
async function seedDatabase(url, data = {}) {
  const store = openStore(url, quiet);
  await store.connect({ timeoutMs: Number(process.env.TEST_DATABASE_TIMEOUT_MS || 30000), retryMs: 500 });
  try {
    await store.migrate();
    const list = (value) => (Array.isArray(value) ? value : []);
    const object = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
    const change = {};
    const add = (collection, set) => { if (set.length) change[collection] = { set, del: [] }; };
    add('users', list(data.users));
    add('trips', list(data.trips));
    add('favorites', Object.entries(object(data.favorites)).map(([userId, ids]) => ({ userId, ids })));
    add('destinations', list(data.destinations));
    add('settings', Object.entries(object(data.settings)).map(([name, value]) => ({ name, value })));
    add('events', list(data.events).slice(0, 1000));
    add('revoked', list(data.revoked).map((entry) => (
      typeof entry === 'string' ? { jti: entry, exp: 0 } : { jti: entry.jti, exp: Math.floor(Number(entry.exp) || 0) }
    )).filter((entry) => entry.jti));
    if (Object.keys(change).length) await store.write(change);
  } finally {
    await store.close().catch(() => {});
  }
}

module.exports = {
  requireDatabase, databaseOrSkip, bailWithoutDatabase, createDatabase, dropDatabase, seedDatabase, adminUrl,
};
