'use strict';

const crypto = require('crypto');
const db = require('../db');
const auth = require('../auth');
const planning = require('../../web/assets/planning');

/**
 * 行程全套接口(均需 Bearer 认证,数据按用户隔离):
 *  GET    /api/trips                                  行程列表(?scope=upcoming|past)
 *  POST   /api/trips                                  新建(可选 activities / members 一次写入)
 *  GET    /api/trips/:id                              详情
 *  PUT    /api/trips/:id                              编辑(含 budget)
 *  DELETE /api/trips/:id                              删除
 *  PUT    /api/trips/:id/budget                       设置预算 {budget: number|null}
 *  POST   /api/trips/:id/activities                   {dayIndex,title,time?}
 *  POST   /api/trips/:id/activities/batch             {activities:[...]} 一次事务批量追加
 *  PUT    /api/trips/:id/activities/:activityId       编辑活动全字段或跨天移动
 *  DELETE /api/trips/:id/activities/:activityId
 *  PUT    /api/trips/:id/days/:dayIndex/order         {activityIds:[...]} 持久化当天顺序
 *  POST   /api/trips/:id/days/swap                    {dayA,dayB} 交换两天路线与顺序
 *  POST   /api/trips/:id/todos                        {title}
 *  PUT    /api/trips/:id/todos/:todoId                {title?,done?}
 *  DELETE /api/trips/:id/todos/:todoId
 *  POST   /api/trips/:id/packing                      {name}
 *  POST   /api/trips/:id/packing/template             按模板补齐
 *  PUT    /api/trips/:id/packing/:itemId              {name?,done?}
 *  DELETE /api/trips/:id/packing/:itemId
 *  POST   /api/trips/:id/expenses                     {title,amount,category}
 *  DELETE /api/trips/:id/expenses/:expenseId
 *  POST   /api/trips/:id/bookings                     {type,title,provider?,confirmationNo?,start?,end?,note?}
 *  DELETE /api/trips/:id/bookings/:bookingId
 *  POST   /api/trips/:id/journal                      {dayIndex,text,title?,mood?}
 *  DELETE /api/trips/:id/journal/:entryId
 *  PUT    /api/trips/:id/members                      {members:[...]}
 */

const EXPENSE_CATEGORIES = ['transport', 'hotel', 'food', 'ticket', 'shopping', 'other'];
const ACTIVITY_TYPES = planning.ACTIVITY_TYPES;
const BOOKING_TYPES = ['flight', 'hotel', 'train', 'other'];
const MOODS = ['okay', 'fine', 'happy', 'surprised', 'unforgettable'];

const PACKING_TEMPLATE = [
  '身份证 / 护照', '充电器与充电宝', '换洗衣物', '舒适步行鞋', '洗漱包',
  '常用药', '防晒霜', '雨伞', '水杯', '相机 / 存储卡',
];

function badRequest(ctx, message) {
  ctx.json(400, { error: 'invalid_request', error_description: message });
  return null;
}

// 单个行程的字节上限：一行 trip 就是一个数据库行，无限增长最终会超出单语句上限，
// 提交失败就会触发 fail-stop（重启后可以再来一遍，等于可重复的拒绝服务）。
const MAX_TRIP_BYTES = 4 * 1024 * 1024;

/**
 * 往行程里追加/改内容前的字节数检查：现有行程 + 本次请求体超过 4 MB 就回 413，不改内存。
 * 按 UTF-8 字节算（一个汉字 3 字节），不按 .length。完整候选记录无需重复计算请求体。
 */
function tripTooLarge(ctx, trip, includeBody = true) {
  const stored = Buffer.byteLength(JSON.stringify(trip));
  const incoming = includeBody ? Buffer.byteLength(JSON.stringify(ctx.body || {})) : 0;
  if (stored + incoming <= MAX_TRIP_BYTES) return false;
  ctx.json(413, {
    error: 'trip_too_large',
    error_description: '行程数据超过 4 MB，请删除部分内容后再添加',
  });
  return true;
}

function str(v) { return typeof v === 'string' ? v.trim() : ''; }

// 一次请求最多导入的安排条数：AI 方案上限 60，留足手写余量。
const MAX_ACTIVITY_BATCH = 200;

