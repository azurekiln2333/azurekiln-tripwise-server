'use strict';

/**
 * 两种方言的表结构与版本化迁移。
 *
 * 表名/列名固定，见 design §4：
 *   tw_meta            (name PK, value)
 *   tw_users           (id PK, seq, account UNIQUE, doc, updated_at)
 *   tw_trips           (id PK, seq, user_id INDEX, doc, updated_at)
 *   tw_favorites       (user_id PK, doc)
 *   tw_destinations    (id PK, seq, doc)
 *   tw_settings        (name PK, doc)
 *   tw_events          (id PK, seq, at INDEX, doc)
 *   tw_revoked_tokens  (jti PK, expires_at)
 *
 * `seq` 是数据库生成的插入序号（PostgreSQL IDENTITY / MySQL AUTO_INCREMENT），写入时从不指定、
 * upsert 也不改它。全量载入按 seq 排序，内存里的列表顺序（目的地目录、用户、行程）
 * 就和以前一样是“插入顺序”：PostgreSQL 更新一行会把新版本放到堆尾，不排序的话
 * 改过的记录重启后会跑到最后；MySQL 不排序则按主键字典序返回。
 *
 * `doc` 在 PostgreSQL 是 TEXT，在 MySQL 是 LONGTEXT，写前 JSON.stringify、读后 JSON.parse。
 * 不用 jsonb/JSON：jsonb 拒绝 \u0000，任何字段含 NUL 字符都会让整次提交失败；
 * 而一个提交失败就会触发 fail-stop，所以列类型必须宽容一切合法 JS 字符串。
 * TEXT / LONGTEXT 也是没有长度上限的（MySQL 的 TEXT 只有 64KB，装不下带日记的行程）。
 */

const SCHEMA_VERSION = 2;

// tw_meta 必须先于版本查询存在（幂等），单独导出供 migrate() 在事务外预建。
const META = {
  postgres: `CREATE TABLE IF NOT EXISTS tw_meta (
     name VARCHAR(64) PRIMARY KEY,
     value TEXT NOT NULL
   )`,
  mysql: `CREATE TABLE IF NOT EXISTS tw_meta (
     name VARCHAR(64) PRIMARY KEY,
     value LONGTEXT NOT NULL
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin`,
};

const POSTGRES = [
  META.postgres,
  `CREATE TABLE IF NOT EXISTS tw_users (
     id VARCHAR(64) PRIMARY KEY,
     seq BIGINT GENERATED ALWAYS AS IDENTITY,
     account VARCHAR(191) NOT NULL UNIQUE,
     doc TEXT NOT NULL,
     updated_at BIGINT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS tw_trips (
     id VARCHAR(64) PRIMARY KEY,
     seq BIGINT GENERATED ALWAYS AS IDENTITY,
     user_id VARCHAR(64) NOT NULL,
     doc TEXT NOT NULL,
     updated_at BIGINT NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS tw_trips_user_id_idx ON tw_trips (user_id)`,
  `CREATE TABLE IF NOT EXISTS tw_favorites (
     user_id VARCHAR(64) PRIMARY KEY,
     doc TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS tw_destinations (
     id VARCHAR(64) PRIMARY KEY,
     seq BIGINT GENERATED ALWAYS AS IDENTITY,
     doc TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS tw_settings (
     name VARCHAR(64) PRIMARY KEY,
     doc TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS tw_events (
     id VARCHAR(64) PRIMARY KEY,
     seq BIGINT GENERATED ALWAYS AS IDENTITY,
     at VARCHAR(40) NOT NULL,
     doc TEXT NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS tw_events_at_idx ON tw_events (at)`,
  `CREATE TABLE IF NOT EXISTS tw_revoked_tokens (
     jti VARCHAR(191) PRIMARY KEY,
     expires_at BIGINT NOT NULL
   )`,
];

