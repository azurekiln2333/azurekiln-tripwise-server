'use strict';

const crypto = require('crypto');
const db = require('../db');
const auth = require('../auth');
const passwords = require('../passwords');
const jwt = require('../jwt');
const config = require('../config');
const settings = require('../settings');
const appSettings = require('../app-settings');
const { validateAccount, validateNickname, validatePassword } = require('../validators');
const { parseTripBody, newTrip } = require('./trips');
const { toAdminUser, toAdminTrip, toOwner, tripStatus, sanitizedSso } = require('../admin-shape');

function fail(ctx, status, error, message) {
  return ctx.json(status, { error, error_description: message });
}
function invalid(ctx, message) { return fail(ctx, 400, 'invalid_request', message); }
function missing(ctx, message) { return fail(ctx, 404, 'not_found', message); }
function objectBody(body) { return !!body && typeof body === 'object' && !Array.isArray(body); }
function text(value) { return typeof value === 'string' ? value.trim() : ''; }
function matches(query, ...values) {
  const needle = text(query).toLowerCase();
  return !needle || values.some((value) => String(value || '').toLowerCase().includes(needle));
}
function paginated(ctx, items) {
  const page = ctx.query.page === undefined ? 1 : Number(ctx.query.page);
  const pageSize = ctx.query.pageSize === undefined ? 20 : Number(ctx.query.pageSize);
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    return invalid(ctx, 'page 需为正整数，pageSize 需为 1–100 的整数');
  }
  ctx.json(200, { items: items.slice((page - 1) * pageSize, page * pageSize), total: items.length });
}
function audit(ctx, action, type, target, detail) {
  db.addEvent({
    actor: ctx.auth.user, action, target: { type, id: target.id, label: target.account || target.title || target.name }, detail,
  });
}
function userShape(user) {
  return toAdminUser(user, db.listTrips(user.id).length);
}

/** 哈希后同步复核：不能再 await authenticate，否则复核与写入之间又会让出执行权。 */
function hashActorIsCurrent(ctx, actor, session) {
  const current = db.findUserById(actor.id);
  if (current !== actor || !auth.isAdmin(current)
    || (current.tokensValidAfter || null) !== session) return false;
  // 登出只吊销 jti，不改 tokensValidAfter；令牌也可能在哈希排队期间到期。
  const match = /^Bearer\s+(.+)$/i.exec(ctx.req.headers.authorization || '');
  const token = match && jwt.verify(match[1].trim(), config.jwtSecret, config.jwtIssuer);
  return Boolean(token && token.typ === 'access' && token.sub === current.id
    && !db.isRevoked(token.jti) && auth.tokenIsCurrent(token, current));
}

function listUsers(ctx) {
  const { q, role, status } = ctx.query;
  if (role && !['admin', 'user'].includes(role)) return invalid(ctx, '角色无效');
  if (status && !['active', 'disabled'].includes(status)) return invalid(ctx, '用户状态无效');
  const items = db.listUsers().filter((user) => matches(q, user.account, user.nickname) &&
    (!role || user.role === role) && (!status || (status === 'disabled') === user.disabled));
  return paginated(ctx, items.map(userShape));
}

async function createUser(ctx) {
  const body = ctx.body;
  if (!objectBody(body)) return invalid(ctx, '请提交用户信息对象');
  const error = validateAccount(body.account) || validateNickname(body.nickname) || validatePassword(body.password);
  if (error) return invalid(ctx, error);
  if (body.role !== undefined && !['admin', 'user'].includes(body.role)) return invalid(ctx, '角色无效');
  if (body.disabled !== undefined && typeof body.disabled !== 'boolean') return invalid(ctx, 'disabled 必须是布尔值');
  // 先 await 算完哈希，再复核操作者与目标状态；复核到创建之间不得再有 await。
  const actor = ctx.auth.user;
  const actorSession = actor.tokensValidAfter || null;
  const passwordHash = await passwords.hashPassword(body.password);
  if (!hashActorIsCurrent(ctx, actor, actorSession)) {
    return fail(ctx, 403, 'forbidden', '管理员状态已变更，请重新登录');
  }
  if (db.findUserByAccount(body.account)) return fail(ctx, 409, 'account_exists', '该账号已注册');
  const user = db.createUser({
    account: body.account, nickname: String(body.nickname).trim(),
    passwordHash, role: body.role || 'user', source: 'local',
  });
  if (body.disabled === true) {
    user.disabled = true;
    db.saveUser(user);
  }
  audit(ctx, 'user.create', 'user', user, body.disabled === true ? '新增用户（停用）' : '新增用户');
  return ctx.json(201, { user: userShape(user) });
}

