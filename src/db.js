'use strict';

const config = require('./config');
const crypto = require('crypto');
const { kDestinations } = require('./catalog');
const { DEFAULTS: APP_SETTINGS_DEFAULTS } = require('./app-settings');
const { openStore } = require('./store');
const { StoreVerifyError } = require('./store/errors');

/**
 * 业务数据仓库。
 *
 * 工作集（working set）常驻内存，数据库是持久层：
 * - 读取全部同步，来自内存；导出函数名与签名保持不变。
 * - 写入通过 record 级 helper（saveUser / insertTrip / …）标记脏记录，
 *   `await db.flush()` 在一个事务里提交所有脏行。
 * - `await db.init()` 连接、取实例锁、跑迁移、全量载入、清理过期吊销记录。
 * - 进程内不再有任何 db.json 读写。
 */

const MAX_EVENTS = 1000;
const COLLECTIONS = ['users', 'trips', 'favorites', 'destinations', 'settings', 'events', 'revoked'];

const SSO_DEFAULTS = {
  enabled: false, providerName: '统一身份认证', issuer: '', clientId: '',
  clientSecretEnc: null, scope: 'openid profile email', callbackUrl: '',
  autoCreateUsers: true, allowedEmailDomains: [], adminSubjects: [], adminEmails: [],
  updatedAt: null,
};

function emptyState() {
  return {
    users: [], trips: [], favorites: {}, revoked: new Map(),
    destinations: [], settings: {}, events: [],
  };
}

let state = null;
let adapter = null;
let verify = false;
let dirty = new Map();
let markCount = 0;
let failed = null;
let queue = Promise.resolve();

// 提交失败重试：写事务幂等（整文档 upsert + delete），可以安全重放。
const RETRY_DELAYS_MS = [200, 500, 1000];

// ---------- 脏记录跟踪 ----------

function recordKey(collection, record) {
  if (collection === 'favorites') return record.userId;
  if (collection === 'settings') return record.name;
  if (collection === 'revoked') return record.jti;
  return record.id;
}

function bucket(collection) {
  let current = dirty.get(collection);
  if (!current) {
    current = { set: new Map(), del: new Set() };
    dirty.set(collection, current);
  }
  return current;
}

function mark(collection, record) {
  const current = bucket(collection);
  const key = String(recordKey(collection, record));
  current.del.delete(key);
  current.set.set(key, record);
  markCount += 1;
}

function markDelete(collection, key) {
  const current = bucket(collection);
  current.set.delete(String(key));
  current.del.add(String(key));
  markCount += 1;
}

function markSettings(data) {
  for (const name of Object.keys(data.settings)) mark('settings', { name, value: data.settings[name] });
}

function isDirty() {
  for (const current of dirty.values()) if (current.set.size || current.del.size) return true;
  return false;
}

function changeSetOf(entries) {
  const out = {};
  for (const collection of COLLECTIONS) {
    const current = entries.get(collection);
    if (!current || (!current.set.size && !current.del.size)) continue;
    out[collection] = { set: [...current.set.values()], del: [...current.del] };
  }
  return out;
}

// ---------- 载入 / 迁移 ----------

function normalize(raw) {
  const next = emptyState();
  const source = raw && typeof raw === 'object' ? raw : {};
  next.users = Array.isArray(source.users) ? source.users : [];
  next.trips = Array.isArray(source.trips) ? source.trips : [];
  next.favorites = source.favorites && typeof source.favorites === 'object' && !Array.isArray(source.favorites)
    ? source.favorites : {};
  next.destinations = Array.isArray(source.destinations) ? source.destinations : [];
  next.settings = source.settings && typeof source.settings === 'object' && !Array.isArray(source.settings)
    ? source.settings : {};
  next.events = Array.isArray(source.events) ? source.events : [];
  next.revoked = new Map();
  for (const entry of Array.isArray(source.revoked) ? source.revoked : []) {
    const normalized = typeof entry === 'string' ? { jti: entry, exp: 0 }
      : { jti: entry && entry.jti, exp: Math.floor(Number(entry && entry.exp) || 0) };
    if (normalized.jti) next.revoked.set(String(normalized.jti), normalized.exp);
  }
  if (next.events.length > MAX_EVENTS) {
    for (const dropped of next.events.slice(MAX_EVENTS)) markDelete('events', dropped.id);
    next.events = next.events.slice(0, MAX_EVENTS);
  }
  return next;
}

