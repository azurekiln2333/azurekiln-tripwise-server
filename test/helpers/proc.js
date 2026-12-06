'use strict';

const path = require('node:path');
const { spawnSync } = require('node:child_process');
const databases = require('./db');

const repo = path.resolve(__dirname, '../..');

// 子进程脚本超时：脚本在 db.init() 后断言失败时可能占着实例锁连接不退出，
// 没有超时会让整个测试文件挂死（CI 上表现为 test 步骤卡住几十分钟）。
const SCRIPT_TIMEOUT_MS = 90000;

/** 给子进程准备一份独立数据库环境（DATABASE_URL 指向新建的测试库）。 */
async function databaseEnv(extraEnv = {}) {
  const database = await databases.createDatabase();
  return {
    database,
    env: { ...process.env, DATABASE_URL: database.url, ...extraEnv },
    cleanup: () => database.drop().catch(() => {}),
  };
}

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
 * 在独立数据库里跑一段脚本（脚本可用 require('./src/db') 等）。
 * 脚本需自行调用 `await db.init()` / `await db.flush()`。
 * 返回值包含 spawnSync 的 error（超时/被杀时非空）。
 */
async function runScript(script, extraEnv = {}) {
  const prepared = await databaseEnv(extraEnv);
  try {
    const result = spawnSync(process.execPath, ['-e', wrap(script)], {
      cwd: repo, env: prepared.env, encoding: 'utf8',
      timeout: SCRIPT_TIMEOUT_MS, killSignal: 'SIGKILL',
    });
    return { ...result, env: prepared.env, url: prepared.database.url };
  } finally {
    await prepared.cleanup();
  }
}

module.exports = { repo, runScript, databaseEnv, wrap, SCRIPT_TIMEOUT_MS };
