'use strict';

const fs = require('fs');
const path = require('path');
const config = require('./config');
const crypto = require('crypto');

/**
 * JSON 文件数据库(单文件,原子写)。
 * 生产可替换为真正的数据库:本模块对外只暴露集合级方法,业务层不感知存储细节。
 */

const EMPTY = { users: [], trips: [], favorites: {}, revokedJti: [] };

let state = null;
let saveTimer = null;

function load() {
  if (state) return state;
  try {
    state = JSON.parse(fs.readFileSync(config.dbFile, 'utf8'));
  } catch (_) {
    state = JSON.parse(JSON.stringify(EMPTY));
  }
  for (const key of Object.keys(EMPTY)) {
    if (!Array.isArray(state[key]) && typeof state[key] !== 'object') {
      state[key] = JSON.parse(JSON.stringify(EMPTY[key]));
    }
  }
  return state;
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

function createUser({ account, nickname, passwordHash, source, huaweiUnionId, huaweiOpenId }) {
  const user = {
    id: crypto.randomUUID(),
    account: String(account).trim().toLowerCase(),
    nickname,
    passwordHash: passwordHash || null,
    source: source || 'local', // local | gateway
    huaweiUnionId: huaweiUnionId || null,
    huaweiOpenId: huaweiOpenId || null,
    createdAt: new Date().toISOString(),
  };
  load().users.push(user);
  scheduleSave();
  return user;
}

function updateNickname(userId, nickname) {
  const user = findUserById(userId);
  if (user && nickname) user.nickname = nickname;
  scheduleSave();
  return user;
}

// ---------- trips ----------

function listTrips(userId) {
  return load().trips.filter((t) => t.userId === userId);
}

function getTrip(userId, tripId) {
  return load().trips.find((t) => t.userId === userId && t.id === tripId) || null;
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
  db.trips = db.trips.filter((t) => !(t.userId === userId && t.id === tripId));
  scheduleSave();
  return db.trips.length < before;
}

// ---------- favorites ----------

function listFavorites(userId) {
  return load().favorites[userId] || [];
}

function setFavorites(userId, ids) {
  load().favorites[userId] = [...new Set(ids)];
  scheduleSave();
  return load().favorites[userId];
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
  findUserByHuaweiId,
  findUserByAccount,
  findUserById,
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