/**
 * 目标管理员被降级、停用或删除前，校验修改后仍有可用管理员（父 design §13 C2）。
 * 持久 password=false 时（FORCE_PASSWORD_LOGIN 应急覆盖不得绕过）须保留至少一个未停用且绑定了 ssoSubject 的管理员。
 */
function protectUser(ctx, user, role, disabling) {
  const targetRole = role === undefined ? user.role : role;
  const targetDisabled = disabling === undefined ? user.disabled : disabling;
  if (!(user.role === 'admin' && (targetRole !== 'admin' || targetDisabled === true))) return true;
  if (ctx.auth.user.id === user.id) {
    fail(ctx, 409, 'conflict', '不能停用、降级或删除自己');
    return false;
  }
  const others = db.listUsers().filter((item) => item.id !== user.id);
  if (!others.some(auth.isAdmin)) {
    fail(ctx, 409, 'conflict', '至少需要保留一个可用的管理员');
    return false;
  }
  if (settings.isPasswordLoginDisabled() &&
    !others.some((item) => auth.isAdmin(item) && String(item.ssoSubject || '').trim())) {
    fail(ctx, 409, 'conflict', '密码登录已关闭，至少需要保留一个未停用且已通过 SSO 登录的管理员');
    return false;
  }
  return true;
}

async function updateUser(ctx) {
  let user = db.findUserById(ctx.params.id);
  if (!user) return missing(ctx, '用户不存在');
  const body = ctx.body;
  if (!objectBody(body)) return invalid(ctx, '请提交用户信息对象');
  if (body.nickname !== undefined && validateNickname(body.nickname)) return invalid(ctx, validateNickname(body.nickname));
  if (body.password !== undefined && validatePassword(body.password)) return invalid(ctx, validatePassword(body.password));
  if (body.role !== undefined && !['admin', 'user'].includes(body.role)) return invalid(ctx, '角色无效');
  if (body.disabled !== undefined && typeof body.disabled !== 'boolean') return invalid(ctx, 'disabled 必须是布尔值');
  if (body.account !== undefined && validateAccount(body.account)) return invalid(ctx, validateAccount(body.account));
  // 异步哈希必须在所有状态检查之前先算完：await 之后到本次修改完成之间不得再有 await。
  // 否则两个管理员并发互相降级时，各自都在对方仍是管理员时通过 protectUser，哈希后一起落地，最终 0 个管理员。
  const actor = ctx.auth.user;
  const actorSession = actor.tokensValidAfter || null;
  let passwordHash = null;
  if (body.password !== undefined) passwordHash = await passwords.hashPassword(body.password);
  if (!hashActorIsCurrent(ctx, actor, actorSession)) {
    return fail(ctx, 403, 'forbidden', '管理员状态已变更，请重新登录');
  }
  // 等待期间用户可能被删除/重命名：按 id 重新读取，之后全程同步。
  user = db.findUserById(ctx.params.id);
  if (!user) return missing(ctx, '用户不存在');
  // 账号改名：只有本地账号可改；同值视为无操作，真正变更时保持用户 id 与关联数据并吊销旧会话。
  let account = null;
  if (body.account !== undefined) {
    const next = String(body.account).trim().toLowerCase();
    if (next !== String(user.account || '').toLowerCase()) {
      if ((user.source || 'local') !== 'local') return fail(ctx, 409, 'conflict', '仅本地账号可以修改登录账号');
      if (db.findUserByAccount(next)) return fail(ctx, 409, 'account_exists', '该账号已注册');
      account = next;
    }
  }
  if (!protectUser(ctx, user, body.role, body.disabled)) return;
  // ---- 以下检查已通过，到写入完成之间无 await，检查与修改原子 ----
  if (body.nickname !== undefined) user.nickname = String(body.nickname).trim();
  if (account) user.account = account;
  if (body.role !== undefined) user.role = body.role;
  if (body.disabled !== undefined) user.disabled = body.disabled;
  if (passwordHash !== null) user.passwordHash = passwordHash;
  if (body.password !== undefined || body.disabled === true || account) auth.invalidateSessions(user);
  db.saveUser(user);
  const detail = account ? '更新账号（保留 id 与关联数据）、吊销旧会话'
    : body.password !== undefined ? '更新用户并重置密码、使现有会话失效'
      : '更新用户资料、角色或状态';
  audit(ctx, body.disabled === true ? 'user.disable' : 'user.update', 'user', user, detail);
  return ctx.json(200, { user: userShape(user) });
}

