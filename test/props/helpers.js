'use strict';

// 先设置临时 DATA_DIR，避免加载 config/secretbox 时在 worktree 生成 data/。
const databases = require('../helpers/db');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { makeTempDir, recycleTempDir } = require('../helpers/tmp');

const repo = path.resolve(__dirname, '../..');
const srcPrefix = path.join(repo, 'src') + path.sep;
const FAKE_JWT_SECRET = 'prop-test-jwt-secret-0123456789';
const MANAGED_ENV = ['DATA_DIR', 'DATABASE_URL', 'JWT_SECRET', 'FORCE_PASSWORD_LOGIN',
  'OIDC_ALLOW_INSECURE_HTTP', 'TRIPWISE_STORE_VERIFY'];

function clearModules() {
  for (const key of Object.keys(require.cache)) if (key.startsWith(srcPrefix)) delete require.cache[key];
}

function combineFailures(original, cleanup) {
  const error = new AggregateError([original, cleanup], `${original?.message || String(original)}\n${cleanup.message}`, { cause: original });
  error.code = cleanup.code === 'fixture_cleanup_failed' ? cleanup.code : original?.code;
  return error;
}

/**
 * 一个 world 独占一个 SQL 库和 DATA_DIR；属性之间不共享脏记录、实例锁或模块单例。
 * restart() 保留同一个库与密钥，真正 close/init；close() 先提交，再断连、删库、回收目录。
 * mutant 只改变本进程编译的源码，不写产品文件；用于 CI 验证同一属性能杀死历史缺陷。
 */
async function world(data = {}, { env = {}, mutant, verify = true } = {}) {
  clearModules();
  const saved = Object.fromEntries(MANAGED_ENV.map((key) => [key, process.env[key]]));
  const dataDir = makeTempDir('prop-sql-');
  const originalLoader = Module._extensions['.js'];
  const applied = new Set();
  let database;
  let db;
  let closing;

  async function cleanup(errors) {
    try {
      Module._extensions['.js'] = originalLoader;
      clearModules();
      try { if (database) await database.drop(); }
      catch (error) { errors.push({ stage: 'drop', error }); }
      try { recycleTempDir(dataDir); }
      catch (error) { errors.push({ stage: 'recycle', error }); }
    } finally {
      // 文件系统清理失败也不能把下一个 world 留在当前库、密钥或应急环境里。
      for (const key of MANAGED_ENV) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
      }
    }
  }

  function close() {
    if (!closing) closing = (async () => {
      const errors = [];
      try { if (db && !db.isFailed()) await db.flush(); }
      catch (error) { errors.push({ stage: 'flush', error }); }
      try { if (db) await db.close(); }
      catch (error) { errors.push({ stage: 'db.close', error }); }
      await cleanup(errors);
      if (!errors.length) return;
      const failure = new AggregateError(errors.map((entry) => entry.error),
        `world cleanup failed: ${errors.map((entry) => `${entry.stage}: ${entry.error.message}`).join('; ')}`);
      // 已实际应用的 mutant 可把验证不一致留到末次 flush；保留这些行为错误，
      // 但只要还有任一真正清理失败，就必须整体作为 fixture 错误向外传播。
      failure.code = applied.size && errors.every((entry) => entry.stage === 'flush' && entry.error.code === 'storage_inconsistent')
        ? 'storage_inconsistent' : 'fixture_cleanup_failed';
      throw failure;
    })();
    return closing;
  }

  try {
    database = await databases.createDatabase();
    if (Object.keys(data).length) await databases.seedDatabase(database.url, structuredClone(data));
    Object.assign(process.env, {
      DATA_DIR: dataDir, DATABASE_URL: database.url, JWT_SECRET: FAKE_JWT_SECRET,
      FORCE_PASSWORD_LOGIN: '', OIDC_ALLOW_INSECURE_HTTP: '', TRIPWISE_STORE_VERIFY: verify ? '1' : '', ...env,
    });
    if (mutant) {
      const changes = Array.isArray(mutant) ? mutant : [mutant];
      Module._extensions['.js'] = (loaded, filename) => {
        const matches = changes.filter((change) => filename === path.join(repo, change.file));
        if (!matches.length) return originalLoader(loaded, filename);
        let source = fs.readFileSync(filename, 'utf8').replace(/\r\n/g, '\n');
        for (const change of matches) {
          if (source.split(change.before).length !== 2) throw new Error(`mutant anchor is not unique: ${change.id}`);
          source = source.replace(change.before, change.after);
          applied.add(change.id);
        }
        loaded._compile(source, filename);
      };
    }
    db = require('../../src/db');
    await db.init();
    const modules = {
      db, config: require('../../src/config'), auth: require('../../src/auth'), jwt: require('../../src/jwt'),
      settings: require('../../src/settings'), passwords: require('../../src/passwords'),
      appSettings: require('../../src/app-settings'), bootstrap: require('../../src/bootstrap'),
      ssoConfig: require('../../src/sso-config'), ssoUsers: require('../../src/sso-users'), oidc: require('../../src/oidc'),
    };
    return {
      ...modules, dataDir, database, applied,
      routes(name) { return require(`../../src/routes/${name}`); },
      async read() {
        const store = require('../../src/store').openStore(database.url);
        try {
          await store.connect({ timeoutMs: 10000, retryMs: 200 });
          return await store.readAll();
        } finally { await store.close(); }
      },
      async restart() {
        await db.flush();
        await db.close();
        await db.init();
      },
      close,
    };
  } catch (error) {
    try { await close(); }
    catch (cleanupError) { throw combineFailures(error, cleanupError); }
    throw error;
  }
}