function migrate(data) {
  const now = new Date().toISOString();
  function fill(target, defaults) {
    for (const [key, value] of Object.entries(defaults)) {
      if (target[key] === undefined || (target[key] === null && value !== null)) {
        target[key] = structuredClone(value);
      }
    }
  }
  for (const key of ['loginMethods', 'sso', ...Object.keys(APP_SETTINGS_DEFAULTS)]) {
    if (!data.settings[key] || typeof data.settings[key] !== 'object' || Array.isArray(data.settings[key])) {
      data.settings[key] = {};
    }
  }
  fill(data.settings.loginMethods, { password: true, register: true, huawei: true });
  fill(data.settings.sso, SSO_DEFAULTS);
  for (const [group, defaults] of Object.entries(APP_SETTINGS_DEFAULTS)) fill(data.settings[group], defaults);
  if (data.settings.destinationsSeeded !== true) {
    if (!data.destinations.length) {
      data.destinations = kDestinations.map((destination) => ({
        ...structuredClone(destination), published: true, image: null, createdAt: now, updatedAt: now,
      }));
      for (const destination of data.destinations) mark('destinations', destination);
    }
    data.settings.destinationsSeeded = true;
  }
  // 首次启动的默认设置与目的地播种标记都需落库。
  markSettings(data);
}

function load() {
  if (!state) {
    state = emptyState();
    migrate(state);
  }
  return state;
}

// ---------- 提交 / 载入 ----------

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 把当前脏记录取出提交。
 *
 * 先**整体替换** dirty（swap），只写换出来的那份：write 等待期间其他请求标记的记录
 * 会落在新 Map 里，留给下一次 flush，不会因为“成功后就清空”而被丢掉。
 */
async function doFlush() {
  if (failed) throw failed;
  if (!adapter) return;
  const pending = dirty;
  dirty = new Map();
  const changes = changeSetOf(pending);
  const hasChanges = Object.keys(changes).length > 0;
  if (hasChanges) {
    let last;
    let written = false;
    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
      try {
        await adapter.write(changes);
        written = true;
        break;
      } catch (err) {
        last = err;
        if (attempt < RETRY_DELAYS_MS.length) await sleep(RETRY_DELAYS_MS[attempt]);
      }
    }
    if (!written) {
      // 失败即停机：内存已被并发请求共享，重载会丢掉别人尚未提交的修改。
      failed = last instanceof Error ? last : new Error('数据库提交失败');
      failed.code = failed.code || 'storage_unavailable';
      throw failed;
    }
  }
  if (verify) await verifyState();
}

function flush() {
  const next = queue.then(() => doFlush());
  queue = next.catch(() => {});
  return next;
}

/** 测试/运维用：从数据库重新载入（不在请求路径上使用）。 */
async function reload() {
  if (!adapter) throw new Error('db.reload() 在 db.init() 之前被调用');
  dirty = new Map();
  state = normalize(await adapter.readAll());
  migrate(state);
  failed = null;
}

function isFailed() { return Boolean(failed); }
function failure() { return failed; }

/**
 * 测试专用：包装**已在用**的适配器（不重新连接、不重复取实例锁）。
 * 传入的 wrap(realWrite) 返回新的 write 实现；返回恢复函数。
 */