function deleteUser(ctx) {
  const user = db.findUserById(ctx.params.id);
  if (!user) return missing(ctx, '用户不存在');
  if (!protectUser(ctx, user, 'user', true)) return;
  db.deleteUser(user.id);
  audit(ctx, 'user.delete', 'user', user, '删除用户及其行程和收藏');
  return ctx.json(200, { deleted: true });
}

function listTrips(ctx) {
  const { q, userId, status } = ctx.query;
  if (status && !['upcoming', 'ongoing', 'past'].includes(status)) return invalid(ctx, '行程状态无效');
  const ids = userId ? db.ownerIds(userId) : null;
  const trips = db.listAllTrips().filter((trip) => {
    if (ids && !ids.includes(trip.userId)) return false;
    if (status && tripStatus(trip) !== status) return false;
    return matches(q, trip.title, trip.destination, db.findUserByOwnerId(trip.userId)?.nickname);
  });
  return paginated(ctx, trips.map((trip) => toAdminTrip(trip, db.findUserByOwnerId(trip.userId))));
}

/** 管理员为指定用户创建行程：复用普通行程校验与初始化，归属目标用户并写审计。 */
function createTrip(ctx) {
  const body = ctx.body;
  if (!objectBody(body)) return invalid(ctx, '请提交行程信息对象');
  if (typeof body.userId !== 'string' || !body.userId.trim()) return invalid(ctx, '请指定行程归属用户');
  const owner = db.findUserByOwnerId(body.userId.trim());
  if (!owner) return missing(ctx, '目标用户不存在');
  const parsed = parseTripBody(body, false);
  if (parsed.error) return invalid(ctx, parsed.error);
  const trip = newTrip(owner.id, parsed.value);
  db.insertTrip(trip);
  audit(ctx, 'trip.create', 'trip', trip, '为指定用户新建行程');
  return ctx.json(201, { trip: { ...trip, owner: toOwner(owner) } });
}

function getTrip(ctx) {
  const trip = db.findTrip(ctx.params.id);
  if (!trip) return missing(ctx, '行程不存在');
  return ctx.json(200, { trip: { ...trip, owner: toOwner(db.findUserByOwnerId(trip.userId)) } });
}

function updateTrip(ctx) {
  const trip = db.findTrip(ctx.params.id);
  if (!trip) return missing(ctx, '行程不存在');
  const body = ctx.body;
  if (!objectBody(body)) return invalid(ctx, '请提交行程信息对象');
  const parsed = parseTripBody(body, true);
  if (parsed.error) return invalid(ctx, parsed.error);
  const start = parsed.value.startDate || new Date(trip.startDate);
  const end = parsed.value.endDate || new Date(trip.endDate);
  if (end < start) return invalid(ctx, '返回日期不能早于出发日期');
  if (body.userId !== undefined && !db.findUserById(body.userId)) return missing(ctx, '目标用户不存在');
  const value = parsed.value;
  for (const key of ['startDate', 'endDate']) {
    if (value[key]) value[key] = value[key].toISOString().slice(0, 10);
  }
  Object.assign(trip, value);
  if (body.userId !== undefined) trip.userId = body.userId;
  trip.updatedAt = new Date().toISOString();
  db.saveTrip(trip);
  audit(ctx, 'trip.update', 'trip', trip, body.userId !== undefined ? '编辑并转移行程归属' : '编辑行程');
  return getTrip(ctx);
}

function deleteTrip(ctx) {
  const trip = db.findTrip(ctx.params.id);
  if (!trip) return missing(ctx, '行程不存在');
  db.deleteTrip(trip.userId, trip.id);
  audit(ctx, 'trip.delete', 'trip', trip, '删除行程');
  return ctx.json(200, { deleted: true });
}