/**
 * 单条安排的规范化（复用 web/assets/planning.js，支持 App 对齐字段与旧文本时间）。
 */
function normalizeActivityInput(raw, options) {
  return planning.normalizeActivityInput(raw, options);
}

function materializeActivity(value) {
  return { id: crypto.randomUUID(), ...value };
}

/**
 * 批量安排的共用校验：必须是 1..MAX_ACTIVITY_BATCH 的数组，且每一项都能规范化。
 * 全部通过才返回 `{ value: 规范化数组 }`，失败返回 `{ error }`——调用方在此阶段不能动内存。
 */
function normalizeActivityBatch(raw, { allowEmpty = false, tripStartDate = null } = {}) {
  if (!Array.isArray(raw)) return { error: 'activities 必须是数组' };
  if (raw.length > MAX_ACTIVITY_BATCH) {
    return { error: `activities 不能超过 ${MAX_ACTIVITY_BATCH} 项` };
  }
  if (!allowEmpty && !raw.length) return { error: 'activities 不能为空' };
  const values = [];
  for (const item of raw) {
    const parsed = normalizeActivityInput(item, { tripStartDate });
    if (parsed.error) return { error: parsed.error };
    values.push(parsed.value);
  }
  return { value: values };
}

function parseStrictDayIndex(raw, dayCount) {
  if (typeof raw === 'string') {
    if (!/^\d+$/.test(raw)) return null;
    const n = Number(raw);
    return Number.isInteger(n) && n >= 0 && n < dayCount ? n : null;
  }
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw < dayCount ? raw : null;
}

/** 与 PUT /api/trips/:id/members 一致的校验：字符串数组，trim 后过滤空项。 */
function normalizeMembers(raw) {
  if (!Array.isArray(raw) || raw.some((member) => typeof member !== 'string')) {
    return { error: 'members 必须是字符串数组' };
  }
  return { value: raw.map((member) => member.trim()).filter(Boolean) };
}

function parseTripBody(body, partial) {
  const out = {};
  if (!partial || body.title !== undefined) {
    out.title = str(body.title);
    if (!out.title) return { error: '请填写行程名称' };
  }
  if (!partial || body.destination !== undefined) {
    out.destination = str(body.destination);
    if (!out.destination) return { error: '请填写目的地' };
  }
  if (!partial || body.startDate !== undefined) {
    out.startDate = new Date(str(body.startDate));
    if (Number.isNaN(out.startDate.getTime())) return { error: '出发日期无效' };
  }
  if (!partial || body.endDate !== undefined) {
    out.endDate = new Date(str(body.endDate));
    if (Number.isNaN(out.endDate.getTime())) return { error: '返回日期无效' };
  }
  if (out.startDate && out.endDate && out.endDate < out.startDate) {
    return { error: '返回日期不能早于出发日期' };
  }
  if (body.note !== undefined) out.note = str(body.note);
  if (body.budget !== undefined) {
    if (body.budget === null) out.budget = null;
    else {
      const n = Number(body.budget);
      if (!Number.isFinite(n) || n <= 0) return { error: '预算需为大于 0 的数字' };
      out.budget = n;
    }
  }
  return { value: out };
}

