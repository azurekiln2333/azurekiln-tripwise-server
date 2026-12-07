'use strict';

// 已删除网关的两个安全边界，逐句摘自 694cd79 / 64b21b0（仅测试夹具，不接网络、不恢复产品接口）。
// 保留最小依赖注入，以当前 SQL working set 重放历史 await 竞争与登记表规则。
async function passwordGrant({ db, account, grant, insecure = false }) {
  const existing = db.findUserByAccount(account);
  const snapshot = existing ? { id: existing.id, account: existing.account, version: existing.tokensValidAfter || null } : null;
  const tokens = await grant();
  let user;
  if (snapshot) {
    user = db.findUserById(snapshot.id);
    if (!user && !insecure) return null;
    if (user && user.account !== snapshot.account) return null;
  } else {
    user = db.findUserByAccount(account);
    if (user) return null;
  }
  if (!user) user = db.createUser({ account, nickname: account, source: 'gateway' });
  if (user.disabled || (snapshot && (user.tokensValidAfter || null) !== snapshot.version)) return null;
  return { ...tokens, userId: user.id };
}

function registeredAccess(entry, user, now) {
  if (!entry) return !user.tokensValidAfter;
  if (entry.tokenType !== 'access' || entry.userId !== user.id || entry.status !== 'active') return false;
  if (entry.expiresAt !== null && entry.expiresAt !== undefined && entry.expiresAt !== '') {
    const expires = typeof entry.expiresAt === 'number' ? entry.expiresAt : Date.parse(entry.expiresAt);
    if (Number.isFinite(expires) && expires <= now) return false;
  }
  return entry.version === (user.tokensValidAfter || null);
}

module.exports = { passwordGrant, registeredAccess };