function destinationInput(body, current) {
  if (!objectBody(body)) return { error: '请提交目的地信息对象' };
  const out = current ? { ...current } : {
    id: body.id === undefined ? 'dest-' + crypto.randomBytes(4).toString('hex') : body.id,
    tags: [], highlights: [], dailyPlan: [], bestSeason: '', image: null, published: true,
    createdAt: new Date().toISOString(),
  };
  if (current && body.id !== undefined && body.id !== current.id) return { error: '目的地 id 不可修改' };
  // 先校验类型再跑正则：正则会把数字型 id 隐式转成字符串，导致 201 创建后路由永远找不到该目的地。
  if (typeof out.id !== 'string' || !/^[a-z0-9-]{2,40}$/.test(out.id)) {
    return { error: '目的地 id 需为 2–40 位小写字母、数字或连字符' };
  }
  for (const key of ['name', 'region', 'summary']) {
    if (!current || body[key] !== undefined) out[key] = text(body[key]);
    if (!out[key]) return { error: '请填写目的地名称、地区和简介' };
  }
  if (out.name.length > 40) return { error: '目的地名称不能超过 40 个字' };
  if (!current || body.suggestedDays !== undefined) out.suggestedDays = body.suggestedDays;
  if (!Number.isInteger(out.suggestedDays) || out.suggestedDays < 1 || out.suggestedDays > 14) {
    return { error: '建议天数需为 1–14 的整数' };
  }
  for (const key of ['tags', 'highlights']) {
    if (body[key] !== undefined) {
      if (!Array.isArray(body[key]) || body[key].some((item) => typeof item !== 'string') || (key === 'tags' && body[key].length > 8)) {
        return { error: key === 'tags' ? '标签需为最多 8 项的字符串数组' : '亮点需为字符串数组' };
      }
      out[key] = body[key].map((item) => item.trim()).filter(Boolean);
    }
  }
  if (body.dailyPlan !== undefined) {
    if (!Array.isArray(body.dailyPlan) || body.dailyPlan.some((day) => !Array.isArray(day) || day.some((item) => typeof item !== 'string'))) {
      return { error: 'dailyPlan 需为字符串二维数组' };
    }
    out.dailyPlan = body.dailyPlan.map((day) => day.map((item) => item.trim()).filter(Boolean));
  }
  if (body.published !== undefined) {
    if (typeof body.published !== 'boolean') return { error: 'published 必须是布尔值' };
    out.published = body.published;
  }
  if (body.bestSeason !== undefined) out.bestSeason = text(body.bestSeason);
  if (body.image !== undefined) {
    if (body.image !== null && typeof body.image !== 'string') return { error: '图片需为路径或 null' };
    out.image = text(body.image) || null;
  }
  out.updatedAt = new Date().toISOString();
  return { value: out };
}

function listDestinations(ctx) {
  const { q, published } = ctx.query;
  if (published !== undefined && !['true', 'false'].includes(published)) return invalid(ctx, 'published 需为 true 或 false');
  const items = db.listDestinations({ includeDrafts: true }).filter((item) => {
    if (published !== undefined && (item.published !== false) !== (published === 'true')) return false;
    return matches(q, item.name, item.region, ...(Array.isArray(item.tags) ? item.tags : []));
  });
  return paginated(ctx, items);
}
function saveDestination(ctx, current) {
  const parsed = destinationInput(ctx.body, current);
  if (parsed.error) return invalid(ctx, parsed.error);
  const destination = parsed.value;
  const all = db.listDestinations({ includeDrafts: true });
  if (all.some((item) => item.id !== current?.id && (item.id === destination.id || item.name.toLowerCase() === destination.name.toLowerCase()))) {
    return fail(ctx, 409, 'conflict', '目的地 id 或名称已存在');
  }
  db.saveDestination(destination);
  audit(ctx, current ? 'destination.update' : 'destination.create', 'destination', destination,
    destination.published ? '保存已发布目的地' : '保存草稿目的地');
  return ctx.json(current ? 200 : 201, { destination });
}
function createDestination(ctx) { return saveDestination(ctx, null); }
function updateDestination(ctx) {
  const current = db.findDestination(ctx.params.id);
  return current ? saveDestination(ctx, current) : missing(ctx, '目的地不存在');
}
function deleteDestination(ctx) {
  const destination = db.findDestination(ctx.params.id);
  if (!destination) return missing(ctx, '目的地不存在');
  db.deleteDestination(destination.id);
  audit(ctx, 'destination.delete', 'destination', destination, '删除目的地并清理收藏');
  return ctx.json(200, { deleted: true });
}

