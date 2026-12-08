'use strict';

const { spawn, spawnSync } = require('node:child_process');
const path = require('node:path');
const databases = require('./db');
const { makeTempDir, recycleTempDir } = require('./tmp');

const repo = path.resolve(__dirname, '../..');
const STARTUP_TIMEOUT_MS = 30000;

/**
 * 在子进程里用真实的 sso-config 校验并加密 SSO 种子。
 * 必须用服务将使用的环境：OIDC_ALLOW_INSECURE_HTTP 决定 issuer 是否合法，
 * clientSecret 用该 DATA_DIR 的 master.key（或 SETTINGS_ENCRYPTION_KEY）加密，服务启动后才能解开。
 */
function validateSso(input, env) {
  const script = `
    const sso = require('./src/sso-config');
    const input = JSON.parse(process.argv[1]);
    process.stdout.write(JSON.stringify(sso.validate(input, sso.normalizeStored({}))));
  `;
  const result = spawnSync(process.execPath, ['-e', script, JSON.stringify(input)], {
    cwd: repo, env, encoding: 'utf8', timeout: STARTUP_TIMEOUT_MS, killSignal: 'SIGKILL',
  });
  if (result.status !== 0) {
    throw new Error(`SSO seed failed: ${result.stderr || result.stdout || (result.error && result.error.message)}`);
  }
  return JSON.parse(result.stdout);
}

async function initialRows(seed, initialData, env) {
  const initial = initialData ? structuredClone(initialData) : {};
  if (!seed) return initial;
  const { hashPassword } = require('../../src/passwords');
  initial.users = [...(initial.users || []), ...(await Promise.all((seed.admins || []).map(async (admin) => ({
    id: admin.id || `seed-admin-${admin.account}`,
    account: String(admin.account).trim().toLowerCase(),
    nickname: admin.nickname || '管理员',
    passwordHash: await hashPassword(admin.password),
    source: 'local', role: 'admin', disabled: false,
  }))))];
  if (seed.sso) initial.settings = { ...(initial.settings || {}), sso: validateSso(seed.sso, env) };
  return initial;
}

/**
 * 拉起一个 Tripwise 服务进程。
 *
 * @param {object} extraEnv 额外环境变量；`seed` 不进环境，而是启动前写进测试库
 *   （`{ admins: [{ account, password }], sso: {面板输入} }`）。
 * @param {object|null} initialData 启动前直接写进测试库的行：{ users, trips, favorites, destinations, settings, events }。
 *   只写给出的数据；默认设置与目的地播种由服务自己的启动迁移完成。
 * @param {object} [options]
 *   - verify 默认 true：TRIPWISE_STORE_VERIFY=1，提交后校验内存与数据库一致。
 *   - databaseUrl / extraEnv.DATABASE_URL：使用调用方的库（调用方负责删库），否则新建、stop() 时删掉。
 *
 * 返回的句柄：
 *   - halt()    停掉服务进程，保留数据库和 DATA_DIR（之后可以跑占实例锁的脚本）。
 *   - restart() halt() 后在同一个库、同一个 DATA_DIR 上重新启动（JWT 密钥与 master.key 不变）。
 *   - stop()    halt() 并回收自建的库和 DATA_DIR。
 *   读库（openStore().readAll()）不取实例锁，服务运行时也可以直接读。
 */
async function startServer(extraEnv = {}, initialData = null, options = {}) {
  const { seed, ...env } = extraEnv;
  const verify = options.verify === undefined ? true : options.verify;
  const external = env.DATABASE_URL || options.databaseUrl || '';
  const ownsDir = !env.DATA_DIR;
  const dataDir = env.DATA_DIR || makeTempDir();
  const handle = { base: null, child: null, dataDir, database: null };
  let database = null;
  let current = { output: '', errors: '' };
  let childEnv = null;
  let cleaned = false;

  async function halt() {
    const child = handle.child;
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    await new Promise((resolve) => {
      child.once('exit', resolve);
      child.kill();
    });
  }

  async function cleanup() {
    if (cleaned) return;
    cleaned = true;
    if (database && database.owned) await database.drop().catch(() => {});
    if (ownsDir) {
      try { recycleTempDir(dataDir); } catch (_) { /* 已回收 */ }
    }
  }

  function spawnServer() {
    const run = { output: '', errors: '' };
    current = run;
    const child = spawn(process.execPath, [path.join(repo, 'src/server.js')], {
      cwd: repo, env: childEnv, stdio: ['ignore', 'pipe', 'pipe'],
    });
    handle.child = child;
    child.stdout.on('data', (chunk) => { run.output += chunk; });
    child.stderr.on('data', (chunk) => { run.errors += chunk; });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Server startup timed out: ${run.errors}`)), STARTUP_TIMEOUT_MS);
      const onExit = (code) => { clearTimeout(timer); reject(new Error(`Server exited ${code}: ${run.errors}`)); };
      child.once('exit', onExit);
      child.once('error', (err) => { clearTimeout(timer); reject(err); });
      child.stdout.on('data', function onData() {
        const found = run.output.match(/listening on http:\/\/localhost:(\d+)/);
        if (!found) return;
        clearTimeout(timer);
        child.off('exit', onExit);
        child.stdout.off('data', onData);
        handle.base = `http://127.0.0.1:${found[1]}`;
        resolve(handle);
      });
    });
  }

  try {
    database = external
      ? { url: external, owned: false }
      : { ...(await databases.createDatabase()), owned: true };
    handle.database = database.url;
    childEnv = {
      ...process.env, HOST: '127.0.0.1', PORT: '0', DATA_DIR: dataDir, DATABASE_URL: database.url,
      ...(verify ? { TRIPWISE_STORE_VERIFY: '1' } : {}),
      ...env,
    };
    // 只在调用方给了数据时写库：重启、复用库时绝不重复播种。
    if (seed || initialData) await databases.seedDatabase(database.url, await initialRows(seed, initialData, childEnv));
    await spawnServer();
  } catch (err) {
    await halt();
    await cleanup();
    throw err;
  }

  handle.halt = halt;
  handle.restart = async () => {
    await halt();
    try {
      return await spawnServer();
    } catch (err) {
      await halt();
      throw err;
    }
  };
  handle.stop = async () => {
    await halt();
    await cleanup();
  };
  handle.output = () => current.output;
  handle.stderr = () => current.errors;
  return handle;
}

module.exports = { startServer, makeTempDir, recycleTempDir };