function newTrip(userId, value) {
  return {
    id: crypto.randomUUID(),
    userId,
    title: value.title,
    destination: value.destination,
    startDate: value.startDate.toISOString().slice(0, 10),
    endDate: value.endDate.toISOString().slice(0, 10),
    note: value.note || '',
    budget: value.budget === undefined ? null : value.budget,
    activities: [],
    todos: [],
    packing: [],
    expenses: [],
    bookings: [],
    journal: [],
    members: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function listTrips(ctx) {
  const { scope } = ctx.query;
  let trips = db.listTrips(ctx.auth.sub);
  if (scope === 'upcoming' || scope === 'past') {
    const today = new Date().toISOString().slice(0, 10);
    trips = trips.filter((t) => (scope === 'upcoming' ? t.endDate >= today : t.endDate < today));
    trips.sort((a, b) => (scope === 'upcoming'
      ? a.startDate.localeCompare(b.startDate)
      : b.endDate.localeCompare(a.endDate)));
  }
  ctx.json(200, { trips });
}

function createTrip(ctx) {
  const body = ctx.body || {};
  const parsed = parseTripBody(body, false);
  if (parsed.error) return badRequest(ctx, parsed.error);
  // activities / members 是可选字段：不传时行为与旧版完全一致。
  const tripStartDate = parsed.value.startDate.toISOString().slice(0, 10);
  let activities = [];
  if (body.activities !== undefined) {
    const batch = normalizeActivityBatch(body.activities, { allowEmpty: true, tripStartDate });
    if (batch.error) return badRequest(ctx, batch.error);
    activities = batch.value;
  }
  let members = [];
  if (body.members !== undefined) {
    const checked = normalizeMembers(body.members);
    if (checked.error) return badRequest(ctx, checked.error);
    members = checked.value;
  }
  const trip = newTrip(ctx.auth.sub, parsed.value);
  trip.activities = activities.map(materializeActivity);
  trip.members = members;
  // 全部校验通过后才检查体积：超限时不写内存也不写库。
  if (tripTooLarge(ctx, trip, false)) return;
  db.insertTrip(trip);
  ctx.json(201, { trip });
}

function tripGuard(ctx) {
  const trip = db.getTrip(ctx.auth.sub, ctx.params.id);
  if (!trip) {
    ctx.json(404, { error: 'not_found', error_description: '行程不存在' });
    return null;
  }
  return trip;
}

function getTripRoute(ctx) {
  const trip = tripGuard(ctx);
  if (trip) ctx.json(200, { trip });
}

function updateTrip(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  if (tripTooLarge(ctx, trip)) return;
  const parsed = parseTripBody(ctx.body || {}, true);
  if (parsed.error) return badRequest(ctx, parsed.error);
  const start = parsed.value.startDate || new Date(trip.startDate);
  const end = parsed.value.endDate || new Date(trip.endDate);
  if (end < start) return badRequest(ctx, '返回日期不能早于出发日期');
  for (const key of ['startDate', 'endDate']) {
    if (parsed.value[key]) parsed.value[key] = parsed.value[key].toISOString().slice(0, 10);
  }
  const prevStartDate = trip.startDate;
  Object.assign(trip, parsed.value);
  if (parsed.value.startDate && parsed.value.startDate !== prevStartDate) {
    const offset = planning.dayOffset(prevStartDate, trip.startDate);
    if (offset !== 0) planning.shiftTransportDates(trip, offset);
  }
  planning.cleanDayActivityOrder(trip);
  trip.updatedAt = new Date().toISOString();
  db.saveTrip(trip);
  ctx.json(200, { trip });
}

function deleteTripRoute(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  db.deleteTrip(ctx.auth.sub, trip.id);
  ctx.json(200, { deleted: true });
}

function setBudget(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  if (tripTooLarge(ctx, trip)) return;
  const body = ctx.body || {};
  if (body.budget === null) {
    trip.budget = null;
  } else {
    const n = Number(body.budget);
    if (!Number.isFinite(n) || n <= 0) return badRequest(ctx, '预算需为大于 0 的数字');
    trip.budget = n;
  }
  trip.updatedAt = new Date().toISOString();
  db.saveTrip(trip);
  ctx.json(200, { trip });
}

// ---------- activities ----------

function addActivity(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  if (tripTooLarge(ctx, trip)) return;
  const parsed = normalizeActivityInput(ctx.body || {}, { tripStartDate: trip.startDate });
  if (parsed.error) return badRequest(ctx, parsed.error);
  const activity = materializeActivity(parsed.value);
  trip.activities.push(activity);
  trip.updatedAt = new Date().toISOString();
  db.saveTrip(trip);
  ctx.json(201, { activity });
}

/**
 * 批量追加安排：一次请求、一次 db.saveTrip() 事务。
 *
 * 先把请求体全部校验成规范化列表，再拼出完整候选行程做 4 MB 检查，任何一步失败都不改内存；
 * 通过后才把新安排拼进真实行程并只标记一次脏记录。
 */
function addActivitiesBatch(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  const batch = normalizeActivityBatch((ctx.body || {}).activities, { tripStartDate: trip.startDate });
  if (batch.error) return badRequest(ctx, batch.error);
  const created = batch.value.map(materializeActivity);
  const candidate = {
    ...trip,
    activities: [...trip.activities, ...created],
    updatedAt: new Date().toISOString(),
  };
  if (tripTooLarge(ctx, candidate, false)) return;
  trip.activities = candidate.activities;
  trip.updatedAt = candidate.updatedAt;
  db.saveTrip(trip);
  ctx.json(201, { activities: created, trip });
}

function findItem(list, id) {
  return list.find((x) => x.id === id) || null;
}

function updateActivity(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  const index = trip.activities.findIndex((a) => a.id === ctx.params.activityId);
  if (index < 0) return ctx.json(404, { error: 'not_found', error_description: '安排不存在' });
  const existing = trip.activities[index];
  const patched = planning.applyActivityPatch(existing, ctx.body || {}, { tripStartDate: trip.startDate });
  if (patched.error) return badRequest(ctx, patched.error);
  const nextActivity = patched.value;
  const candidate = structuredClone(trip);
  candidate.activities[index] = nextActivity;
  if (nextActivity.dayIndex !== existing.dayIndex && candidate.dayActivityOrder) {
    const oldKey = String(existing.dayIndex);
    const newKey = String(nextActivity.dayIndex);
    if (Array.isArray(candidate.dayActivityOrder[oldKey])) {
      candidate.dayActivityOrder[oldKey] = candidate.dayActivityOrder[oldKey].filter((id) => id !== existing.id);
    }
    const targetOrder = Array.isArray(candidate.dayActivityOrder[newKey]) ? candidate.dayActivityOrder[newKey] : [];
    if (!targetOrder.includes(existing.id)) candidate.dayActivityOrder[newKey] = [...targetOrder, existing.id];
  }
  planning.cleanDayActivityOrder(candidate);
  candidate.updatedAt = new Date().toISOString();
  if (tripTooLarge(ctx, candidate, false)) return;
  trip.activities = candidate.activities;
  if (candidate.dayActivityOrder) trip.dayActivityOrder = candidate.dayActivityOrder;
  else delete trip.dayActivityOrder;
  trip.updatedAt = candidate.updatedAt;
  db.saveTrip(trip);
  ctx.json(200, { activity: nextActivity });
}

function deleteActivity(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  trip.activities = trip.activities.filter((a) => a.id !== ctx.params.activityId);
  planning.cleanDayActivityOrder(trip);
  trip.updatedAt = new Date().toISOString();
  db.saveTrip(trip);
  ctx.json(200, { deleted: true });
}

function setDayOrder(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  const dayCount = planning.tripDayCount(trip);
  const dayIndex = parseStrictDayIndex(ctx.params.dayIndex, dayCount);
  if (dayIndex === null) return badRequest(ctx, 'dayIndex 无效');
  const ids = (ctx.body || {}).activityIds;
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string')) {
    return badRequest(ctx, 'activityIds 必须是字符串数组');
  }
  const candidate = structuredClone(trip);
  candidate.dayActivityOrder = { ...(candidate.dayActivityOrder || {}), [String(dayIndex)]: ids };
  planning.cleanDayActivityOrder(candidate);
  candidate.updatedAt = new Date().toISOString();
  if (tripTooLarge(ctx, candidate, false)) return;
  if (candidate.dayActivityOrder) trip.dayActivityOrder = candidate.dayActivityOrder;
  else delete trip.dayActivityOrder;
  trip.updatedAt = candidate.updatedAt;
  db.saveTrip(trip);
  ctx.json(200, { trip });
}

function swapDaysRoute(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  const dayCount = planning.tripDayCount(trip);
  const body = ctx.body || {};
  const dayA = parseStrictDayIndex(body.dayA, dayCount);
  if (dayA === null || typeof body.dayA !== 'number') return badRequest(ctx, 'dayA 无效');
  const dayB = parseStrictDayIndex(body.dayB, dayCount);
  if (dayB === null || typeof body.dayB !== 'number' || dayB === dayA) return badRequest(ctx, 'dayB 无效');
  const candidate = structuredClone(trip);
  planning.swapTripDays(candidate, dayA, dayB);
  candidate.updatedAt = new Date().toISOString();
  if (tripTooLarge(ctx, candidate, false)) return;
  trip.activities = candidate.activities;
  if (candidate.dayActivityOrder) trip.dayActivityOrder = candidate.dayActivityOrder;
  else delete trip.dayActivityOrder;
  trip.updatedAt = candidate.updatedAt;
  db.saveTrip(trip);
  ctx.json(200, { trip });
}

// ---------- todos ----------

function addTodo(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  if (tripTooLarge(ctx, trip)) return;
  const title = str((ctx.body || {}).title);
  if (!title) return badRequest(ctx, '请填写待办内容');
  const todo = { id: crypto.randomUUID(), title, done: false };
  trip.todos.push(todo);
  trip.updatedAt = new Date().toISOString();
  db.saveTrip(trip);
  ctx.json(201, { todo });
}

function updateTodo(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  if (tripTooLarge(ctx, trip)) return;
  const todo = findItem(trip.todos, ctx.params.todoId);
  if (!todo) return ctx.json(404, { error: 'not_found', error_description: '待办不存在' });
  const body = ctx.body || {};
  if (body.title !== undefined && str(body.title)) todo.title = str(body.title);
  if (body.done !== undefined) todo.done = Boolean(body.done);
  trip.updatedAt = new Date().toISOString();
  db.saveTrip(trip);
  ctx.json(200, { todo });
}

function deleteTodo(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  trip.todos = trip.todos.filter((t) => t.id !== ctx.params.todoId);
  trip.updatedAt = new Date().toISOString();
  db.saveTrip(trip);
  ctx.json(200, { deleted: true });
}

// ---------- packing ----------

function addPacking(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  if (tripTooLarge(ctx, trip)) return;
  const name = str((ctx.body || {}).name);
  if (!name) return badRequest(ctx, '请填写行李名称');
  if (trip.packing.some((p) => p.name === name)) {
    return ctx.json(409, { error: 'duplicate', error_description: '该行李已存在' });
  }
  const item = { id: crypto.randomUUID(), name, done: false };
  trip.packing.push(item);
  trip.updatedAt = new Date().toISOString();
  db.saveTrip(trip);
  ctx.json(201, { item });
}

function fillPackingTemplate(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  const candidate = { ...trip, packing: [...trip.packing], updatedAt: new Date().toISOString() };
  const existing = new Set(trip.packing.map((p) => p.name));
  for (const name of PACKING_TEMPLATE) {
    if (!existing.has(name)) candidate.packing.push({ id: crypto.randomUUID(), name, done: false });
  }
  if (tripTooLarge(ctx, candidate, false)) return;
  trip.packing = candidate.packing;
  trip.updatedAt = candidate.updatedAt;
  db.saveTrip(trip);
  ctx.json(200, { trip });
}

function updatePacking(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  if (tripTooLarge(ctx, trip)) return;
  const item = findItem(trip.packing, ctx.params.itemId);
  if (!item) return ctx.json(404, { error: 'not_found', error_description: '行李不存在' });
  const body = ctx.body || {};
  if (body.name !== undefined && str(body.name)) item.name = str(body.name);
  if (body.done !== undefined) item.done = Boolean(body.done);
  trip.updatedAt = new Date().toISOString();
  db.saveTrip(trip);
  ctx.json(200, { item });
}

function deletePacking(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  trip.packing = trip.packing.filter((p) => p.id !== ctx.params.itemId);
  trip.updatedAt = new Date().toISOString();
  db.saveTrip(trip);
  ctx.json(200, { deleted: true });
}

// ---------- expenses ----------

const EXPENSE_CURRENCY_RE = /^[A-Z]{1,8}$/;
const OUTBOUND_URL_RE = /^https?:\/\//i;

function normalizeExpenseFields(body, { partial = false } = {}) {
  const out = {};
  if (!partial || body.title !== undefined) {
    const title = str(body.title);
    if (!title) return { error: '请填写花费项目' };
    if (title.length > 80) return { error: '花费项目不能超过 80 个字' };
    out.title = title;
  }
  if (!partial || body.amount !== undefined) {
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0) return { error: '金额需为大于 0 的数字' };
    out.amount = amount;
  }
  if (!partial || body.category !== undefined) {
    const category = str(body.category) || 'other';
    if (!EXPENSE_CATEGORIES.includes(category)) return { error: '花费分类无效' };
    out.category = category;
  }
  if (body.payer !== undefined) {
    if (body.payer === null || body.payer === '') {
      out.payer = null;
    } else if (typeof body.payer !== 'string') {
      return { error: '付款人格式无效' };
    } else {
      const payer = body.payer.trim();
      if (payer.length > 40) return { error: '付款人名称不能超过 40 个字' };
      out.payer = payer || null;
    }
  }
  if (body.participants !== undefined) {
    if (body.participants === null) {
      out.participants = null;
    } else if (!Array.isArray(body.participants) || body.participants.some((p) => typeof p !== 'string')) {
      return { error: '参与分摊成员必须是字符串数组' };
    } else {
      const seen = new Set();
      const cleaned = [];
      for (const raw of body.participants) {
        const name = raw.trim();
        if (!name) continue;
        if (name.length > 40) return { error: '参与成员名称不能超过 40 个字' };
        if (!seen.has(name)) {
          seen.add(name);
          cleaned.push(name);
        }
      }
      out.participants = cleaned.length ? cleaned : null;
    }
  }
  if (body.currency !== undefined) {
    if (body.currency === null || body.currency === '') {
      out.currency = null;
    } else if (typeof body.currency !== 'string') {
      return { error: '币种格式无效' };
    } else {
      const cur = body.currency.trim().toUpperCase();
      if (!cur) out.currency = null;
      else if (!EXPENSE_CURRENCY_RE.test(cur)) return { error: '币种需为 1–8 位大写字母代码' };
      else out.currency = cur;
    }
  }
  return { value: out };
}

