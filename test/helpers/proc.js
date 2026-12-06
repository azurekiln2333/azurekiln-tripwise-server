'use strict';

const path = require('node:path');
const { spawnSync } = require('node:child_process');
const databases = require('./db');

const repo = path.resolve(__dirname, '../..');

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
 * 在独立数据库里跑一段脚本（脚本可用 require('./src/db') 等）。
 * 脚本需自行调用 `await db.init()` / `await db.flush()`。
 */
async function runScript(script, extraEnv = {}) {
  const prepared = await databaseEnv(extraEnv);
  try {
    const result = spawnSync(process.execPath, ['-e', script], {
      cwd: repo, env: prepared.env, encoding: 'utf8',
    });
    return { ...result, env: prepared.env, url: prepared.database.url };
  } finally {
    await prepared.cleanup();
  }
}

module.exports = { repo, runScript, databaseEnv };
