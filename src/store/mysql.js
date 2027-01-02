'use strict';

const mysql = require('mysql2/promise');
const { MIGRATIONS, META } = require('./schema');
const { TABLES, rowOf, json } = require('./rows');
const { batches } = require('./batches');
const { StoreConnectError, StoreLockError } = require('./errors');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const parse = (value) => {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch (_) {
    return value;
  }
};

/** MySQL 方言适配器：连接（带启动重试）、GET_LOCK 实例锁、迁移、全量读、事务写。 */
function createMysqlAdapter(connectionString, { logger = console, onFatal } = {}) {
  const pool = mysql.createPool({
    uri: connectionString,
    waitForConnections: true,
    connectionLimit: 8,
    connectTimeout: 5000,
    charset: 'utf8mb4',
    jsonStrings: false,
  });
  let lockConnection = null;
  let lockName = null;
  let lockLost = false;

  // GET_LOCK 跟着持有连接走；该连接一断，锁就没了，必须让进程退出。
  function loseLock(err) {
    if (lockLost) return;
    lockLost = true;
    const error = err instanceof Error ? err : new Error('MySQL 实例锁连接断开');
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
    throw new StoreConnectError(`无法连接 MySQL（${timeoutMs}ms 内重试失败）：${last && last.message}`);
  }

  async function lock() {
    if (lockName) return;
    // GET_LOCK 是连接级的，必须用独占连接持有到 unlock。
    const connection = await pool.getConnection();
    try {
      const [dbRows] = await connection.query('SELECT DATABASE() AS name');
      const name = `tripwise:${(dbRows[0] && dbRows[0].name) || 'unknown'}`;
      const [rows] = await connection.query('SELECT GET_LOCK(?, 0) AS locked', [name]);
      if (Number(rows[0].locked) !== 1) {
        throw new StoreLockError('数据库已被另一个 Tripwise 实例占用（MySQL GET_LOCK）');
      }
      lockConnection = connection;
      lockName = name;
      // mysql2 的池连接是 EventEmitter；断线/被服务端杀掉时触发。
      if (typeof connection.on === 'function') {
        connection.on('error', loseLock);
        connection.on('end', () => loseLock(new Error('MySQL 实例锁连接已关闭')));
      }
    } catch (err) {
      connection.release();
      throw err;
    }
  }

  async function unlock() {
    if (!lockName) return;
    const connection = lockConnection;
    const name = lockName;
    lockConnection = null;
    lockName = null;
    // 主动释放不算丢锁。
    lockLost = true;
    if (typeof connection.removeAllListeners === 'function') {
      connection.removeAllListeners('error');
      connection.removeAllListeners('end');
    }
    try { await connection.query('SELECT RELEASE_LOCK(?)', [name]); } catch (_) { /* 连接关闭时自动释放 */ }
    connection.release();
  }

  async function migrate() {
    await pool.query(META.mysql);
    const [rows] = await pool.query('SELECT value FROM tw_meta WHERE name = ?', ['schema_version']);
    const current = rows.length ? Number(parse(rows[0].value)) : 0;
    for (const migration of MIGRATIONS) {
      if (migration.version <= current) continue;
      // MySQL DDL 会隐式提交，无法整体回滚；每步语句都写成 IF NOT EXISTS，可安全重跑。
      for (const statement of migration.mysql) await pool.query(statement);
      await pool.query(
        'INSERT INTO tw_meta (name, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)',
        ['schema_version', String(migration.version)],
      );
    }
  }

  async function readAll() {
    // 按插入序号 seq 读：内存列表顺序与插入顺序一致（见 schema.js）。事件新的在前，同一毫秒按插入倒序。
    const [users] = await pool.query('SELECT doc FROM tw_users ORDER BY seq');
    const [trips] = await pool.query('SELECT doc FROM tw_trips ORDER BY seq');
    const [favorites] = await pool.query('SELECT user_id, doc FROM tw_favorites');
    const [destinations] = await pool.query('SELECT doc FROM tw_destinations ORDER BY seq');
    const [settings] = await pool.query('SELECT name, doc FROM tw_settings');
    const [events] = await pool.query('SELECT doc FROM tw_events ORDER BY at DESC, seq DESC');
    const [revoked] = await pool.query('SELECT jti, expires_at FROM tw_revoked_tokens');
    return {
      users: users.map((row) => parse(row.doc)),
      trips: trips.map((row) => parse(row.doc)),
      favorites: Object.fromEntries(favorites.map((row) => [row.user_id, parse(row.doc)])),
      destinations: destinations.map((row) => parse(row.doc)),
      settings: Object.fromEntries(settings.map((row) => [row.name, parse(row.doc)])),
      events: events.map((row) => parse(row.doc)),
      revoked: revoked.map((row) => ({ jti: row.jti, exp: Number(row.expires_at) })),
    };
  }

  async function upsert(connection, collection, records) {
    if (!records || !records.length) return;
    const { table, columns, key } = TABLES[collection];
    const updates = columns.filter((column) => column !== key)
      .map((column) => `${column} = VALUES(${column})`).join(', ');
    const sql = `INSERT INTO ${table} (${columns.join(', ')}) VALUES ? ON DUPLICATE KEY UPDATE ${updates}`;
    // 分批：单条语句的包大小受 max_allowed_packet（默认 64 MB）限制。
    for (const batch of batches(records, { sizeOf: (record) => Buffer.byteLength(json(rowOf(collection, record))) })) {
      await connection.query(sql, [batch.map((record) => rowOf(collection, record))]);
    }
  }

  async function remove(connection, collection, keys) {
    if (!keys || !keys.length) return;
    const { table, key } = TABLES[collection];
    for (const batch of batches(keys)) {
      await connection.query(`DELETE FROM ${table} WHERE ${key} IN (?)`, [batch.map(String)]);
    }
  }

  async function write(changeSet) {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      for (const collection of Object.keys(TABLES)) {
        const change = changeSet && changeSet[collection];
        if (!change) continue;
        // 先删后插：同一次 flush 里“删旧用户 + 建同账号新用户”不会撞唯一约束。
        await remove(connection, collection, change.del);
        await upsert(connection, collection, change.set);
      }
      await connection.commit();
    } catch (err) {
      try { await connection.rollback(); } catch (_) { /* 连接可能已断 */ }
      throw err;
    } finally {
      connection.release();
    }
  }

  async function insertOutboundClick(record) {
    await pool.query(
      `INSERT IGNORE INTO tw_outbound_clicks (
        click_id, channel, hotel_id, reference_price, currency,
        client_type, user_id, session_id, disclaimer_version, target_url, meta, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      where = 'WHERE channel = ?';
    }
    values.push(safeLimit);
    const [rows] = await pool.query(
      `SELECT click_id, channel, hotel_id, reference_price, currency,
              client_type, user_id, session_id, disclaimer_version, target_url, meta, created_at
         FROM tw_outbound_clicks ${where}
         ORDER BY created_at DESC
         LIMIT ?`,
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
    dialect: 'mysql', connect, lock, unlock, migrate, readAll, write, close,
    insertOutboundClick, listOutboundClicks,
  };
}

module.exports = { createMysqlAdapter };