function addExpense(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  if (tripTooLarge(ctx, trip)) return;
  const parsed = normalizeExpenseFields(ctx.body || {}, { partial: false });
  if (parsed.error) return badRequest(ctx, parsed.error);
  const v = parsed.value;
  const expense = { id: crypto.randomUUID(), title: v.title, amount: v.amount, category: v.category };
  if (v.payer) expense.payer = v.payer;
  if (v.participants) expense.participants = v.participants;
  if (v.currency) expense.currency = v.currency;
  trip.expenses.push(expense);
  trip.updatedAt = new Date().toISOString();
  db.saveTrip(trip);
  ctx.json(201, { expense });
}

function updateExpense(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  if (tripTooLarge(ctx, trip)) return;
  const expense = findItem(trip.expenses, ctx.params.expenseId);
  if (!expense) return ctx.json(404, { error: 'not_found', error_description: '花费记录不存在' });
  const parsed = normalizeExpenseFields(ctx.body || {}, { partial: true });
  if (parsed.error) return badRequest(ctx, parsed.error);
  const v = parsed.value;
  if (v.title !== undefined) expense.title = v.title;
  if (v.amount !== undefined) expense.amount = v.amount;
  if (v.category !== undefined) expense.category = v.category;
  for (const key of ['payer', 'participants', 'currency']) {
    if (v[key] !== undefined) {
      if (v[key] === null) delete expense[key];
      else expense[key] = v[key];
    }
  }
  trip.updatedAt = new Date().toISOString();
  db.saveTrip(trip);
  ctx.json(200, { expense });
}