const MYSQL = [
  META.mysql,
  `CREATE TABLE IF NOT EXISTS tw_users (
     id VARCHAR(64) PRIMARY KEY,
     seq BIGINT NOT NULL AUTO_INCREMENT,
     account VARCHAR(191) NOT NULL,
     doc LONGTEXT NOT NULL,
     updated_at BIGINT NOT NULL,
     UNIQUE KEY tw_users_seq_idx (seq),
     UNIQUE KEY tw_users_account_idx (account)
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin`,
  `CREATE TABLE IF NOT EXISTS tw_trips (
     id VARCHAR(64) PRIMARY KEY,
     seq BIGINT NOT NULL AUTO_INCREMENT,
     user_id VARCHAR(64) NOT NULL,
     doc LONGTEXT NOT NULL,
     updated_at BIGINT NOT NULL,
     UNIQUE KEY tw_trips_seq_idx (seq),
     KEY tw_trips_user_id_idx (user_id)
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin`,
  `CREATE TABLE IF NOT EXISTS tw_favorites (
     user_id VARCHAR(64) PRIMARY KEY,
     doc LONGTEXT NOT NULL
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin`,
  `CREATE TABLE IF NOT EXISTS tw_destinations (
     id VARCHAR(64) PRIMARY KEY,
     seq BIGINT NOT NULL AUTO_INCREMENT,
     doc LONGTEXT NOT NULL,
     UNIQUE KEY tw_destinations_seq_idx (seq)
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin`,
  `CREATE TABLE IF NOT EXISTS tw_settings (
     name VARCHAR(64) PRIMARY KEY,
     doc LONGTEXT NOT NULL
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin`,
  `CREATE TABLE IF NOT EXISTS tw_events (
     id VARCHAR(64) PRIMARY KEY,
     seq BIGINT NOT NULL AUTO_INCREMENT,
     at VARCHAR(40) NOT NULL,
     doc LONGTEXT NOT NULL,
     UNIQUE KEY tw_events_seq_idx (seq),
     KEY tw_events_at_idx (at)
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin`,
  `CREATE TABLE IF NOT EXISTS tw_revoked_tokens (
     jti VARCHAR(191) PRIMARY KEY,
     expires_at BIGINT NOT NULL
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin`,
];

const POSTGRES_V2 = [
  `CREATE TABLE IF NOT EXISTS tw_outbound_clicks (
     click_id VARCHAR(64) PRIMARY KEY,
     channel VARCHAR(32) NOT NULL,
     hotel_id VARCHAR(128) NOT NULL,
     reference_price NUMERIC(12, 2),
     currency VARCHAR(16) NOT NULL DEFAULT 'CNY',
     client_type VARCHAR(32) NOT NULL,
     user_id VARCHAR(64),
     session_id VARCHAR(128),
     disclaimer_version VARCHAR(32) NOT NULL,
     target_url TEXT NOT NULL,
     meta TEXT,
     created_at VARCHAR(40) NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS tw_outbound_clicks_created_at_idx ON tw_outbound_clicks (created_at)`,
  `CREATE INDEX IF NOT EXISTS tw_outbound_clicks_channel_idx ON tw_outbound_clicks (channel)`,
];

const MYSQL_V2 = [
  `CREATE TABLE IF NOT EXISTS tw_outbound_clicks (
     click_id VARCHAR(64) PRIMARY KEY,
     channel VARCHAR(32) NOT NULL,
     hotel_id VARCHAR(128) NOT NULL,
     reference_price DECIMAL(12, 2),
     currency VARCHAR(16) NOT NULL DEFAULT 'CNY',
     client_type VARCHAR(32) NOT NULL,
     user_id VARCHAR(64),
     session_id VARCHAR(128),
     disclaimer_version VARCHAR(32) NOT NULL,
     target_url LONGTEXT NOT NULL,
     meta LONGTEXT,
     created_at VARCHAR(40) NOT NULL,
     KEY tw_outbound_clicks_created_at_idx (created_at),
     KEY tw_outbound_clicks_channel_idx (channel)
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin`,
];

/** 版本化迁移：版本号只增不减，每步可重复执行（CREATE ... IF NOT EXISTS）。 */
const MIGRATIONS = [
  { version: 1, postgres: POSTGRES, mysql: MYSQL },
  { version: 2, postgres: POSTGRES_V2, mysql: MYSQL_V2 },
];

module.exports = { SCHEMA_VERSION, MIGRATIONS, META };
