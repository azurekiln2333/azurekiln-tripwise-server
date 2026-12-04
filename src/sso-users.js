'use strict';

const db = require('./db');
const { OidcError } = require('./oidc');

/**
 * OIDC 身份 → 本地用户映射（父 design §7）。
 *
 * 硬规则：
 * - 只按 (ssoIssuer, ssoSubject) 匹配，绝不按 email 关联已有本地账号（防账号接管）。
 * - allowedEmailDomains 非空时需要 email_verified === true 且域名命中。
 * - adminEmails 命中同样要求 email_verified === true，缺省不视为已验证。
 */

const MAX_ACCOUNT = 32;
const ACCOUNT_RE = /[^a-z0-9._-]/g;

function trimText(value, maximum) {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  return text.length > maximum ? text.slice(0, maximum) : text;
}

function normalizeAdminEmails(list) {
  return new Set((Array.isArray(list) ? list : [])
    .map((item) => trimText(item, 320).toLowerCase())
    .filter(Boolean));
}

function normalizeDomains(list) {
  return (Array.isArray(list) ? list : [])
    .map((item) => trimText(item, 200).toLowerCase().replace(/^@/, ''))
    .filter(Boolean);
}

function emailDomain(email) {
  const at = email.lastIndexOf('@');
  return at < 0 ? '' : email.slice(at + 1).toLowerCase();
}

/** 命中管理员：sub 直接命中；email 命中且 IdP 明确标记已验证（严格 === true）。 */
function isSsoAdmin(identity, cfg) {
  const subjects = new Set((Array.isArray(cfg.adminSubjects) ? cfg.adminSubjects : []).map((item) => trimText(item, 200)).filter(Boolean));
  if (subjects.has(identity.subject)) return true;
  // 与 upsertSsoUser 同一判据：只有布尔 true 才算已验证，字符串 'false'/'true' 一律不算。
  if (identity.emailVerified !== true || !identity.email) return false;
  return normalizeAdminEmails(cfg.adminEmails).has(identity.email.toLowerCase());
}

function findUserBySso(issuer, subject) {
  const all = typeof db.listUsers === 'function'
    ? db.listUsers()
    : db.load().users;
  return (Array.isArray(all) ? all : []).find((user) => user.ssoIssuer === issuer && user.ssoSubject === subject) || null;
}

function accountBase(identity) {
  const preferred = trimText(identity.username || '', 120).toLowerCase();
  const fromEmail = (identity.email || '').toLowerCase().split('@')[0];
  const raw = preferred || fromEmail || identity.subject.toLowerCase();
  const cleaned = raw.replace(ACCOUNT_RE, '-').replace(/-{2,}/g, '-').replace(/^[-.]+|[-.]+$/g, '');
  const base = `sso:${cleaned || 'user'}`.slice(0, MAX_ACCOUNT);
  return base || 'sso:user';
}

/**
 * 生成全局唯一账号：`sso:<local>`，冲突时追加 -2、-3……
 * `reserve` 记录本次调用已分配的账号，避免同一进程内批量创建时撞车。
 */
function uniqueAccount(identity, reserve = null) {
  const base = accountBase(identity);
  const taken = (candidate) => (reserve && reserve.has(candidate)) || Boolean(db.findUserByAccount(candidate));
  if (!taken(base)) {
    if (reserve) reserve.add(base);
    return base;
  }
  const stem = base.length > MAX_ACCOUNT - 4 ? base.slice(0, MAX_ACCOUNT - 4) : base;
  for (let index = 2; index < 1000; index += 1) {
    const candidate = `${stem}-${index}`;
    if (taken(candidate)) continue;
    if (reserve) reserve.add(candidate);
    return candidate;
  }
  throw new OidcError('internal_error', 'unable to allocate SSO account');
}

/**
 * 登录后的用户落地：匹配 → 校验 → 更新或创建。
 *
 * @param {object} identity oidc.identityFromClaims() 的输出
 * @param {object} cfg      sso-config 存储形状（或 sanitize 之前的 normalizeStored 结果）
 * @param {object} [options] { audit } 审计写入回调
 * @returns {{ user: object, created: boolean }}
 * @throws OidcError('not_allowed' | 'account_disabled')
 */
function upsertSsoUser(identity, cfg, options = {}) {
  if (!identity || typeof identity.subject !== 'string' || !identity.subject || typeof identity.issuer !== 'string' || !identity.issuer) {
    throw new OidcError('not_allowed', 'SSO identity is missing issuer or subject');
  }
  const config = cfg && typeof cfg === 'object' ? cfg : {};
  if (config.autoCreateUsers === false && !findUserBySso(identity.issuer, identity.subject)) {
    throw new OidcError('not_allowed', 'auto creation is disabled');
  }
  const domains = normalizeDomains(config.allowedEmailDomains);
  const verified = identity.emailVerified === true;
  if (domains.length && !verified) throw new OidcError('not_allowed', 'email is not verified');
  if (domains.length) {
    const domain = emailDomain(identity.email || '');
    if (!domain || !domains.includes(domain)) throw new OidcError('not_allowed', 'email domain is not allowed');
  }

  const role = isSsoAdmin(identity, config) ? 'admin' : 'user';
  const now = new Date().toISOString();
  const email = trimText(identity.email, 320) || null;
  const nickname = trimText(identity.name, 120) || email || identity.subject;

  let user = findUserBySso(identity.issuer, identity.subject);
  let created = false;
  if (user) {
    if (user.disabled === true) throw new OidcError('account_disabled');
    if (email) user.email = email;
    user.lastLoginAt = now;
    user.updatedAt = now;
    if (role === 'admin') user.role = 'admin';
    if (typeof db.scheduleSave === 'function') db.scheduleSave();
  } else {
    const account = uniqueAccount(identity);
    user = db.createUser({ account, nickname, source: 'sso' });
    Object.assign(user, {
      email,
      ssoIssuer: identity.issuer,
      ssoSubject: identity.subject,
      role,
      lastLoginAt: now,
      updatedAt: now,
    });
    if (typeof db.scheduleSave === 'function') db.scheduleSave();
    created = true;
  }

  if (typeof options.audit === 'function') {
    options.audit({
      actor: { id: user.id, account: user.account, nickname: user.nickname },
      action: 'auth.sso_login',
      target: { type: 'user', id: user.id, label: user.account },
      detail: `SSO 登录：${config.providerName || identity.issuer}${created ? '（新建账号）' : ''}${role === 'admin' ? '（管理员）' : ''}`,
    });
  }
  return { user, created };
}

module.exports = {
  upsertSsoUser,
  findUserBySso,
  isSsoAdmin,
  accountBase,
  uniqueAccount,
};