function deleteExpense(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  trip.expenses = trip.expenses.filter((e) => e.id !== ctx.params.expenseId);
  trip.updatedAt = new Date().toISOString();
  db.saveTrip(trip);
  ctx.json(200, { deleted: true });
}

// ---------- bookings ----------

function addBooking(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  if (tripTooLarge(ctx, trip)) return;
  const body = ctx.body || {};
  const title = str(body.title);
  const type = str(body.type) || 'other';
  if (!title) return badRequest(ctx, '请填写预订标题');
  if (!BOOKING_TYPES.includes(type)) return badRequest(ctx, '预订类型无效');
  const start = body.start ? new Date(body.start) : null;
  const end = body.end ? new Date(body.end) : null;
  if (start && Number.isNaN(start.getTime())) return badRequest(ctx, '开始日期无效');
  if (end && Number.isNaN(end.getTime())) return badRequest(ctx, '结束日期无效');
  const booking = {
    id: crypto.randomUUID(),
    type,
    title,
    provider: str(body.provider) || null,
    confirmationNo: str(body.confirmationNo) || null,
    start: start ? start.toISOString() : null,
    end: end ? end.toISOString() : null,
    note: str(body.note) || null,
  };
  if (body.priceCents !== undefined && body.priceCents !== null && body.priceCents !== '') {
    const cents = Number(body.priceCents);
    if (!Number.isInteger(cents) || cents < 0) return badRequest(ctx, '参考价格无效');
    booking.priceCents = cents;
  }
  if (body.currency !== undefined && body.currency !== null && body.currency !== '') {
    const cur = str(body.currency).toUpperCase();
    if (!EXPENSE_CURRENCY_RE.test(cur)) return badRequest(ctx, '币种无效');
    booking.currency = cur;
  }
  if (str(body.sourceProvider)) booking.sourceProvider = str(body.sourceProvider).slice(0, 40);
  if (str(body.hotelId)) booking.hotelId = str(body.hotelId).slice(0, 128);
  if (str(body.outboundUrl)) {
    const url = str(body.outboundUrl);
    if (!OUTBOUND_URL_RE.test(url) || url.length > 1000) return badRequest(ctx, '外链地址无效');
    booking.outboundUrl = url;
  }
  trip.bookings.push(booking);
  trip.bookings.sort((a, b) => String(a.start || '9999').localeCompare(String(b.start || '9999')));
  trip.updatedAt = new Date().toISOString();
  db.saveTrip(trip);
  ctx.json(201, { booking });
}

