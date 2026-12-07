'use strict';

/**
 * `npm run bench -- [target repo=.] [repeats=3]`。
 * 同一套测量脚本可指向 SQL 基线与当前 checkout，避免两套负载混淆前后差异。
 * TEST_DATABASE_URL / DATABASE_URL 需要 CREATE/DROP 权限；每项测量新建/回收独立库。
 * 不属于 npm test 或 push CI。只在手动 Bench workflow 中执行。
 */
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { target, positive, metadata } = require('./lib');
const repeats = positive(process.argv[3], 3, 'repeats');
console.log(`BENCH_METADATA ${JSON.stringify({ ...metadata(), repeats })}`);

for (let repeat = 1; repeat <= repeats; repeat += 1) {
  for (const script of ['bench.js', 'probe.js', 'bench-scale.js']) {
    console.log(`\n=== repeat ${repeat}/${repeats}: ${script} ===`);
    const result = spawnSync(process.execPath, [path.join(__dirname, script), target], {
      stdio: 'inherit', timeout: 10 * 60 * 1000, killSignal: 'SIGKILL',
    });
    if (result.error) console.error(result.error);
    if (result.error || result.status !== 0) process.exit(result.status || 1);
  }
}
console.log('\nReference only: node scripts/bench/ceilings.js [target repo]');
