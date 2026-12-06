'use strict';

const fs = require('fs');
const config = require('./config');
const crypto = require('crypto');
const { kDestinations } = require('./catalog');
const { DEFAULTS: APP_SETTINGS_DEFAULTS } = require('./app-settings');

/**
 * JSON 文件数据库(单文件,原子写)。
 * 生产可替换为真正的数据库:本模块对外只暴露集合级方法,业务层不感知存储细节。
 */

const EMPTY = {
  users: [], trips: [], favorites: {}, revokedJti: [],
  destinations: [], settings: {}, events: [],
  gatewaySessions: [],
  // 已删除网关身份的墓碑（只存账号/sub 与时间）：用于拒绝上游仍认可的孤儿令牌。
  gatewayTombstones: [],
};

const SSO_DEFAULTS = {
  enabled: false, providerName: '统一身份认证', issuer: '', clientId: '',
  clientSecretEnc: null, scope: 'openid profile email', callbackUrl: '',
  autoCreateUsers: true, allowedEmailDomains: [], adminSubjects: [], adminEmails: [],
  updatedAt: null,
};

let state = null;
let saveTimer = null;

function load() {
  if (state) return state;
  try {
    state = JSON.parse(fs.readFileSync(config.dbFile, 'utf8'));
  } catch (_) {
    state = JSON.parse(JSON.stringify(EMPTY));
  }
  let changed = false;
  if (!state || typeof state !== 'object' || Array.isArray(state)) state = {};
  for (const [key, fallback] of Object.entries(EMPTY)) {
    const valid = Array.isArray(fallback) ? Array.isArray(state[key])
      : state[key] && typeof state[key] === 'object' && !Array.isArray(state[key]);
    if (!valid) {
      state[key] = structuredClone(fallback);
      changed = true;
    }
  }
  if (migrate(state) || changed) scheduleSave();
  return state;
}

function migrate(data) {
  let changed = false;
  const now = new Date().toISOString();
  function fill(target, defaults) {
    for (const [key, value] of Object.entries(defaults)) {
      if (target[key] === undefined || (target[key] === null && value !== null)) {
        target[key] = structuredClone(value);
        changed = true;
      }
    }
  }
  for (const user of data.users) {
    fill(user, {
      role: 'user', disabled: false, email: null, ssoIssuer: null, ssoSubject: null,
      updatedAt: user.createdAt || now, lastLoginAt: null, tokensValidAfter: null,
    });
    if (config.adminAccounts.includes(user.account) && user.role !== 'admin') {
      user.role = 'admin';
      changed = true;
    }
  }
  for (const key of ['loginMethods', 'sso', ...Object.keys(APP_SETTINGS_DEFAULTS)]) {
    if (!data.settings[key] || typeof data.settings[key] !== 'object' || Array.isArray(data.settings[key])) {
      data.settings[key] = {};
      changed = true;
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
    }
    data.settings.destinationsSeeded = true;
    changed = true;
  }
  return changed;
}

