'use strict';

/**
 * 两种方言的表结构与版本化迁移。
 *
 * 表名/列名固定，见 design §4：
 *   tw_meta            (name PK, value)
 *   tw_users           (id PK, account UNIQUE, doc, updated_at)
 *   tw_trips           (id PK, user_id INDEX, doc, updated_at)
 *   tw_favorites       (user_id PK, doc)
 *   tw_destinations    (id PK, doc)
 *   tw_settings        (name PK, doc)
 *   tw_events          (id PK, at INDEX, doc)
 *   tw_revoked_tokens  (jti PK, expires_at)
 *
 * `doc` 在 PostgreSQL 是 jsonb，在 MySQL 是 JSON；记录整体序列化进去。
 */

const SCHEMA_VERSION = 1;

// tw_meta 必须先于版本查询存在（幂等），单独导出供 migrate() 在事务外预建。
const META = {
  postgres: `CREATE TABLE IF NOT EXISTS tw_meta (
     name VARCHAR(64) PRIMARY KEY,
     value JSONB NOT NULL
   )`,
  mysql: `CREATE TABLE IF NOT EXISTS tw_meta (
     name VARCHAR(64) PRIMARY KEY,
     value JSON NOT NULL
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
};

const POSTGRES = [
  META.postgres,
  `CREATE TABLE IF NOT EXISTS tw_users (
     id VARCHAR(64) PRIMARY KEY,
     account VARCHAR(191) NOT NULL UNIQUE,
     doc JSONB NOT NULL,
     updated_at BIGINT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS tw_trips (
     id VARCHAR(64) PRIMARY KEY,
     user_id VARCHAR(64) NOT NULL,
     doc JSONB NOT NULL,
     updated_at BIGINT NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS tw_trips_user_id_idx ON tw_trips (user_id)`,
  `CREATE TABLE IF NOT EXISTS tw_favorites (
     user_id VARCHAR(64) PRIMARY KEY,
     doc JSONB NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS tw_destinations (
     id VARCHAR(64) PRIMARY KEY,
     doc JSONB NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS tw_settings (
     name VARCHAR(64) PRIMARY KEY,
     doc JSONB NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS tw_events (
     id VARCHAR(64) PRIMARY KEY,
     at VARCHAR(40) NOT NULL,
     doc JSONB NOT NULL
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
     account VARCHAR(191) NOT NULL,
     doc JSON NOT NULL,
     updated_at BIGINT NOT NULL,
     UNIQUE KEY tw_users_account_idx (account)
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS tw_trips (
     id VARCHAR(64) PRIMARY KEY,
     user_id VARCHAR(64) NOT NULL,
     doc JSON NOT NULL,
     updated_at BIGINT NOT NULL,
     KEY tw_trips_user_id_idx (user_id)
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS tw_favorites (
     user_id VARCHAR(64) PRIMARY KEY,
     doc JSON NOT NULL
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS tw_destinations (
     id VARCHAR(64) PRIMARY KEY,
     doc JSON NOT NULL
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS tw_settings (
     name VARCHAR(64) PRIMARY KEY,
     doc JSON NOT NULL
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS tw_events (
     id VARCHAR(64) PRIMARY KEY,
     at VARCHAR(40) NOT NULL,
     doc JSON NOT NULL,
     KEY tw_events_at_idx (at)
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS tw_revoked_tokens (
     jti VARCHAR(191) PRIMARY KEY,
     expires_at BIGINT NOT NULL
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
];

/** 版本化迁移：版本号只增不减，每步可重复执行（CREATE ... IF NOT EXISTS）。 */
const MIGRATIONS = [
  { version: 1, postgres: POSTGRES, mysql: MYSQL },
];

module.exports = { SCHEMA_VERSION, MIGRATIONS, META };
