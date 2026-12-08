'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const databases = require('../helpers/db'); // DATA_DIR 必须先于 src/config 初始化。
const { Router } = require('../../src/router');
const stores = require('../../src/store');
const { openStore } = stores;
// db 只在加载时捕获 openStore：保留真实适配器，测试可以 gate verify 的 readAll。
let activeAdapter;
stores.openStore = (...args) => { activeAdapter = openStore(...args); return activeAdapter; };
const db = require('../../src/db');
stores.openStore = openStore;
const auth = require('../../src/auth');
const { explore } = require('./explore');

const router = new Router();
for (const route of ['auth', 'admin', 'admin-sso', 'admin-settings', 'oidc']) {
  require(`../../src/routes/${route}`).registerRoutes(router);
}

/** 只测真实处理器，不声称覆盖 HTTP 响应提交屏障；该屏障另用 startServer 测。 */
async function call(method, pathname, { body = {}, token, headers = {}, commit = true } = {}) {
  const url = new URL(pathname, 'http://invariants.test');
  const matched = router.match(method, url.pathname.replace(/\/+$/, '') || '/');
  assert.ok(matched, `unregistered invariant test route: ${method} ${pathname}`);
  let status = 200;
  let payload;
  let ended = false;
  const captured = {};
  const res = {
    setHeader(name, value) { captured[name.toLowerCase()] = value; },
    writeHead(code, values = {}) {
      status = code;
      for (const [name, value] of Object.entries(values)) res.setHeader(name, value);
    },
    end(chunk) {
      ended = true;
      if (chunk !== undefined) payload = JSON.parse(String(chunk));
    },
    get writableEnded() { return ended; },
  };
  const ctx = {
    req: {
      method, url: url.pathname + url.search, socket: {},
      headers: { host: 'invariants.test', ...headers, ...(token ? { authorization: `Bearer ${token}` } : {}) },
    },
    res, params: matched.params, query: Object.fromEntries(url.searchParams), body,
    json(code, value) {
      if (ended) return;
      status = code;
      payload = JSON.parse(JSON.stringify(value));
      ended = true;
    },
  };
  for (const handler of matched.handlers) {
    await handler(ctx);
    if (ended) break;
  }
  assert.equal(ended, true, 'handler must finish its response');
  // server.js 对所有匹配的 API（包括 OIDC GET 回调）都 flush。
  if (commit) await db.flush();
  return { status, body: payload, headers: captured };
}

function records(data) {
  return {
    users: data.users, trips: data.trips, destinations: data.destinations, events: data.events,
    favorites: Object.entries(data.favorites).map(([userId, ids]) => ({ userId, ids })),
    settings: Object.entries(data.settings).map(([name, value]) => ({ name, value })),
    revoked: data.revoked instanceof Map
      ? [...data.revoked].map(([jti, exp]) => ({ jti, exp })) : data.revoked,
  };
}

function recordKey(collection, row) {
  if (collection === 'favorites') return row.userId;
  if (collection === 'settings') return row.name;
  if (collection === 'revoked') return row.jti;
  return row.id;
}

/** 每次 explore 都独占一个新库；不能用只改内存的 restore 留下上条边的 dirty Map。 */
async function workspace(t) {
  const database = await databases.createDatabase();
  const previous = { url: process.env.DATABASE_URL, verify: process.env.TRIPWISE_STORE_VERIFY };
  let fixture;
  t.after(async () => {
    const errors = [];
    // 一个资源释放失败不能跳过其它清理；环境还原也不能依赖 drop 成功。
    try {
      try { await db.close(); } catch (error) { errors.push(error); }
      try { if (fixture) await fixture.close(); } catch (error) { errors.push(error); }
      try { await database.drop(); } catch (error) { errors.push(error); }
    } finally {
      for (const [key, value] of [['DATABASE_URL', previous.url], ['TRIPWISE_STORE_VERIFY', previous.verify]]) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
    }
    if (errors.length === 1) throw errors[0];
    if (errors.length > 1) throw new AggregateError(errors, 'Invariant workspace cleanup failed', { cause: errors[0] });
  });
  process.env.DATABASE_URL = database.url;
  process.env.TRIPWISE_STORE_VERIFY = '1';
  await db.init();
  fixture = openStore(database.url);
  await fixture.connect({ timeoutMs: 10000, retryMs: 200 });

  const snapshot = () => structuredClone(db.load());
  async function restore(saved) {
    const before = records(await fixture.readAll());
    const after = records(saved);
    const changes = {};
    for (const collection of Object.keys(after)) {
      const old = new Map(before[collection].map((row) => [recordKey(collection, row), row]));
      const next = new Map(after[collection].map((row) => [recordKey(collection, row), row]));
      const set = after[collection].filter((row) => JSON.stringify(row) !== JSON.stringify(old.get(recordKey(collection, row))));
      const del = [...old.keys()].filter((key) => !next.has(key));
      if (set.length || del.length) changes[collection] = { set, del };
    }
    // 仅用于分支间夹具恢复，真实操作仍通过 db / 路由，再用 verify 检查 SQL。
    if (Object.keys(changes).length) await fixture.write(changes);
    await db.reload();
    await db.flush();
  }
  return { database, snapshot, restore, readAll: () => fixture.readAll() };
}

/** 在 CI 日志和 job summary 中输出可复核的状态数与反例结果。 */
function evidence(t, name, result) {
  const output = JSON.stringify({ name, ...result });
  t.diagnostic(output);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n\`invariants\` ${output}\n`);
}

/** TODO 的真实断言结果也进入 CI 日志；失败仍交给 node:test，不吞掉或替换原错误。 */
async function counterexample(t, id, check) {
  try { await check(); }
  catch (error) {
    evidence(t, 'TODO outcome', { id, passed: false, errorCode: error.code || error.name });
    throw error;
  }
  evidence(t, 'TODO outcome', { id, passed: true });
}

async function search(t, world, { key, ops, invariants, maxDepth = 3, maxStates = 1000 }) {
  const result = await explore({ snapshot: world.snapshot, restore: world.restore, key, ops, invariants, maxDepth, maxStates });
  evidence(t, t.name, result);
  assert.equal(result.truncated, false, 'state budget cannot silently turn an incomplete search into a proof');
  return result;
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

/** 挂起已完成的真实异步依赖，恰好停在路由 await 恢复之前；不依靠定时 sleep。 */
function gate(t, object, name) {
  const original = object[name];
  const entered = deferred();
  const release = deferred();
  let used = false;
  object[name] = async function (...args) {
    const value = await original.apply(this, args);
    if (!used) {
      used = true;
      entered.resolve();
      await release.promise;
    }
    return value;
  };
  const restore = () => { object[name] = original; release.resolve(); };
  t.after(restore);
  return { entered: entered.promise, release: release.resolve, restore };
}

async function reached(pause, pending) {
  let timer;
  try {
    await Promise.race([
      pause.entered,
      pending.then(() => { throw new Error('request completed without reaching its awaited gate'); }),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('await gate not reached')), 10000); }),
    ]);
  } finally { clearTimeout(timer); }
}

module.exports = {
  db, auth, call, workspace, search, evidence, counterexample, records, recordKey, deferred, gate, reached,
  adapter: () => activeAdapter,
};
