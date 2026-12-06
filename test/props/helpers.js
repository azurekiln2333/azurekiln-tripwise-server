'use strict';

/**
 * 属性测试共享脚手架。
 *
 * 重放语义：每次 world() 都把 src/ 下所有模块从 require 缓存里丢掉、重新指向新的 DATA_DIR 再加载，
 * 于是模块级状态（db.state、config 单例、settings 缓存）全部从零开始 —— 等价于「换一份数据目录重启服务」，
 * 但每次只要几毫秒，属性测试才能跑到几千轮。
 */

const fs = require('node:fs');
const path = require('node:path');
const { makeTempDir, recycleTempDir } = require('../helpers/server');

const repo = path.resolve(__dirname, '../..');
const srcPrefix = path.join(repo, 'src') + path.sep;

/** 子进程/重放固定使用一把假密钥，保证「重启」前后签发的令牌可互相比较。 */
const FAKE_JWT_SECRET = 'prop-test-jwt-secret-0123456789';
const MANAGED_ENV = ['DATA_DIR', 'JWT_SECRET', 'FORCE_PASSWORD_LOGIN', 'OIDC_ALLOW_INSECURE_HTTP'];

function clearModules() {
  for (const key of Object.keys(require.cache)) if (key.startsWith(srcPrefix)) delete require.cache[key];
}

/**
 * 打开一个全新的模块世界（= 重启服务）。
 * @param {string} dataDir 该世界的 DATA_DIR
 * @param {object} [options] { env: 额外环境变量 }
 */
function world(dataDir, { env = {} } = {}) {
  clearModules();
  const saved = Object.fromEntries(MANAGED_ENV.map((key) => [key, process.env[key]]));
  process.env.DATA_DIR = dataDir;
  process.env.JWT_SECRET = FAKE_JWT_SECRET;
  process.env.FORCE_PASSWORD_LOGIN = '';
  process.env.OIDC_ALLOW_INSECURE_HTTP = '';
  Object.assign(process.env, env);
  const modules = {
    db: require('../../src/db'),
    config: require('../../src/config'),
    auth: require('../../src/auth'),
    jwt: require('../../src/jwt'),
    settings: require('../../src/settings'),
    passwords: require('../../src/passwords'),
    appSettings: require('../../src/app-settings'),
    bootstrap: require('../../src/bootstrap'),
    ssoConfig: require('../../src/sso-config'),
    ssoUsers: require('../../src/sso-users'),
    oidc: require('../../src/oidc'),
  };
  let closed = false;
  return {
    ...modules,
    dataDir,
    /** 路由模块在 require 时就绑定了 db，所以必须按需从当前世界加载。 */
    routes(name) { return require(`../../src/routes/${name}`); },
    /** 落盘并丢弃缓存；之后再用 world() 打开就是另一个「进程」。 */
    close() {
      if (closed) return;
      closed = true;
      try { modules.db.saveNow(); } catch (_) { /* 数据目录已回收时忽略 */ }
      clearModules();
      for (const key of MANAGED_ENV) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
      }
    },
  };
}

/** 在全新世界里执行 fn，结束后落盘 + 还原。 */
async function replay(dataDir, fn, options) {
  const w = world(dataDir, options);
  try { return await fn(w); } finally { w.close(); }
}

function newDataDir(prefix = 'prop-') {
  return makeTempDir(prefix);
}

function recycle(dir) {
  recycleTempDir(dir);
}

/** 预置 db.json：迁移会补齐缺失的集合与字段，所以这里只写关注的东西。 */
function seed(dataDir, data) {
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify(data));
}

function readDb(dataDir) {
  return JSON.parse(fs.readFileSync(path.join(dataDir, 'db.json'), 'utf8'));
}

/** 一个只有本地账号的初始 db.json。 */
function usersDb(users) {
  return { users };
}

module.exports = {
  world, replay, newDataDir, recycle, seed, readDb, usersDb,
  repo, FAKE_JWT_SECRET,
};