function deleteBooking(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  trip.bookings = trip.bookings.filter((b) => b.id !== ctx.params.bookingId);
  trip.updatedAt = new Date().toISOString();
  db.saveTrip(trip);
  ctx.json(200, { deleted: true });
}

// ---------- prep (行前准备) ----------

function addPrep(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  if (tripTooLarge(ctx, trip)) return;
  const title = str((ctx.body || {}).title);
  if (!title) return badRequest(ctx, '请填写行前准备内容');
  if (title.length > 100) return badRequest(ctx, '行前准备内容不能超过 100 个字');
  if (!Array.isArray(trip.prep)) trip.prep = [];
  const item = { id: crypto.randomUUID(), title, done: false };
  trip.prep.push(item);
  trip.updatedAt = new Date().toISOString();
  db.saveTrip(trip);
  ctx.json(201, { item });
}

function updatePrep(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  if (tripTooLarge(ctx, trip)) return;
  const list = Array.isArray(trip.prep) ? trip.prep : [];
  const item = findItem(list, ctx.params.prepId);
  if (!item) return ctx.json(404, { error: 'not_found', error_description: '行前准备项不存在' });
  const body = ctx.body || {};
  if (body.title !== undefined && str(body.title)) item.title = str(body.title).slice(0, 100);
  if (body.done !== undefined) item.done = Boolean(body.done);
  trip.updatedAt = new Date().toISOString();
  db.saveTrip(trip);
  ctx.json(200, { item });
}