function overview(ctx) {
  const users = db.listUsers();
  const trips = db.listAllTrips();
  const destinations = db.listDestinations({ includeDrafts: true });
  const statuses = { upcoming: 0, ongoing: 0, past: 0 };
  const distribution = new Map();
  for (const trip of trips) {
    statuses[tripStatus(trip)] += 1;
    distribution.set(trip.destination, (distribution.get(trip.destination) || 0) + 1);
  }
  const sso = settings.getSsoStatus();
  const disabled = users.filter((user) => user.disabled).length;
  const published = destinations.filter((item) => item.published !== false).length;
  ctx.json(200, {
    counts: {
      users: users.length, activeUsers: users.length - disabled, disabledUsers: disabled,
      admins: users.filter(auth.isAdmin).length, trips: trips.length,
      upcomingTrips: statuses.upcoming, ongoingTrips: statuses.ongoing, pastTrips: statuses.past,
      destinations: destinations.length, publishedDestinations: published, draftDestinations: destinations.length - published,
    },
    recentTrips: [...trips].sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
      .slice(0, 5).map((trip) => toAdminTrip(trip, db.findUserByOwnerId(trip.userId))),
    destinationDistribution: [...distribution].map(([destination, count]) => ({ destination, count }))
      .sort((a, b) => b.count - a.count || a.destination.localeCompare(b.destination)),
    events: db.listEvents({ limit: 8 }),
    attention: { ssoEnabled: sso.enabled, ssoConfigured: sso.configured, passwordLogin: settings.getLoginMethods().password },
  });
}

function callbackUrlFor(req, sso) {
  if (sso.callbackUrl) return sso.callbackUrl;
  if (config.publicUrl) return config.publicUrl.replace(/\/+$/, '') + '/api/auth/oidc/callback';
  const forwarded = config.trustProxy && req.headers['x-forwarded-proto'];
  const protocol = forwarded ? String(forwarded).split(',')[0].trim() : (req.socket.encrypted ? 'https' : 'http');
  const host = config.trustProxy && req.headers['x-forwarded-host'] || req.headers.host;
  return `${protocol}://${String(host || 'localhost').split(',')[0].trim()}/api/auth/oidc/callback`;
}

function getSettings(ctx) {
  const stored = db.load().settings.sso;
  const ai = appSettings.sanitize('ai');
  const huawei = appSettings.sanitize('huawei');
  let baseUrlHost = null;
  try { baseUrlHost = new URL(ai.baseUrl).host; } catch (_) { /* 无效地址不回显原值 */ }
  ctx.json(200, {
    loginMethods: settings.getLoginMethods(), effectiveMethods: settings.getEffectiveMethods(),
    sso: sanitizedSso(stored, settings.getSsoStatus().configured), callbackUrl: callbackUrlFor(ctx.req, stored),
    ai: { ...ai, baseUrlHost }, huawei,
    access: appSettings.sanitize('access'), sessions: appSettings.sanitize('sessions'),
    huaweiConfigured: huawei.configured,
    authMode: 'local',
  });
}

function updateLoginMethods(ctx) {
  try { return ctx.json(200, settings.updateLoginMethods(ctx.body, ctx.auth.user)); }
  catch (error) {
    if (!error.status || !error.code) throw error;
    return fail(ctx, error.status, error.code, error.message);
  }
}

function listEvents(ctx) {
  const limit = ctx.query.limit === undefined ? 50 : Number(ctx.query.limit);
  const before = ctx.query.before;
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) return invalid(ctx, 'limit 需为 1–1000 的整数');
  if (before && Number.isNaN(Date.parse(before))) return invalid(ctx, 'before 需为有效的 ISO 时间');
  ctx.json(200, { items: db.listEvents({ limit, before: before ? new Date(before).toISOString() : undefined }) });
}

function registerRoutes(router) {
  const guard = auth.requireAdmin;
  router.get('/api/admin/overview', guard(overview));
  router.get('/api/admin/settings', guard(getSettings));
  router.put('/api/admin/settings/login-methods', guard(updateLoginMethods));
  router.get('/api/admin/events', guard(listEvents));
  router.get('/api/admin/users', guard(listUsers));
  router.post('/api/admin/users', guard(createUser));
  router.put('/api/admin/users/:id', guard(updateUser));
  router.delete('/api/admin/users/:id', guard(deleteUser));
  router.get('/api/admin/trips', guard(listTrips));
  router.post('/api/admin/trips', guard(createTrip));
  router.get('/api/admin/trips/:id', guard(getTrip));
  router.put('/api/admin/trips/:id', guard(updateTrip));
  router.delete('/api/admin/trips/:id', guard(deleteTrip));
  router.get('/api/admin/destinations', guard(listDestinations));
  router.post('/api/admin/destinations', guard(createDestination));
  router.put('/api/admin/destinations/:id', guard(updateDestination));
  router.delete('/api/admin/destinations/:id', guard(deleteDestination));
}

module.exports = { registerRoutes };
