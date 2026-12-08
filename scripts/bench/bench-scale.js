'use strict';
/**
 * 规模压测：SQL 播种 5k 用户 / 总计 100k 行程；目标用户保持 20 条，避免响应大小混淆扫描成本。
 * 写延迟包含服务的 commit-before-response，不用 sleep 或文件大小推测提交完成。
 * 用法：TEST_DATABASE_URL=... node scripts/bench/bench-scale.js [repo=.] [users=5000] [trips=100000] [N=300]
 */
const { positive, withServer, user, trip, tripBody, request, login, measure, timings, metric, main } = require('./lib');
const users = positive(process.argv[3], 5000, 'users');
const trips = positive(process.argv[4], 100000, 'trips');
const samples = positive(process.argv[5], 300, 'N');
if (trips < 20) throw new Error('trips must be at least 20');

main(async () => {
  const owner = await user();
  const allUsers = [owner, ...Array.from({ length: users }, (_, i) => ({ ...owner, id: `other-${i}`, account: `other-${i}@example.test`, passwordHash: null, role: 'user' }))];
  const allTrips = Array.from({ length: trips }, (_, i) => trip(`scale-${i}`, i < 20 ? owner.id : `other-${(i - 20) % users}`));
  console.log(`SQL scale fixture: ${allUsers.length} users, ${allTrips.length} trips, owner has 20 trips`);
  await withServer({ users: allUsers, trips: allTrips }, async ({ base, database, startupMs }) => {
    const token = await login(base);
    const own = await request(base, 'GET', '/api/trips', undefined, token);
    if (own.trips.length !== 20) throw new Error(`expected 20 own trips, got ${own.trips.length}`);
    metric('startup.scale', startupMs, 'ms', database.dialect, { users: allUsers.length, trips });
    timings('trips.scale', await measure(() => request(base, 'GET', '/api/trips', undefined, token), { samples }), database.dialect, { trips });
    timings('write.scale', await measure(() => request(base, 'POST', '/api/trips', tripBody, token, 201), { samples }), database.dialect, { trips });
  });
});
