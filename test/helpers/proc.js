'use strict';

const path = require('node:path');
const { spawnSync } = require('node:child_process');
const databases = require('./db');

const repo = path.resolve(__dirname, '../..');

// 子进程脚本超时：脚本在 db.init() 后断言失败时可能占着实例锁连接不退出，
// 没有超时会让整个测试文件挂死（CI 上表现为 test 步骤卡住几十分钟）。
const SCRIPT_TIMEOUT_MS = 90000;

/**
 * 把脚本包成统一的 async IIFE：无论成功/失败/断言，都一定调用 process.exit。
 *
 * 两个原因：
 * - 脚本里若同时有 `require` 和顶层 `await`，Node 24 的 `-e` 会报
 *   ERR_AMBIGUOUS_MODULE_SYNTAX；放进 async 函数体即可。
 * - 断言失败时若不显式退出，残留的数据库连接会让子进程永不结束，spawnSync 一直阻塞。
 */
function wrap(script) {
  return `(async () => {\n${script}\n})().then(() => process.exit(process.exitCode || 0), (err) => { console.error(err); process.exit(1); });\n`;
}

/**
 * 跑一段脚本（脚本可用 require('./src/db') 等，需自行 `await db.init()` / `await db.flush()`）。
 * extraEnv.DATABASE_URL 给出时用调用方的库；否则新建一个独立库，跑完删掉。
 * 返回值包含 spawnSync 的 error（超时/被杀时非空）。
 */
async function runScript(script, extraEnv = {}) {
  const own = extraEnv.DATABASE_URL ? null : await databases.createDatabase();
  const env = { ...process.env, ...(own ? { DATABASE_URL: own.url } : {}), ...extraEnv };
  try {
    const result = spawnSync(process.execPath, ['-e', wrap(script)], {
      cwd: repo, env, encoding: 'utf8',
      timeout: SCRIPT_TIMEOUT_MS, killSignal: 'SIGKILL',
    });
    return { ...result, env, url: env.DATABASE_URL };
  } finally {
    if (own) await own.drop().catch(() => {});
  }
}

module.exports = { repo, runScript, wrap, SCRIPT_TIMEOUT_MS };
