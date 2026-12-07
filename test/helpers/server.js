'use strict';

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const databases = require('./db');

const repo = path.resolve(__dirname, '../..');

function makeTempDir(prefix = 'server-') {
  const root = process.env.TEST_TMP_DIR || (process.platform === 'win32'
    ? `E:/MyNewProjects/Temp/azurekiln-tripwise-server-validation-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`
    : os.tmpdir());
  fs.mkdirSync(root, { recursive: true });
  return fs.mkdtempSync(path.join(root, prefix));
}

function recycleTempDir(directory) {
  if (!fs.existsSync(directory)) return;
  if (process.platform === 'win32') {
    const bin = 'E:/MyNewProjects/Temp/ARecyclerBin';
    fs.mkdirSync(bin, { recursive: true });
    fs.renameSync(directory, path.join(bin, `tripwise-${path.basename(directory)}-${Date.now()}`));
  } else fs.rmSync(directory, { recursive: true, force: true });
}

/**
 * 拉起一个独立数据库 + 独立 DATA_DIR 的 Tripwise 进程。
 *
 * @param {object} extraEnv 额外环境变量；`seed` 不进环境，而是启动前把种子数据写进测试库。
 * @param {object|null} initialData 启动前直接写入测试库的初始数据（不再经过 db.json）。
 *   形状同旧 db.json：{ users, trips, favorites, destinations, settings, events }。
 * @param {object} [options]
 *   - verify 默认 true：TRIPWISE_STORE_VERIFY=1，逐次提交后校验内存与数据库一致。
 *   - databaseUrl / extraEnv.DATABASE_URL：复用已有测试库（重启场景），此时库归调用方、不会删。
 */
async function startServer(extraEnv = {}, initialData = null, options = {}) {
  const { seed, ...env } = extraEnv;
  extraEnv = env;
  const verify = options.verify === undefined ? true : options.verify;
  // 显式传入 DATABASE_URL（重启场景）时，库归调用方：既不新建也不删。
  const external = extraEnv.DATABASE_URL || options.databaseUrl;
  // 调用方可以用 options.dropDatabase=false 保留自建的库（需要在库上做旁路断言时）。
  const ownsDatabase = !external && options.dropDatabase !== false;
  // dataDir 只放密钥等本机文件；业务数据全部在测试库里。
  const dataDir = makeTempDir();
  const database = external
    ? { url: external, drop: async () => {} }
    : await databases.createDatabase();
  const cleanupDir = () => { try { recycleTempDir(extraEnv.DATA_DIR || dataDir); } catch (_) { /* 已回收 */ } };
  const cleanupDatabase = () => (ownsDatabase ? database.drop().catch(() => {}) : Promise.resolve());
  try {
    const initial = initialData ? structuredClone(initialData) : {};
    if (seed) {
      const admins = seed.admins || [];
      initial.users = [...(initial.users || []), ...admins.map((admin) => ({
        id: admin.id || `seed-admin-${admin.account}`,
        account: String(admin.account).trim().toLowerCase(),
        nickname: admin.nickname || '管理员',
        passwordHash: require('../../src/passwords').hashPassword(admin.password),
        source: 'local', role: 'admin', disabled: false,
      }))];
      if (seed.sso) {
        const ssoConfig = require('../../src/sso-config');
        const current = ssoConfig.normalizeStored({});
        initial.settings = { ...(initial.settings || {}), sso: ssoConfig.validate(seed.sso, current) };
      }
    }
    await databases.seedDatabase(database.url, initial);
  } catch (err) {
    cleanupDir();
    await cleanupDatabase();
    throw err;
  }
  let child;
  let output = '';
  let errors = '';
  let stopping;
  function stop() {
    if (!stopping) stopping = (async () => {
      if (child.exitCode === null && child.signalCode === null) {
        await new Promise((resolve) => {
          child.once('exit', resolve);
          child.kill();
        });
      }
      await cleanupDatabase();
      cleanupDir();
    })();
    return stopping;
  }
  try {
    child = spawn(process.execPath, [path.join(repo, 'src/server.js')], {
      cwd: repo,
      env: {
        ...process.env, HOST: '127.0.0.1', PORT: '0', DATA_DIR: extraEnv.DATA_DIR || dataDir,
        DATABASE_URL: database.url,
        ...(verify ? { TRIPWISE_STORE_VERIFY: '1' } : {}),
        ...extraEnv,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    cleanupDir();
    await cleanupDatabase();
    throw err;
  }
  child.stderr.on('data', (chunk) => { errors += chunk; });
  const base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Server startup timed out: ${errors}`)), 30000);
    child.once('error', (err) => { clearTimeout(timer); reject(err); });
    child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`Server exited ${code}: ${errors}`)); });
    child.stdout.on('data', (chunk) => {
      output += chunk;
      const found = output.match(/listening on http:\/\/localhost:(\d+)/);
      if (found) { clearTimeout(timer); resolve(`http://127.0.0.1:${found[1]}`); }
    });
  }).catch(async (err) => { await stop(); throw err; });

  return {
    base,
    child,
    dataDir,
    database: database.url,
    databaseName: database.database,
    stop,
    output: () => output,
    stderr: () => errors,
  };
}
module.exports = { startServer, makeTempDir, recycleTempDir };