function deletePrep(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  if (Array.isArray(trip.prep)) {
    trip.prep = trip.prep.filter((p) => p.id !== ctx.params.prepId);
  }
  trip.updatedAt = new Date().toISOString();
  db.saveTrip(trip);
  ctx.json(200, { deleted: true });
}

// ---------- documents (出行文档元数据) ----------

const DOC_CATEGORIES = ['passport', 'visa', 'insurance', 'ticket', 'hotel', 'other'];

function addDocument(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  if (tripTooLarge(ctx, trip)) return;
  const body = ctx.body || {};
  const title = str(body.title);
  if (!title) return badRequest(ctx, '请填写文档名称');
  if (title.length > 80) return badRequest(ctx, '文档名称不能超过 80 个字');
  const category = str(body.category) || 'other';
  if (!DOC_CATEGORIES.includes(category)) return badRequest(ctx, '文档分类无效');
  if (!Array.isArray(trip.documents)) trip.documents = [];
  const doc = {
    id: crypto.randomUUID(),
    title,
    category,
    docNo: str(body.docNo).slice(0, 80) || null,
    note: str(body.note).slice(0, 200) || null,
    createdAt: new Date().toISOString(),
  };
  trip.documents.push(doc);
  trip.updatedAt = new Date().toISOString();
  db.saveTrip(trip);
  ctx.json(201, { document: doc });
}

function deleteDocument(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  if (Array.isArray(trip.documents)) {
    trip.documents = trip.documents.filter((d) => d.id !== ctx.params.docId);
  }
  trip.updatedAt = new Date().toISOString();
  db.saveTrip(trip);
  ctx.json(200, { deleted: true });
}

