'use strict';

const crypto = require('crypto');
const db = require('./db');
const auth = require('./auth');
const passwords = require('./passwords');

/**
 * 初始管理员。
 *
 * 启动时没有可用管理员（未停用的 admin），就创建账号 ADMIN_ACCOUNT，生成随机初始密码，
 * 只打印到启动日志；数据库只存密码哈希。该账号已存在时改为启用、提权并重置密码，
 * 旧会话随之失效。已有可用管理员时什么都不做，所以初始密码只在首次启动出现。
 */

const ADMIN_ACCOUNT = 'admin@tripwise.local';

function hasActiveAdmin() {
  return db.listUsers().some((user) => user.role === 'admin' && !user.disabled);
}

/** 已有可用管理员时返回 null；否则返回 { account, password } 供启动日志打印。 */
async function ensureAdmin() {
  if (hasActiveAdmin()) return null;
  const password = crypto.randomBytes(12).toString('base64url');
  const passwordHash = await passwords.hashPassword(password);
  // 异步哈希等待期间不得出现新的可用管理员（单实例锁下不会，仍按 98daf8f 规则复核）。
  if (hasActiveAdmin()) return null;
  let user = db.findUserByAccount(ADMIN_ACCOUNT);
  if (user) {
    Object.assign(user, { role: 'admin', disabled: false, passwordHash });
    auth.invalidateSessions(user);
  } else {
    user = db.createUser({ account: ADMIN_ACCOUNT, nickname: '管理员', passwordHash, source: 'local', role: 'admin' });
  }
  db.addEvent({
    actor: { id: 'system', account: 'system' },
    action: 'user.bootstrap_admin',
    target: { type: 'user', id: user.id, label: user.account },
    detail: '启动时没有可用管理员，创建或恢复初始管理员',
  });
  // 调用方（server.js）在监听前 `await db.flush()` 提交这次写入。
  return { account: ADMIN_ACCOUNT, password };
}

module.exports = { ensureAdmin, hasActiveAdmin, ADMIN_ACCOUNT };