function __wrapAdapterForTests(wrap) {
  if (!adapter) throw new Error('__wrapAdapterForTests 需要在 db.init() 之后调用');
  // 恢复函数绑定这一个适配器对象：db.close() 之后再恢复也不会碰到 null。
  const target = adapter;
  const realWrite = target.write.bind(target);
  target.write = wrap(realWrite);
  return () => { target.write = realWrite; };
}

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = stable(value[key]);
    return out;
  }
  return value;
}

function canonical(data) {
  const byId = (list) => [...(list || [])].sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const byKey = (obj) => {
    const out = {};
    for (const key of Object.keys(obj || {}).sort()) out[key] = obj[key];
    return out;
  };
  return {
    users: byId(data.users),
    trips: byId(data.trips),
    favorites: byKey(data.favorites),
    destinations: byId(data.destinations),
    settings: byKey(data.settings),
    events: byId(data.events),
    revoked: [...(data.revoked instanceof Map ? data.revoked.entries() : (data.revoked || []).map((entry) => [entry.jti, entry.exp]))]
      .map(([jti, exp]) => ({ jti, exp: Math.floor(Number(exp) || 0) }))
      .sort((a, b) => String(a.jti).localeCompare(String(b.jti))),
  };
}

async function verifyState() {
  // 全量对比只在“这一刻没有任何未提交改动”时才有意义：
  // 否则别的请求合法地改了内存但还没 flush，必然不一致。
  if (isDirty()) return;
  const before = markCount;
  const remote = canonical(await adapter.readAll());
  // 读库期间若有新改动，这次结论不可靠，跳过而不是误报。
  if (markCount !== before || isDirty()) return;
  const local = canonical(load());
  if (JSON.stringify(stable(local)) !== JSON.stringify(stable(remote))) {
    throw new StoreVerifyError('内存与数据库不一致：存在未标记为脏或未提交的记录');
  }
}

async function init({ onFatal } = {}) {
  if (adapter) return;
  verify = config.storeVerify;
  const created = openStore(config.databaseUrl, { logger: console, onFatal });
  await created.connect({ timeoutMs: config.databaseConnectTimeoutMs, retryMs: 2000 });
  await created.lock();
  adapter = created;
  try {
    await created.migrate();
    // 先清空脏记录，再 normalize：normalize 里对超出上限的事件的 markDelete 必须留下。
    dirty = new Map();
    state = normalize(await created.readAll());
    migrate(state);
    pruneRevoked();
    failed = null;
    await doFlush();
  } catch (err) {
    adapter = null;
    await created.close().catch(() => {});
    throw err;
  }
}

async function close() {
  if (!adapter) return;
  const current = adapter;
  adapter = null;
  stopPruneTimer();
  await current.close();
}

// ---------- 旧同步 API 兼容 ----------

/** scheduleSave 语义：把所有设置行标记为脏（设置总是少量）。 */
function scheduleSave() {
  markSettings(load());
}

// ---------- users ----------

function findUserByHuaweiId(unionId, openId) {
  return load().users.find((user) =>
    (unionId && user.huaweiUnionId === unionId) ||
    (openId && user.huaweiOpenId === openId)) || null;
}

function findUserByAccount(account) {
  const key = String(account || '').trim().toLowerCase();
  return load().users.find((u) => u.account === key) || null;
}

function findUserById(id) {
  return load().users.find((u) => u.id === id) || null;
}

function createUser({ account, nickname, passwordHash, source, huaweiUnionId, huaweiOpenId,
  role = 'user', email = null, ssoIssuer = null, ssoSubject = null }) {
  const user = {
    id: crypto.randomUUID(),
    account: String(account).trim().toLowerCase(),
    nickname,
    passwordHash: passwordHash || null,
    source: source || 'local',
    huaweiUnionId: huaweiUnionId || null,
    huaweiOpenId: huaweiOpenId || null,
    role,
    disabled: false, email, ssoIssuer, ssoSubject,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(), lastLoginAt: null, tokensValidAfter: null,
  };
  load().users.push(user);
  mark('users', user);
  return user;
}

