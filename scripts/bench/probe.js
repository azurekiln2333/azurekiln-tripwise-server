'use strict';
/**
 * 固定 16 路登录风暴中的 health 延迟与 logins/s（成功登录包含真实 SQL 提交）。
 * 用法：TEST_DATABASE_URL=... node scripts/bench/probe.js [repo=.] [durationMs=5000]
 */
const { positive, ms, withServer, user, request, login, metric, main } = require('./lib');
const duration = positive(process.argv[3], 5000, 'durationMs');
const workers = 16;

async function health(base, durationMs) {
  const latencies = [];
  const deadline = Date.now() + durationMs;
  while (Date.now() < deadline) {
    const started = process.hrtime.bigint();
    await request(base, 'GET', '/api/health');
    latencies.push(ms(started));
  }
  latencies.sort((a, b) => a - b);
  return { p50: latencies[Math.floor(latencies.length * 0.5)], p99: latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.99))], samples: latencies.length };
}

main(async () => {
  await withServer({ users: [await user()] }, async ({ base, database }) => {
    // 先预热 KDF、SQL 连接池与 HTTP 连接。
    await login(base);
    const idle = await health(base, 1500);
    metric('health.idle.p50', idle.p50, 'ms', database.dialect, { samples: idle.samples });
    metric('health.idle.p99', idle.p99, 'ms', database.dialect, { samples: idle.samples });
    let running = true, completed = 0, failure;
    const started = process.hrtime.bigint();
    const pending = Array.from({ length: workers }, async () => {
      try {
        while (running) { await login(base); completed += 1; }
      } catch (err) { failure ||= err; running = false; }
    });
    let busy;
    try { busy = await health(base, duration); }
    finally { running = false; await Promise.all(pending); }
    if (failure) throw failure;
    const seconds = ms(started) / 1000;
    metric('health.login_storm.p50', busy.p50, 'ms', database.dialect, { workers, samples: busy.samples });
    metric('health.login_storm.p99', busy.p99, 'ms', database.dialect, { workers, samples: busy.samples });
    metric('login.throughput', completed / seconds, 'ops/s', database.dialect, { workers, completed, seconds });
  });
});
