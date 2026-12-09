'use strict';

// 已删除网关的两个安全边界，逐句摘自 694cd79 / 64b21b0（仅测试夹具，不接网络、不恢复产品接口）。
// 保留最小依赖注入，以当前 SQL working set 重放历史 await 竞争与登记表规则。
async function passwordGrant({ db, account, grant, legacy = false }) {
  const existing = db.findUserByAccount(account);
  const snapshot = existing ? { id: existing.id, account: legacy ? undefined : existing.account,
    version: existing.tokensValidAfter || null } : null;
  const tokens = await grant();
  let user;
  if (snapshot) {
    user = db.findUserById(snapshot.id);
    // 694cd79 的父版本已经拒绝消失的用户，但错误归为 account_disabled；修复返回 invalid_grant。
    if (!user) return legacy ? { status: 403, error: 'account_disabled' } : { status: 401, error: 'invalid_grant' };
    if (!legacy && user.account !== snapshot.account) return { status: 401, error: 'invalid_grant' };
  } else {
    user = db.findUserByAccount(account);
    if (user) return { status: 401, error: 'invalid_grant' };
    user = db.createUser({ account, nickname: account, source: 'gateway' });
  }
  if (user.disabled) return { status: 403, error: 'account_disabled' };
  if (snapshot && (user.tokensValidAfter || null) !== snapshot.version) return { status: 401, error: 'invalid_grant' };
  return { status: 200, ...tokens, userId: user.id };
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

// 434b379 的归属别名代码将在 E 线从产品中删掉；历史回归只用隔离快照，不能要求产品重新支持它。
function ownership(initial, directOnly = false) {
  const data = structuredClone(initial);
  function ownerIds(id) {
    if (directOnly) return [id];
    const user = data.users.find((item) => item.id === id || item.gatewaySub === id);
    return user ? [...new Set([user.id, user.gatewaySub].filter(Boolean))] : [id];
  }
  return {
    listTrips(id) { return data.trips.filter((trip) => ownerIds(id).includes(trip.userId)); },
    listFavorites(id) { return [...new Set(ownerIds(id).flatMap((key) => data.favorites[key] || []))]; },
    deleteUser(id) {
      const ids = ownerIds(id);
      data.users = data.users.filter((user) => user.id !== id);
      data.trips = data.trips.filter((trip) => !ids.includes(trip.userId));
      for (const key of ids) delete data.favorites[key];
    },
    snapshot() { return structuredClone(data); },
  };
}

module.exports = { passwordGrant, registeredAccess, ownership };