function updateNickname(userId, nickname) {
  const user = findUserById(userId);
  if (user && nickname) {
    user.nickname = nickname;
    saveUser(user);
  }
  return user;
}

function listUsers() { return load().users; }

function saveUser(user) {
  user.updatedAt = new Date().toISOString();
  mark('users', user);
  return user;
}

function deleteUser(id) {
  const data = load();
  const before = data.users.length;
  data.users = data.users.filter((user) => user.id !== id);
  markDelete('users', id);
  const removedTrips = data.trips.filter((trip) => trip.userId === id);
  data.trips = data.trips.filter((trip) => trip.userId !== id);
  for (const trip of removedTrips) markDelete('trips', trip.id);
  if (data.favorites[id] !== undefined) {
    delete data.favorites[id];
    markDelete('favorites', id);
  }
  return data.users.length < before;
}

// ---------- trips ----------

function listAllTrips() { return load().trips; }

function findTrip(id) { return load().trips.find((trip) => trip.id === id) || null; }

function listTrips(userId) {
  return load().trips.filter((t) => t.userId === userId);
}

function getTrip(userId, tripId) {
  return load().trips.find((t) => t.userId === userId && t.id === tripId) || null;
}

function insertTrip(trip) {
  load().trips.push(trip);
  mark('trips', trip);
  return trip;
}

function saveTrip(trip) {
  mark('trips', trip);
  return trip;
}

/** 把行程转给另一个用户并标记为待写（管理端复用）。 */
function setTripOwner(trip, userId) {
  trip.userId = userId;
  trip.updatedAt = new Date().toISOString();
  mark('trips', trip);
  return trip;
}

function deleteTrip(userId, tripId) {
  const data = load();
  const before = data.trips.length;
  data.trips = data.trips.filter((t) => !(t.userId === userId && t.id === tripId));
  if (data.trips.length === before) return false;
  markDelete('trips', tripId);
  return true;
}

// ---------- favorites ----------

function listFavorites(userId) {
  return [...new Set(load().favorites[userId] || [])];
}

function setFavorites(userId, ids) {
  const unique = [...new Set(ids)];
  load().favorites[userId] = unique;
  mark('favorites', { userId, ids: unique });
  return unique;
}

// ---------- destinations / settings / audit ----------

function listDestinations({ includeDrafts = false } = {}) {
  return load().destinations.filter((destination) => includeDrafts || destination.published !== false);
}

function findDestination(id) {
  return load().destinations.find((destination) => destination.id === id) || null;
}

function saveDestination(destination) {
  const data = load();
  const index = data.destinations.findIndex((item) => item.id === destination.id);
  if (index < 0) data.destinations.push(destination);
  else data.destinations[index] = destination;
  mark('destinations', destination);
  return destination;
}

function deleteDestination(id) {
  const data = load();
  const before = data.destinations.length;
  data.destinations = data.destinations.filter((destination) => destination.id !== id);
  markDelete('destinations', id);
  for (const userId of Object.keys(data.favorites)) {
    if (!data.favorites[userId].includes(id)) continue;
    const next = data.favorites[userId].filter((item) => item !== id);
    data.favorites[userId] = next;
    mark('favorites', { userId, ids: next });
  }
  return data.destinations.length < before;
}

function addEvent({ actor, action, target, detail = '' }) {
  const event = {
    id: crypto.randomUUID(), at: new Date().toISOString(),
    actor: { id: actor.id, account: actor.account }, action,
    target: { type: target.type, id: target.id, label: target.label }, detail,
  };
  const data = load();
  data.events.unshift(event);
  if (data.events.length > MAX_EVENTS) {
    for (const dropped of data.events.splice(MAX_EVENTS)) markDelete('events', dropped.id);
  }
  mark('events', event);
  return event;
}

