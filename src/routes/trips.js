'use strict';

const crypto = require('crypto');
const db = require('../db');
const auth = require('../auth');

/**
 * 行程全套接口(均需 Bearer 认证,数据按用户隔离):
 *  GET    /api/trips                                  行程列表(?scope=upcoming|past)
 *  POST   /api/trips                                  新建
 *  GET    /api/trips/:id                              详情
 *  PUT    /api/trips/:id                              编辑(含 budget)
 *  DELETE /api/trips/:id                              删除
 *  PUT    /api/trips/:id/budget                       设置预算 {budget: number|null}
 *  POST   /api/trips/:id/activities                   {dayIndex,title,time?}
 *  PUT    /api/trips/:id/activities/:activityId       {title?,time?,done?}
 *  DELETE /api/trips/:id/activities/:activityId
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
const ACTIVITY_TYPES = ['sightseeing', 'transport', 'food', 'hotel', 'shopping', 'free'];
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
  const parsed = parseTripBody(ctx.body || {}, false);
  if (parsed.error) return badRequest(ctx, parsed.error);
  const trip = newTrip(ctx.auth.sub, parsed.value);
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
  Object.assign(trip, parsed.value);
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
  const body = ctx.body || {};
  const dayIndex = Number(body.dayIndex);
  const title = str(body.title);
  const time = str(body.time);
  const type = str(body.type) || 'sightseeing';
  const note = str(body.note);
  if (!Number.isInteger(dayIndex) || dayIndex < 0) return badRequest(ctx, 'dayIndex 无效');
  if (!title) return badRequest(ctx, '请填写安排内容');
  if (!ACTIVITY_TYPES.includes(type)) return badRequest(ctx, '安排类型无效');
  const activity = {
    id: crypto.randomUUID(),
    dayIndex,
    title,
    time: time || null,
    type,
    note: note || null,
    done: false,
  };
  trip.activities.push(activity);
  trip.updatedAt = new Date().toISOString();
  db.saveTrip(trip);
  ctx.json(201, { activity });
}

function findItem(list, id) {
  return list.find((x) => x.id === id) || null;
}

function updateActivity(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  if (tripTooLarge(ctx, trip)) return;
  const activity = findItem(trip.activities, ctx.params.activityId);
  if (!activity) return ctx.json(404, { error: 'not_found', error_description: '安排不存在' });
  const body = ctx.body || {};
  if (body.title !== undefined && str(body.title)) activity.title = str(body.title);
  if (body.time !== undefined) activity.time = str(body.time) || null;
  if (body.done !== undefined) activity.done = Boolean(body.done);
  trip.updatedAt = new Date().toISOString();
  db.saveTrip(trip);
  ctx.json(200, { activity });
}

function deleteActivity(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  trip.activities = trip.activities.filter((a) => a.id !== ctx.params.activityId);
  trip.updatedAt = new Date().toISOString();
  db.saveTrip(trip);
  ctx.json(200, { deleted: true });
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

function addExpense(ctx) {
  const trip = tripGuard(ctx);
  if (!trip) return;
  if (tripTooLarge(ctx, trip)) return;
  const body = ctx.body || {};
  const title = str(body.title);
  const amount = Number(body.amount);
  const category = str(body.category) || 'other';
  if (!title) return badRequest(ctx, '请填写花费项目');
  if (!Number.isFinite(amount) || amount <= 0) return badRequest(ctx, '金额需为大于 0 的数字');
  if (!EXPENSE_CATEGORIES.includes(category)) return badRequest(ctx, '花费分类无效');
  const expense = { id: crypto.randomUUID(), title, amount, category };
  trip.expenses.push(expense);
  trip.updatedAt = new Date().toISOString();
  db.saveTrip(trip);
  ctx.json(201, { expense });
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
  if (!Array.isArray(members) || members.some((m) => typeof m !== 'string')) {
    return badRequest(ctx, 'members 必须是字符串数组');
  }
  trip.members = members.map((m) => m.trim()).filter(Boolean);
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
  router.put('/api/trips/:id/activities/:activityId', guard(updateActivity));
  router.delete('/api/trips/:id/activities/:activityId', guard(deleteActivity));
  router.post('/api/trips/:id/todos', guard(addTodo));
  router.put('/api/trips/:id/todos/:todoId', guard(updateTodo));
  router.delete('/api/trips/:id/todos/:todoId', guard(deleteTodo));
  router.post('/api/trips/:id/packing', guard(addPacking));
  router.post('/api/trips/:id/packing/template', guard(fillPackingTemplate));
  router.put('/api/trips/:id/packing/:itemId', guard(updatePacking));
  router.delete('/api/trips/:id/packing/:itemId', guard(deletePacking));
  router.post('/api/trips/:id/expenses', guard(addExpense));
  router.delete('/api/trips/:id/expenses/:expenseId', guard(deleteExpense));
  router.post('/api/trips/:id/bookings', guard(addBooking));
  router.delete('/api/trips/:id/bookings/:bookingId', guard(deleteBooking));
  router.post('/api/trips/:id/journal', guard(addJournal));
  router.delete('/api/trips/:id/journal/:entryId', guard(deleteJournal));
  router.put('/api/trips/:id/members', guard(setMembers));
}

// C2 管理端复用同一套行程校验与初始化（父 design §6 POST /api/admin/trips）。
module.exports = { registerRoutes, parseTripBody, newTrip };