// ---------- journal ----------

function addJournal(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  if (tripTooLarge(ctx, trip)) return;
  const body = ctx.body || {};
  const text = str(body.text);
  const dayIndex = Number(body.dayIndex);
  const mood = str(body.mood) || 'happy';
  if (!text) return badRequest(ctx, '日记内容不能为空');
  if (!Number.isInteger(dayIndex) || dayIndex < 0) return badRequest(ctx, 'dayIndex 无效');
  if (!MOODS.includes(mood)) return badRequest(ctx, 'mood 无效');
  const entry = {
    id: crypto.randomUUID(),
    dayIndex,
    title: str(body.title) || null,
    text,
    mood,
    createdAt: new Date().toISOString(),
  };
  trip.journal.push(entry);
  trip.updatedAt = new Date().toISOString();
  db.saveTrip(trip);
  ctx.json(201, { entry });
}

function deleteJournal(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  trip.journal = trip.journal.filter((j) => j.id !== ctx.params.entryId);
  trip.updatedAt = new Date().toISOString();
  db.saveTrip(trip);
  ctx.json(200, { deleted: true });
}

// ---------- members ----------

function setMembers(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  if (tripTooLarge(ctx, trip)) return;
  const members = (ctx.body || {}).members;
  const parsed = normalizeMembers(members);
  if (parsed.error) return badRequest(ctx, parsed.error);
  trip.members = parsed.value;
  trip.updatedAt = new Date().toISOString();
  db.saveTrip(trip);
  ctx.json(200, { trip });
}

function registerRoutes(router) {
  const guard = auth.requireAuth;
  router.get('/api/trips', guard(listTrips));
  router.post('/api/trips', guard(createTrip));
  router.get('/api/trips/:id', guard(getTripRoute));
  router.put('/api/trips/:id', guard(updateTrip));
  router.delete('/api/trips/:id', guard(deleteTripRoute));
  router.put('/api/trips/:id/budget', guard(setBudget));
  router.post('/api/trips/:id/activities', guard(addActivity));
  router.post('/api/trips/:id/activities/batch', guard(addActivitiesBatch));
  router.put('/api/trips/:id/activities/:activityId', guard(updateActivity));
  router.delete('/api/trips/:id/activities/:activityId', guard(deleteActivity));
  router.put('/api/trips/:id/days/:dayIndex/order', guard(setDayOrder));
  router.post('/api/trips/:id/days/swap', guard(swapDaysRoute));
  router.post('/api/trips/:id/todos', guard(addTodo));
  router.put('/api/trips/:id/todos/:todoId', guard(updateTodo));
  router.delete('/api/trips/:id/todos/:todoId', guard(deleteTodo));
  router.post('/api/trips/:id/packing', guard(addPacking));
  router.post('/api/trips/:id/packing/template', guard(fillPackingTemplate));
  router.put('/api/trips/:id/packing/:itemId', guard(updatePacking));
  router.delete('/api/trips/:id/packing/:itemId', guard(deletePacking));
  router.post('/api/trips/:id/expenses', guard(addExpense));
  router.put('/api/trips/:id/expenses/:expenseId', guard(updateExpense));
  router.delete('/api/trips/:id/expenses/:expenseId', guard(deleteExpense));
  router.post('/api/trips/:id/bookings', guard(addBooking));
  router.delete('/api/trips/:id/bookings/:bookingId', guard(deleteBooking));
  router.post('/api/trips/:id/prep', guard(addPrep));
  router.put('/api/trips/:id/prep/:prepId', guard(updatePrep));
  router.delete('/api/trips/:id/prep/:prepId', guard(deletePrep));
  router.post('/api/trips/:id/documents', guard(addDocument));
  router.delete('/api/trips/:id/documents/:docId', guard(deleteDocument));
  router.post('/api/trips/:id/journal', guard(addJournal));
  router.delete('/api/trips/:id/journal/:entryId', guard(deleteJournal));
  router.put('/api/trips/:id/members', guard(setMembers));
}

// C2 管理端复用同一套行程校验与初始化（父 design §6 POST /api/admin/trips）。
module.exports = { registerRoutes, parseTripBody, newTrip, normalizeActivityInput, normalizeExpenseFields };