function listEvents({ limit = 50, before } = {}) {
  return load().events.filter((event) => !before || event.at < before).slice(0, limit);
}

// ---------- outbound clicks (append-only, NOT in memory working set) ----------

const memoryOutboundClicks = [];

async function recordOutboundClick(record) {
  const entry = {
    clickId: record.clickId || crypto.randomUUID(),
    channel: String(record.channel),
    hotelId: String(record.hotelId || ''),
    referencePrice: record.referencePrice == null ? null : Number(record.referencePrice),
    currency: String(record.currency || 'CNY'),
    clientType: String(record.clientType || 'web'),
    userId: record.userId ? String(record.userId) : null,
    sessionId: record.sessionId ? String(record.sessionId) : null,
    disclaimerVersion: String(record.disclaimerVersion || 'v1'),
    targetUrl: String(record.targetUrl),
    meta: record.meta || null,
    createdAt: record.createdAt || new Date().toISOString(),
  };
  if (adapter && typeof adapter.insertOutboundClick === 'function') {
    await adapter.insertOutboundClick(entry);
  } else {
    memoryOutboundClicks.unshift(entry);
    if (memoryOutboundClicks.length > 500) memoryOutboundClicks.length = 500;
  }
  return entry;
}

async function listOutboundClicks({ limit = 50, channel } = {}) {
  if (adapter && typeof adapter.listOutboundClicks === 'function') {
    return adapter.listOutboundClicks({ limit, channel });
  }
  const safeLimit = Math.max(1, Math.min(500, Math.floor(Number(limit) || 50)));
  return memoryOutboundClicks
    .filter((item) => !channel || item.channel === channel)
    .slice(0, safeLimit);
}

// ---------- sessions ----------

function revokeToken(jti, exp) {
  if (!jti) return;
  const entry = { jti, exp: Math.floor(Number(exp) || 0) };
  load().revoked.set(jti, entry.exp);
  mark('revoked', entry);
}

function isRevoked(jti) {
  if (!jti) return false;
  return load().revoked.has(String(jti));
}

function pruneRevoked() {
  const data = load();
  if (!(data.revoked instanceof Map)) return;
  const now = Math.floor(Date.now() / 1000);
  for (const [jti, exp] of data.revoked) {
    if (Number(exp) > 0 && Number(exp) <= now) {
      data.revoked.delete(jti);
      markDelete('revoked', jti);
    }
  }
}

let pruneTimer = null;

/** 每小时清理已过期吊销记录（定时器 unref，不阻塞退出；失败走 fail-stop 规则）。 */
function startPruneTimer(intervalMs = 60 * 60 * 1000) {
  if (pruneTimer) return;
  pruneTimer = setInterval(() => {
    if (failed || !adapter) return;
    pruneRevoked();
    flush().catch((err) => console.error('[db] revoked-token prune failed:', err.message));
  }, intervalMs);
  pruneTimer.unref();
}

function stopPruneTimer() {
  if (pruneTimer) clearInterval(pruneTimer);
  pruneTimer = null;
}

module.exports = {
  init,
  reload,
  flush,
  close,
  isDirty,
  isFailed,
  failure,
  __wrapAdapterForTests,
  startPruneTimer,
  stopPruneTimer,
  load,
  scheduleSave,
  listUsers,
  saveUser,
  deleteUser,
  listAllTrips,
  findTrip,
  listDestinations,
  findDestination,
  saveDestination,
  deleteDestination,
  addEvent,
  listEvents,
  recordOutboundClick,
  listOutboundClicks,
  findUserByHuaweiId,
  findUserByAccount,
  findUserById,
  createUser,
  updateNickname,
  listTrips,
  getTrip,
  insertTrip,
  saveTrip,
  setTripOwner,
  deleteTrip,
  listFavorites,
  setFavorites,
  revokeToken,
  isRevoked,
  pruneRevoked,
};
