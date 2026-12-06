'use strict';

/**
 * 域记录 ↔ 数据表行的纯映射。两种方言共用：适配器只负责占位符与事务。
 *
 * changeSet 形状（db.flush() 组装）：
 *   { users: {set:[record], del:[id]}, trips: {...}, favorites: {set:[{userId,ids}], del:[userId]},
 *     destinations: {set:[record], del:[id]}, settings: {set:[{name,value}], del:[name]},
 *     events: {set:[record], del:[id]}, revoked: {set:[{jti,exp}], del:[jti]} }
 */

const TABLES = {
  users: { table: 'tw_users', columns: ['id', 'account', 'doc', 'updated_at'], key: 'id' },
  trips: { table: 'tw_trips', columns: ['id', 'user_id', 'doc', 'updated_at'], key: 'id' },
  favorites: { table: 'tw_favorites', columns: ['user_id', 'doc'], key: 'user_id' },
  destinations: { table: 'tw_destinations', columns: ['id', 'doc'], key: 'id' },
  settings: { table: 'tw_settings', columns: ['name', 'doc'], key: 'name' },
  events: { table: 'tw_events', columns: ['id', 'at', 'doc'], key: 'id' },
  revoked: { table: 'tw_revoked_tokens', columns: ['jti', 'expires_at'], key: 'jti' },
};

function epoch(value) {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : Date.now();
}

const json = (value) => JSON.stringify(value);

const ROWS = {
  users: (user) => [user.id, String(user.account), json(user), epoch(user.updatedAt)],
  trips: (trip) => [trip.id, trip.userId, json(trip), epoch(trip.updatedAt)],
  favorites: (entry) => [entry.userId, json(entry.ids || [])],
  destinations: (destination) => [destination.id, json(destination)],
  settings: (entry) => [entry.name, json(entry.value)],
  events: (event) => [event.id, String(event.at || ''), json(event)],
  revoked: (entry) => [entry.jti, Math.floor(Number(entry.exp) || 0)],
};

function rowOf(collection, record) {
  return ROWS[collection](record);
}

module.exports = { TABLES, rowOf, epoch, json };