async function replay(data, fn, options) {
  const w = await world(data, options);
  let value;
  let failed = false;
  let failure;
  try { value = await fn(w); }
  catch (error) { failed = true; failure = error; }
  try { await w.close(); }
  catch (cleanupError) { throw failed ? combineFailures(failure, cleanupError) : cleanupError; }
  if (failed) throw failure;
  return value;
}

/** 保留完整鉴权包装器：ctx.auth 不能伪造后绕过 requireAdmin。 */
function routes(w, ...names) {
  const router = {
    handlers: {},
    add(method, pathname, ...handlers) { this.handlers[`${method} ${pathname}`] = handlers; },
  };
  for (const method of ['get', 'post', 'put', 'delete']) {
    router[method] = (pathname, ...handlers) => router.add(method.toUpperCase(), pathname, ...handlers);
  }
  for (const name of names) w.routes(name).registerRoutes(router);
  return router.handlers;
}

async function call(w, handlers, name, { actor, token, params = {}, body = {}, query = {}, cookie = '', host = 'localhost:17652' } = {}) {
  const out = { status: null, body: null, location: null, cookies: [] };
  const access = token || (actor && w.auth.issueLocalTokens(actor).access_token);
  const res = {
    writableEnded: false,
    writeHead(status, headers = {}) {
      out.status = status;
      out.location = headers.Location || null;
      if (headers['Set-Cookie']) out.cookies.push(...[].concat(headers['Set-Cookie']));
    },
    end() { this.writableEnded = true; },
  };
  const ctx = {
    params, body, query, res,
    req: { headers: { host, ...(access ? { authorization: `Bearer ${access}` } : {}), ...(cookie ? { cookie } : {}) }, socket: {} },
    json(status, payload) { out.status = status; out.body = payload; res.writableEnded = true; },
  };
  for (const handler of handlers[name]) {
    await handler(ctx);
    if (res.writableEnded) break;
  }
  await w.db.flush();
  return out;
}

const usersDb = (users) => ({ users });
module.exports = { world, replay, routes, call, usersDb, repo, FAKE_JWT_SECRET };
