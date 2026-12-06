'use strict';

const { StoreConfigError } = require('./errors');
const { createPostgresAdapter } = require('./postgres');
const { createMysqlAdapter } = require('./mysql');

/**
 * DATABASE_URL 按 scheme 选择方言：
 *   postgres:// / postgresql:// → PostgreSQL
 *   mysql://                    → MySQL
 * 没有合法 DATABASE_URL 时直接抛错（不回落文件存储）。
 */
function dialectOf(databaseUrl) {
  const raw = String(databaseUrl || '').trim();
  if (!raw) throw new StoreConfigError('缺少 DATABASE_URL：必须设置为 postgres:// 或 mysql:// 连接串');
  let parsed;
  try {
    parsed = new URL(raw);
  } catch (_) {
    throw new StoreConfigError('DATABASE_URL 不是合法的连接串 URL');
  }
  const scheme = parsed.protocol.replace(/:$/, '').toLowerCase();
  if (scheme === 'postgres' || scheme === 'postgresql') return 'postgres';
  if (scheme === 'mysql') return 'mysql';
  throw new StoreConfigError(`不支持的 DATABASE_URL 协议 "${scheme}"：只支持 postgres:// 或 mysql://`);
}

function openStore(databaseUrl, options = {}) {
  const dialect = dialectOf(databaseUrl);
  if (dialect === 'postgres') return createPostgresAdapter(databaseUrl.trim(), options);
  return createMysqlAdapter(databaseUrl.trim(), options);
}

module.exports = { openStore, dialectOf };