function flush() {
  const tmp = `${config.dbFile}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 1));
  fs.renameSync(tmp, config.dbFile);
}

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try { flush(); } catch (err) { console.error('[db] save failed:', err.message); }
  }, 50);
}

function saveNow() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  flush();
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
    source: source || 'local', // local | gateway
    huaweiUnionId: huaweiUnionId || null,
    huaweiOpenId: huaweiOpenId || null,
    role: config.adminAccounts.includes(String(account).trim().toLowerCase()) ? 'admin' : role,
    disabled: false, email, ssoIssuer, ssoSubject,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(), lastLoginAt: null, tokensValidAfter: null,
  };
  load().users.push(user);
  scheduleSave();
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

function findUserByOwnerId(id) {
  return findUserById(id) || load().users.find((user) => user.gatewaySub === id) || null;
}

function ownerIds(id) {
  const user = findUserByOwnerId(id);
  return user ? [...new Set([user.id, user.gatewaySub].filter(Boolean))] : [id];
}

function saveUser(user) {
  user.updatedAt = new Date().toISOString();
  scheduleSave();
  return user;
}

function deleteUser(id) {
  const data = load();
  const before = data.users.length;
  const ids = ownerIds(id);
  const removed = data.users.filter((user) => user.id === id);
  data.users = data.users.filter((user) => user.id !== id);
  data.trips = data.trips.filter((trip) => !ids.includes(trip.userId));
  for (const key of ids) delete data.favorites[key];
  // 删除用户的网关会话一律作废；保留登记行（只存哈希）作为审计痕迹。
  for (const entry of data.gatewaySessions) {
    if (ids.includes(entry.userId)) entry.status = 'revoked';
  }
  // 记录墓碑：上游仍可能认可该账号/sub 的旧令牌，必须能识别为「曾映射、已删除」。
  // 墓碑带 userId 与删除时间：同一账号被重建后，删除前签发的未登记旧令牌仍须被识别并拒绝。
  const at = new Date().toISOString();
  for (const user of removed) {
    const keys = [String(user.account || '').toLowerCase(), user.gatewaySub].filter(Boolean);
    for (const key of keys) {
      if (!data.gatewayTombstones.some((item) => item.key === key)) {
        data.gatewayTombstones.push({ key, at, userId: user.id });
      }
    }
  }
  scheduleSave();
  return data.users.length < before;
}

/** 该账号/sub 是否属于已删除的网关身份（墓碑命中）。 */
function isGatewayTombstoned(...keys) {
  if (!findGatewayTombstone(...keys)) return false;
  return true;
}

/**
 * 命中账号/sub 的最早墓碑（没有则 null）。返回值含删除时间 at 与当时的 userId，
 * 供鉴权判断「当前用户在墓碑之后才创建」：重建账号不得复活删除前的旧令牌。
 */
function findGatewayTombstone(...keys) {
  const normalized = keys.filter(Boolean).map((key) => String(key).trim().toLowerCase());
  if (!normalized.length) return null;
  let found = null;
  for (const item of load().gatewayTombstones) {
    if (!normalized.includes(String(item.key).toLowerCase())) continue;
    if (!found || Date.parse(item.at) < Date.parse(found.at)) found = item;
  }
  return found;
}

// ---------- trips ----------

function listAllTrips() { return load().trips; }

function findTrip(id) { return load().trips.find((trip) => trip.id === id) || null; }

function listTrips(userId) {
  const ids = ownerIds(userId);
  return load().trips.filter((t) => ids.includes(t.userId));
}

function getTrip(userId, tripId) {
  const ids = ownerIds(userId);
  return load().trips.find((t) => ids.includes(t.userId) && t.id === tripId) || null;
}

function insertTrip(trip) {
  load().trips.push(trip);
  scheduleSave();
  return trip;
}

function saveTrip(trip) {
  scheduleSave();
  return trip;
}

function deleteTrip(userId, tripId) {
  const db = load();
  const before = db.trips.length;
  const ids = ownerIds(userId);
  db.trips = db.trips.filter((t) => !(ids.includes(t.userId) && t.id === tripId));
  scheduleSave();
  return db.trips.length < before;
}

// ---------- favorites ----------

function listFavorites(userId) {
  return [...new Set(ownerIds(userId).flatMap((id) => load().favorites[id] || []))];
}

function setFavorites(userId, ids) {
  for (const id of ownerIds(userId)) delete load().favorites[id];
  load().favorites[userId] = [...new Set(ids)];
  scheduleSave();
  return load().favorites[userId];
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
  scheduleSave();
  return destination;
}

function deleteDestination(id) {
  const data = load();
  const before = data.destinations.length;
  data.destinations = data.destinations.filter((destination) => destination.id !== id);
  for (const userId of Object.keys(data.favorites)) {
    data.favorites[userId] = data.favorites[userId].filter((item) => item !== id);
  }
  scheduleSave();
  return data.destinations.length < before;
}

function addEvent({ actor, action, target, detail = '' }) {
  const event = {
    id: crypto.randomUUID(), at: new Date().toISOString(),
    actor: { id: actor.id, account: actor.account }, action,
    target: { type: target.type, id: target.id, label: target.label }, detail,
  };
  load().events.unshift(event);
  load().events.length = Math.min(load().events.length, 1000);
  scheduleSave();
  return event;
}

function listEvents({ limit = 50, before } = {}) {
  return load().events.filter((event) => !before || event.at < before).slice(0, limit);
}

// ---------- sessions ----------

function revokeToken(jti) {
  if (!jti) return;
  const db = load();
  if (!db.revokedJti.includes(jti)) db.revokedJti.push(jti);
  scheduleSave();
}

function isRevoked(jti) {
  return load().revokedJti.includes(jti);
}

function pruneRevoked() {
  const db = load();
  // 已过期的吊销记录无需保留;jwt.verify 会拒绝过期令牌。
  if (db.revokedJti.length > 5000) {
    db.revokedJti = db.revokedJti.slice(-2500);
    scheduleSave();
  }
}

// ---------- gateway sessions ----------

/** 仅保存网关令牌的 SHA-256 哈希，绝不落明文令牌。 */
function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

/** 记录一次网关会话（access/refresh）。version 为用户当时的 tokensValidAfter；gatewaySub 为上游 sub（用于用户删除后识别孤儿令牌）。 */
function recordGatewaySession({ token, tokenType, userId, version, expiresAt = null, gatewaySub = null }) {
  if (!token || !userId) return null;
  const db = load();
  const digest = hashToken(token);
  const existing = db.gatewaySessions.find((item) => item.digest === digest);
  const entry = {
    digest, tokenType, userId, version: version || null, expiresAt, gatewaySub: gatewaySub || null,
    status: 'active', createdAt: new Date().toISOString(),
  };
  if (existing) {
    Object.assign(existing, entry, { createdAt: existing.createdAt });
  } else {
    db.gatewaySessions.push(entry);
  }
  scheduleSave();
  return entry;
}

/** 让某个用户的所有登记会话失效（重置密码、停用、删除）。 */
function revokeGatewaySessionsForUser(userId) {
  if (!userId) return 0;
  const db = load();
  let count = 0;
  for (const entry of db.gatewaySessions) {
    if (entry.userId === userId && entry.status === 'active') {
      entry.status = 'revoked';
      count += 1;
    }
  }
  if (count) scheduleSave();
  return count;
}

function findGatewaySession(token) {
  if (!token) return null;
  const digest = hashToken(token);
  return load().gatewaySessions.find((item) => item.digest === digest) || null;
}

/** 是否有该上游 sub 的登记痕迹（含已吊销/已删除用户的孤儿行）。 */
function hasGatewaySessionsForSub(sub) {
  if (!sub) return false;
  return load().gatewaySessions.some((item) => item.gatewaySub === sub);
}

function revokeGatewaySession(token) {
  const entry = findGatewaySession(token);
  if (!entry) return false;
  entry.status = 'revoked';
  scheduleSave();
  return true;
}

module.exports = {
  load,
  saveNow,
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
  findUserByHuaweiId,
  findUserByAccount,
  findUserById,
  findUserByOwnerId,
  ownerIds,
  createUser,
  updateNickname,
  listTrips,
  getTrip,
  insertTrip,
  saveTrip,
  deleteTrip,
  listFavorites,
  setFavorites,
  revokeToken,
  isRevoked,
  pruneRevoked,
  hashToken,
  recordGatewaySession,
  findGatewaySession,
  hasGatewaySessionsForSub,
  isGatewayTombstoned,
  findGatewayTombstone,
  revokeGatewaySession,
  revokeGatewaySessionsForUser,
};
