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
  // 旧网关模式遗留字段:只保留、只读取,不再写入,不删除(加性迁移规则)。
  gatewaySessions: [],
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
    source: source || 'local', // local | huawei | sso（旧数据可能为 gateway）
    huaweiUnionId: huaweiUnionId || null,
    huaweiOpenId: huaweiOpenId || null,
    role,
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
  data.users = data.users.filter((user) => user.id !== id);
  data.trips = data.trips.filter((trip) => !ids.includes(trip.userId));
  for (const key of ids) delete data.favorites[key];
  scheduleSave();
  return data.users.length < before;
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
};
