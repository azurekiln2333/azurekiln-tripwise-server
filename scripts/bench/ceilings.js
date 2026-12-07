'use strict';
/**
 * 上限参考：裸 HTTP、扫描/Map 微基准、真实 SQL 单记录事务与 KDF。
 * 这些不是产品加速倍数；只供辨别客户端/CPU/数据库开销，不再模拟废弃的文件存储。
 * 用法：TEST_DATABASE_URL=... node scripts/bench/ceilings.js [repo=.]
 */
const http = require('node:http');
const { passwords, stop, withServer, user, trip, request, measure, timings, main, openStore } = require('./lib');

main(async () => {
  const bare = http.createServer((_req, res) => { res.setHeader('Content-Type', 'application/json'); res.end('{"status":"ok"}'); });
  await new Promise((resolve) => bare.listen(0, '127.0.0.1', resolve));
  try {
    timings('reference.http_floor', await measure(() => request(`http://127.0.0.1:${bare.address().port}`, 'GET', '/'), { samples: 1000 }), 'none');
  } finally { await new Promise((resolve) => bare.close(resolve)); }

  const records = Array.from({ length: 100000 }, (_, i) => trip(`reference-${i}`, `u-${i % 5000}`));
  const index = new Map();
  for (const item of records) {
    if (!index.has(item.userId)) index.set(item.userId, []);
    index.get(item.userId).push(item);
  }
  let consumed = 0;
  timings('reference.array_scan', await measure(() => { consumed += records.filter((item) => item.userId === 'u-17').length; }), 'none');
  timings('reference.map_lookup', await measure(() => { consumed += index.get('u-17').length; }, { samples: 10000 }), 'none');
  console.log(`reference sink: ${consumed} (microbenchmarks, not actual product indexes)`);
  timings('reference.kdf', await measure(() => passwords.hashPassword('bench-password-1'), { samples: 10, warmup: 2 }), 'none');

  await withServer({ users: [await user()] }, async ({ child, database }) => {
    // 停服务后释放实例锁，参考测量也不在活跃实例背后直接改库。
    await stop(child);
    const store = openStore(database.url);
    await store.connect();
    try {
      const record = trip('reference-write', 'bench-user');
      timings('reference.sql_one_row_commit', await measure(() => store.write({ trips: { set: [record], del: [] } }), { samples: 100 }), database.dialect);
    } finally { await store.close(); }
  });
});
