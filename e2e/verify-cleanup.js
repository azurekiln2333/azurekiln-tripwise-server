'use strict';

// CI 的 e2e job 独占 PostgreSQL 服务；测试结束后不得靠容器销毁来掩盖 fixture 泄漏。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const { Client } = require('pg');

async function main() {
  const connectionString = process.env.TEST_DATABASE_URL;
  assert.ok(connectionString, 'e2e cleanup verification requires TEST_DATABASE_URL');
  const client = new Client({ connectionString });
  await client.connect();
  try {
    const { rows } = await client.query("SELECT datname FROM pg_database WHERE datname LIKE 'tw_t_%'");
    assert.deepEqual(rows, [], 'the browser fixture must drop its isolated database');
  } finally { await client.end(); }
  const directories = fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith('tripwise-e2e-'));
  assert.deepEqual(directories, [], 'the browser fixture must remove its temporary data directory');
  for (const port of [17652, 17653]) {
    let active = false;
    try { const response = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1000) }); active = Boolean(response); }
    catch (_) { /* 已退出的 listener 不再接受请求。 */ }
    assert.equal(active, false, `browser fixture listener ${port} must stop`);
  }
  console.log('E2E cleanup verified: no isolated database, temporary data or listeners remain');
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
