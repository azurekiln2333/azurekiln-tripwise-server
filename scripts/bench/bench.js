'use strict';

/**
 * 常见 HTTP 路径，固定并发 32；每次新建一个临时 SQL 库。
 * 用法：TEST_DATABASE_URL=... node scripts/bench/bench.js [repo=.] [N=2000]
 */
const { positive, withServer, user, trip, tripBody, request, login, measure, timings, main } = require('./lib');
const samples = positive(process.argv[3], 2000, 'N');

main(async () => {
  const owner = await user();
  await withServer({ users: [owner], trips: Array.from({ length: 20 }, (_, i) => trip(`own-${i}`, owner.id)) }, async ({ base, database }) => {
    const token = await login(base);
    for (const [name, method, route, body, expected] of [
      ['health.c32', 'GET', '/api/health', undefined, 200],
      ['trips.small.c32', 'GET', '/api/trips', undefined, 200],
      ['write.small.c32', 'POST', '/api/trips', tripBody, 201],
      ['static.c32', 'GET', '/', undefined, 200],
    ]) {
      const result = await measure(() => request(base, method, route, body, token, expected), { samples, concurrency: 32, warmup: 100 });
      timings(name, result, database.dialect);
    }
  });
});
