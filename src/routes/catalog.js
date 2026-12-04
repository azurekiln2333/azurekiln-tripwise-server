'use strict';

const db = require('../db');
const auth = require('../auth');

/**
 * 收藏与目的地目录:
 *  GET    /api/favorites                 收藏目的地 id 列表
 *  PUT    /api/favorites                 全量覆盖 {ids: [...]}
 *  POST   /api/favorites/:destinationId  收藏
 *  DELETE /api/favorites/:destinationId  取消收藏
 *  GET    /api/destinations              目的地目录(公开)
 *  GET    /api/destinations/:id          目录详情(公开)
 *  GET    /api/stats                     当前用户统计(行程/足迹/待办/收藏)
 */

function listFavorites(ctx) {
  ctx.json(200, { ids: db.listFavorites(ctx.auth.sub) });
}

function putFavorites(ctx) {
  const ids = (ctx.body || {}).ids;
  if (!Array.isArray(ids) || ids.some((x) => typeof x !== 'string')) {
    return ctx.json(400, { error: 'invalid_request', error_description: 'ids 必须是字符串数组' });
  }
  if (ids.some((id) => !publishedDestination(id))) {
    return ctx.json(404, { error: 'not_found', error_description: '目的地不存在' });
  }
  ctx.json(200, { ids: db.setFavorites(ctx.auth.sub, ids) });
}

function addFavorite(ctx) {
  const id = ctx.params.destinationId;
  if (!publishedDestination(id)) {
    return ctx.json(404, { error: 'not_found', error_description: '目的地不存在' });
  }
  const current = db.listFavorites(ctx.auth.sub);
  if (!current.includes(id)) current.push(id);
  ctx.json(200, { ids: db.setFavorites(ctx.auth.sub, current) });
}

function removeFavorite(ctx) {
  const current = db.listFavorites(ctx.auth.sub).filter((x) => x !== ctx.params.destinationId);
  ctx.json(200, { ids: db.setFavorites(ctx.auth.sub, current) });
}

function publishedDestination(id) {
  const destination = db.findDestination(id);
  return destination && destination.published !== false ? destination : null;
}

function listDestinations(ctx) {
  ctx.json(200, { destinations: db.listDestinations() });
}

function getDestination(ctx) {
  const dest = publishedDestination(ctx.params.id);
  if (!dest) return ctx.json(404, { error: 'not_found', error_description: '目的地不存在' });
  ctx.json(200, { destination: dest });
}

function stats(ctx) {
  const trips = db.listTrips(ctx.auth.sub);
  const today = new Date().toISOString().slice(0, 10);
  const past = trips.filter((t) => t.endDate < today);
  const days = past.reduce((sum, t) => {
    const start = new Date(t.startDate);
    const end = new Date(t.endDate);
    return sum + (Math.round((end - start) / 86400000) + 1);
  }, 0);
  ctx.json(200, {
    stats: {
      trips: trips.length,
      visitedDestinations: new Set(trips.map((t) => t.destination)).size,
      openTodos: trips.reduce(
        (sum, t) => sum + t.todos.filter((x) => !x.done).length, 0),
      favorites: db.listFavorites(ctx.auth.sub).length,
      traveledDays: days,
      totalSpent: trips.reduce(
        (sum, t) => sum + t.expenses.reduce((s, e) => s + e.amount, 0), 0),
    },
  });
}

function registerRoutes(router) {
  router.get('/api/favorites', auth.requireAuth(listFavorites));
  router.put('/api/favorites', auth.requireAuth(putFavorites));
  router.post('/api/favorites/:destinationId', auth.requireAuth(addFavorite));
  router.delete('/api/favorites/:destinationId', auth.requireAuth(removeFavorite));
  router.get('/api/destinations', listDestinations);
  router.get('/api/destinations/:id', getDestination);
  router.get('/api/stats', auth.requireAuth(stats));
}

module.exports = { registerRoutes };
