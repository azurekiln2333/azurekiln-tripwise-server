'use strict';

/**
 * `npm run bench` 入口：依次跑轻量脚本 bench.js（吞吐/延迟）与 probe.js（健康检查风暴 + 损坏库探针），
 * 每个约 10 秒。重型规模压测与上限分析单独跑：
 *   npm run bench:scale     node scripts/bench/bench-scale.js . 5000 100000 300
 *   npm run bench:ceilings  node scripts/bench/ceilings.js .
 *   npm run bench:probe     node scripts/bench/probe.js .
 * 代码清单/覆盖率/重复度（供精简线用）在 scripts/bench/slim/ 下。
 */

const { spawnSync } = require('node:child_process');
const path = require('node:path');

const repo = path.resolve(__dirname, '../..');
for (const script of ['bench.js', 'probe.js']) {
  console.log(`\n=== ${script} ===`);
  const result = spawnSync(process.execPath, [path.join(__dirname, script), repo], { stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status || 1);
}
console.log('\n(重型: npm run bench:scale / npm run bench:ceilings)');
