import { ACT_TYPES, LOC_TAGS, TYPE } from './constants.js';
import { addDays, diffDays, localToday, statusOf, tripDays } from './format.js';
import { S } from './store.js';

/** 按天计算复用 assets/planning.js，与服务端、演示后端使用同一份规则。 */
const P = window.TW_PLANNING;

export const planningActTypes = () => [...new Set([...P.ACTIVITY_TYPES, ...ACT_TYPES])].filter((k) => TYPE[k]);
export const locLabel = (tag) => (tag ? P.LOCATION_TAG_LABELS[tag] || LOC_TAGS[tag] || tag : '');
export const conflictsForDay = (trip, day) => (day === 'out' ? [] : P.conflictsForDay(trip, day));
export const cleanOrder = (trip) => P.cleanDayActivityOrder(trip);

export function transportForDay(trip, a, day) {
  const on = Number.isInteger(day) ? day : a.dayIndex;
  const text = P.formatTransportForDay(trip, a, on);
  if (text) return text;
  // 日期范围外的安排没有对应的行程日，直接按出发、到达时间显示。
  const from = a.departureDate ? diffDays(trip.startDate, a.departureDate) : a.dayIndex;
  const to = a.arrivalDate ? diffDays(trip.startDate, a.arrivalDate) : from;
  const at = (time, i) => (time ? (i !== on ? '第 ' + (i + 1) + ' 天 ' : '') + time : '');
  const dep = at(a.departureTime, from);
  const arr = at(a.arrivalTime, to);
  if (dep && arr) return dep + ' – ' + arr;
  return dep ? dep + ' 出发' : arr ? arr + ' 到达' : '';
}

/** 到达日期早于出发日期的旧数据按反向路线显示。 */
export function endpoints(a) {
  const from = String(a.fromLocation || '').trim();
  const to = String(a.toLocation || '').trim();
  return a.departureDate && a.arrivalDate && a.arrivalDate < a.departureDate ? { from: to, to: from } : { from, to };
}
export function savedPlaces(trip) {
  const names = P.savedPlaceNames(trip).map((x) => String(x || '').trim());
  return [...new Set([String(trip.destination || '').trim(), ...names].filter(Boolean))];
}

const byTime = (a, b) => {
  const x = String(a.time || '99:99');
  const y = String(b.time || '99:99');
  return x === y ? 0 : x.localeCompare(y);
};
export function actsForDay(trip, day) {
  if (day === 'out') return trip.activities.filter((a) => a.dayIndex >= tripDays(trip)).sort(byTime);
  return P.activitiesForDay(trip, day, { includeOwned: true });
}
export function currentDay(trip) {
  const days = tripDays(trip);
  if (S.day === 'out') return trip.activities.some((a) => a.dayIndex >= days) ? 'out' : 0;
  if (S.day == null) {
    const s = statusOf(trip);
    return s.k === 'ongoing' ? Math.min(days - 1, s.n - 1) : 0;
  }
  return Math.min(Math.max(0, S.day), days - 1);
}
export const dayDate = (day) => (S.trip && typeof day === 'number' && day >= 0 ? addDays(S.trip.startDate, day) : localToday());
