'use strict';

const { Pool } = require('pg');
const { MIGRATIONS, META } = require('./schema');
const { TABLES, rowOf, json } = require('./rows');
const { batches } = require('./batches');
const { StoreConnectError, StoreLockError } = require('./errors');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const parse = (value) => (typeof value === 'string' ? JSON.parse(value) : value);

/** PostgreSQL 方言适配器：连接（带启动重试）、实例锁、迁移、全量读、事务写。 */
function createPostgresAdapter(connectionString, { logger = console, onFatal } = {}) {
  const pool = new Pool({ connectionString, max: 8, connectionTimeoutMillis: 5000 });
  let lockClient = null;
  let lockLost = false;
  let lockKey = null;
  pool.on('error', (err) => logger.error('[store] postgres 空闲连接出错:', err.message));

  // 实例锁连接断开 = 锁丢了：别的实例可能拿到锁写库，必须让进程退出。
  function loseLock(err) {
    if (lockLost) return;
    lockLost = true;
    const error = err instanceof Error ? err : new Error('PostgreSQL 实例锁连接断开');
    if (typeof onFatal === 'function') onFatal(error);
    else logger.error('[store] 实例锁连接断开:', error.message);
  }

  async function connect({ timeoutMs = 60000, retryMs = 2000 } = {}) {
    const deadline = Date.now() + Math.max(0, timeoutMs);
    let last;
    for (;;) {
      try {
        await pool.query('SELECT 1');
        return;
      } catch (err) {
        last = err;
      }
      if (Date.now() >= deadline) break;
      await sleep(retryMs);
    }
    throw new StoreConnectError(`无法连接 PostgreSQL（${timeoutMs}ms 内重试失败）：${last && last.message}`);
  }

  async function lock() {
    if (lockClient) return;
    const client = await pool.connect();
    try {
      const { rows } = await client.query('SELECT hashtext(current_database())::bigint AS key');
      lockKey = rows[0].key;
      const result = await client.query('SELECT pg_try_advisory_lock($1) AS locked', [lockKey]);
      if (!result.rows[0].locked) {
        throw new StoreLockError('数据库已被另一个 Tripwise 实例占用（PostgreSQL advisory lock）');
      }
      lockClient = client;
      client.on('error', loseLock);
      client.on('end', () => loseLock(new Error('PostgreSQL 实例锁连接已关闭')));
    } catch (err) {
      client.release();
      throw err;
    }
  }

  async function unlock() {
    if (!lockClient) return;
    const client = lockClient;
    lockClient = null;
    // 主动释放不算丢锁。
    lockLost = true;
    client.removeAllListeners('error');
    client.removeAllListeners('end');
    try {
      await client.query('SELECT pg_advisory_unlock_all()');
    } catch (_) {
      // 连接归还时锁也会随会话释放。
    }
    client.release();
  }

  async function migrate() {
    await pool.query(META.postgres);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query('SELECT value FROM tw_meta WHERE name = $1', ['schema_version']);
      const current = rows.length ? Number(parse(rows[0].value)) : 0;
      for (const migration of MIGRATIONS) {
        if (migration.version <= current) continue;
        for (const statement of migration.postgres) await client.query(statement);
        await client.query(
          "INSERT INTO tw_meta (name, value) VALUES ('schema_version', $1) "
          + 'ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value',
          [String(migration.version)],
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch (_) { /* 连接可能已断 */ }
      throw err;
    } finally {
      client.release();
    }
  }

  async function readAll() {
    // 按插入序号 seq 读：内存列表顺序与插入顺序一致（见 schema.js）。事件新的在前，同一毫秒按插入倒序。
    const [users, trips, favorites, destinations, settings, events, revoked] = await Promise.all([
      pool.query('SELECT doc FROM tw_users ORDER BY seq'),
      pool.query('SELECT doc FROM tw_trips ORDER BY seq'),
      pool.query('SELECT user_id, doc FROM tw_favorites'),
      pool.query('SELECT doc FROM tw_destinations ORDER BY seq'),
      pool.query('SELECT name, doc FROM tw_settings'),
      pool.query('SELECT doc FROM tw_events ORDER BY at DESC, seq DESC'),
      pool.query('SELECT jti, expires_at FROM tw_revoked_tokens'),
    ]);
    return {
      users: users.rows.map((row) => parse(row.doc)),
      trips: trips.rows.map((row) => parse(row.doc)),
      favorites: Object.fromEntries(favorites.rows.map((row) => [row.user_id, parse(row.doc)])),
      destinations: destinations.rows.map((row) => parse(row.doc)),
      settings: Object.fromEntries(settings.rows.map((row) => [row.name, parse(row.doc)])),
      events: events.rows.map((row) => parse(row.doc)),
      revoked: revoked.rows.map((row) => ({ jti: row.jti, exp: Number(row.expires_at) })),
    };
  }

  async function upsert(client, collection, records) {
    if (!records || !records.length) return;
    const { table, columns, key } = TABLES[collection];
    const updates = columns.filter((column) => column !== key).map((column) => `${column} = EXCLUDED.${column}`);
    // 分批：PostgreSQL 每条语句最多 65535 个绑定参数（users 4 列，约 16000 行就超）。
    for (const batch of batches(records, { sizeOf: (record) => Buffer.byteLength(json(rowOf(collection, record))) })) {
      const values = [];
      const tuples = batch.map((record) => {
        const row = rowOf(collection, record);
        return `(${row.map((value) => `$${values.push(value)}`).join(', ')})`;
      });
      await client.query(
        `INSERT INTO ${table} (${columns.join(', ')}) VALUES ${tuples.join(', ')} `
        + `ON CONFLICT (${key}) DO UPDATE SET ${updates.join(', ')}`,
        values,
      );
    }
  }

  async function remove(client, collection, keys) {
    if (!keys || !keys.length) return;
    const { table, key } = TABLES[collection];
    // 同样分批：in-list 与绑定参数数量受单语句上限约束。
    for (const batch of batches(keys)) {
      await client.query(`DELETE FROM ${table} WHERE ${key} = ANY($1::text[])`, [batch.map(String)]);
    }
  }

  async function write(changeSet) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const collection of Object.keys(TABLES)) {
        const change = changeSet && changeSet[collection];
        if (!change) continue;
        // 先删后插：同一次 flush 里“删旧用户 + 建同账号新用户”不会撞唯一约束。
        await remove(client, collection, change.del);
        await upsert(client, collection, change.set);
      }
      await client.query('COMMIT');
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch (_) { /* 连接可能已断 */ }
      throw err;
    } finally {
      client.release();
    }
  }

  async function insertOutboundClick(record) {
    await pool.query(
      `INSERT INTO tw_outbound_clicks (
        click_id, channel, hotel_id, reference_price, currency,
        client_type, user_id, session_id, disclaimer_version, target_url, meta, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      ON CONFLICT (click_id) DO NOTHING`,
      [
        record.clickId,
        record.channel,
        record.hotelId,
        record.referencePrice == null ? null : Number(record.referencePrice),
        record.currency || 'CNY',
        record.clientType,
        record.userId || null,
        record.sessionId || null,
        record.disclaimerVersion,
        record.targetUrl,
        record.meta ? json(record.meta) : null,
        record.createdAt,
      ],
    );
  }

  async function listOutboundClicks({ limit = 50, channel } = {}) {
    const safeLimit = Math.max(1, Math.min(500, Math.floor(Number(limit) || 50)));
    const values = [];
    let where = '';
    if (channel) {
      values.push(String(channel));
      where = 'WHERE channel = $1';
    }
    values.push(safeLimit);
    const { rows } = await pool.query(
      `SELECT click_id, channel, hotel_id, reference_price, currency,
              client_type, user_id, session_id, disclaimer_version, target_url, meta, created_at
         FROM tw_outbound_clicks ${where}
         ORDER BY created_at DESC
         LIMIT $${values.length}`,
      values,
    );
    return rows.map((row) => ({
      clickId: row.click_id,
      channel: row.channel,
      hotelId: row.hotel_id,
      referencePrice: row.reference_price === null ? null : Number(row.reference_price),
      currency: row.currency,
      clientType: row.client_type,
      userId: row.user_id,
      sessionId: row.session_id,
      disclaimerVersion: row.disclaimer_version,
      targetUrl: row.target_url,
      meta: row.meta ? parse(row.meta) : null,
      createdAt: row.created_at,
    }));
  }

  async function close() {
    await unlock();
    await pool.end();
  }

  return {
    dialect: 'postgres', connect, lock, unlock, migrate, readAll, write, close,
    insertOutboundClick, listOutboundClicks,
  };
}

module.exports = { createPostgresAdapter };
