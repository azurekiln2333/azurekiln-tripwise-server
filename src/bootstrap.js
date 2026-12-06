'use strict';

const crypto = require('crypto');
const db = require('./db');

/**
 * 首个管理员初始化码（替代 ADMIN_ACCOUNTS 环境变量）。
 *
 * 没有可用管理员时，每次启动生成一个新的一次性码并只打印到启动日志；
 * db.json 只存 SHA-256 摘要，明文从不落盘。已登录用户提交正确的码即成为管理员，
 * 码随即作废。重启会换新码，所以日志里最新的一条总是有效的那条。
 */

const MAX_ATTEMPTS = 10;

class BootstrapError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function digest(code) {
  return crypto.createHash('sha256').update(String(code), 'utf8').digest();
}

function hasActiveAdmin() {
  return db.listUsers().some((user) => user.role === 'admin' && !user.disabled);
}

function state() {
  const data = db.load();
  const current = data.settings.bootstrap;
  return current && typeof current === 'object' && !Array.isArray(current) ? current : null;
}

function clear() {
  const data = db.load();
  if (data.settings.bootstrap === undefined || data.settings.bootstrap === null) return;
  data.settings.bootstrap = null;
  db.scheduleSave();
}

/** 启动时调用：有管理员就清掉旧码并返回 null；否则生成新码、存摘要并返回明文供打印。 */
function prepareOnStartup() {
  if (hasActiveAdmin()) {
    clear();
    return null;
  }
  const code = crypto.randomBytes(16).toString('base64url');
  db.load().settings.bootstrap = {
    codeHash: digest(code).toString('hex'),
    createdAt: new Date().toISOString(),
    attempts: 0,
  };
  db.saveNow();
  return code;
}

function isOpen() {
  const current = state();
  return Boolean(current && current.codeHash) && !hasActiveAdmin();
}

/** 用初始化码把当前登录用户提升为管理员。成功后作废码并让旧会话失效（新令牌才带上管理员身份）。 */
function redeem(user, code, invalidateSessions) {
  const current = state();
  if (!current || !current.codeHash || hasActiveAdmin()) {
    throw new BootstrapError(409, 'bootstrap_closed', '已存在管理员，初始化码不可用');
  }
  if ((current.attempts || 0) >= MAX_ATTEMPTS) {
    throw new BootstrapError(429, 'too_many_attempts', '尝试次数过多，请重启服务获取新的初始化码');
  }
  const expected = Buffer.from(current.codeHash, 'hex');
  const actual = digest(typeof code === 'string' ? code.trim() : '');
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    current.attempts = (current.attempts || 0) + 1;
    db.scheduleSave();
    throw new BootstrapError(403, 'invalid_code', '初始化码不正确');
  }
  user.role = 'admin';
  user.disabled = false;
  invalidateSessions(user);
  clear();
  db.addEvent({
    actor: { id: user.id, account: user.account },
    action: 'user.bootstrap_admin',
    target: { type: 'user', id: user.id, label: user.account },
    detail: '使用初始化码成为首个管理员',
  });
  db.saveNow();
  return user;
}

module.exports = { prepareOnStartup, isOpen, redeem, hasActiveAdmin, BootstrapError, MAX_ATTEMPTS };
