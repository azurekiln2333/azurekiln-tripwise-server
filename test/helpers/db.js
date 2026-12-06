'use strict';

const { openStore, dialectOf } = require('../../src/store');

/**
 * 每个测试用一个独立数据库：`TEST_DATABASE_URL` 是管理员连接串，
 * 本模块负责 CREATE / DROP 数据库，并给出该库的 `DATABASE_URL`。
 *
 * 未设置 TEST_DATABASE_URL 时：普通本地运行跳过数据库测试并大声提示；
 * CI=true 时直接抛错，保证 CI 永不静默跳过。
 */

let counter = 0;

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

async function withAdmin(sql) {
  const url = adminUrl();
  const dialect = dialectOf(url);
  const store = openStore(url, { logger: { error() {}, warn() {}, log() {} } });
  try {
    await store.connect({ timeoutMs: Number(process.env.TEST_DATABASE_TIMEOUT_MS || 30000), retryMs: 500 });
    return await sql({ store, dialect, url });
  } finally {
    await store.close().catch(() => {});
  }
}

/**
 * 建库。返回 { url, database, dialect, drop }。
 * `url` 适合作为子进程的 DATABASE_URL。
 */
async function createDatabase() {
  counter += 1;
  const name = `tw_t_${process.pid}_${counter}`;
  const dialect = await withAdmin(async ({ dialect: kind, url }) => {
    if (kind === 'postgres') {
      const { Client } = require('pg');
      const client = new Client({ connectionString: url });
      await client.connect();
      try {
        await client.query(`CREATE DATABASE ${quoteIdentifier(name, 'postgres')}`);
      } finally {
        await client.end();
      }
    } else {
      const mysql = require('mysql2/promise');
      const connection = await mysql.createConnection({ uri: url });
      try {
        await connection.query(`CREATE DATABASE IF NOT EXISTS ${quoteIdentifier(name, 'mysql')} `
      // utf8mb4_0900_bin：NO PAD、逐字节比较，和 JS 的 === 一样；utf8mb4_bin 是 PAD SPACE（'a' 等于 'a '）。
          + 'DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin');
      } finally {
        await connection.end();
      }
    }
    return kind;
  });
  const parsed = new URL(adminUrl());
  parsed.pathname = `/${name}`;
  const url = parsed.toString();
  return {
    url,
    database: name,
    dialect,
    drop: () => dropDatabase({ name, dialect, url }),
  };
}

async function dropDatabase({ name, dialect }) {
  await withAdmin(async ({ dialect: kind, url }) => {
    if (kind === 'postgres') {
      const { Client } = require('pg');
      const client = new Client({ connectionString: url });
      await client.connect();
      try {
        await client.query(`DROP DATABASE IF EXISTS ${quoteIdentifier(name, 'postgres')} WITH (FORCE)`);
      } finally {
        await client.end();
      }
    } else {
      const mysql = require('mysql2/promise');
      const connection = await mysql.createConnection({ uri: url });
      try {
        await connection.query(`DROP DATABASE IF EXISTS ${quoteIdentifier(name, 'mysql')}`);
      } finally {
        await connection.end();
      }
    }
  });
}

/**
 * 直接把初始数据写入测试库（复用 src/store 的写入函数），全程不涉及 db.json。
 * 形状与旧 db.json 一致：{ users, trips, favorites, destinations, settings, events }。
 */
async function seedDatabase(url, data) {
  const { DEFAULTS: APP_SETTINGS_DEFAULTS } = require('../../src/app-settings');
  const { kDestinations } = require('../../src/catalog');
  const store = openStore(url, { logger: { error() {}, warn() {}, log() {} } });
  await store.connect({ timeoutMs: Number(process.env.TEST_DATABASE_TIMEOUT_MS || 30000), retryMs: 500 });
  try {
    await store.migrate();
    const now = new Date().toISOString();
    const change = {};
    const users = Array.isArray(data.users) ? data.users : [];
    const trips = Array.isArray(data.trips) ? data.trips : [];
    const destinations = Array.isArray(data.destinations) && data.destinations.length
      ? data.destinations
      : kDestinations.map((destination) => ({ ...structuredClone(destination), published: true, image: null, createdAt: now, updatedAt: now }));
    const settings = { ...(data.settings && typeof data.settings === 'object' ? data.settings : {}) };
    for (const key of ['loginMethods', 'sso', ...Object.keys(APP_SETTINGS_DEFAULTS)]) {
      if (!settings[key] || typeof settings[key] !== 'object' || Array.isArray(settings[key])) settings[key] = {};
    }
    settings.loginMethods = { password: true, register: true, huawei: true, ...(settings.loginMethods || {}) };
    settings.sso = { ...(settings.sso || {}) };
    for (const [group, defaults] of Object.entries(APP_SETTINGS_DEFAULTS)) {
      settings[group] = { ...structuredClone(defaults), ...(settings[group] || {}) };
    }
    if (settings.destinationsSeeded !== true) settings.destinationsSeeded = true;
    const favorites = data.favorites && typeof data.favorites === 'object' ? data.favorites : {};
    const events = Array.isArray(data.events) ? data.events.slice(0, 1000) : [];
    const revoked = (Array.isArray(data.revoked) ? data.revoked : []).map((entry) => (
      typeof entry === 'string' ? { jti: entry, exp: 0 } : { jti: entry.jti, exp: Math.floor(Number(entry.exp) || 0) }
    )).filter((entry) => entry.jti);

    if (users.length) change.users = { set: users, del: [] };
    if (trips.length) change.trips = { set: trips, del: [] };
    if (Object.keys(favorites).length) {
      change.favorites = { set: Object.entries(favorites).map(([userId, ids]) => ({ userId, ids })), del: [] };
    }
    change.destinations = { set: destinations, del: [] };
    change.settings = { set: Object.entries(settings).map(([name, value]) => ({ name, value })), del: [] };
    if (events.length) change.events = { set: events, del: [] };
    if (revoked.length) change.revoked = { set: revoked, del: [] };
    await store.write(change);
  } finally {
    await store.close().catch(() => {});
  }
}

module.exports = {
  requireDatabase, databaseOrSkip, bailWithoutDatabase, createDatabase, dropDatabase, seedDatabase, adminUrl,
};
