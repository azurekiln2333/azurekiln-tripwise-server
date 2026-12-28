import { PHOTOS, PLACES } from './constants.js';

/** 日期、金额与文字的纯函数；日期字符串一律是 YYYY-MM-DD，按 UTC 计算避免跨时区偏一天。 */
export const pad = (n) => String(n).padStart(2, '0');
export const money = (n) => '¥' + Number(n || 0).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
export const sum = (list, pick) => list.reduce((total, x) => total + (Number(pick(x)) || 0), 0);
export const initial = (s) => String(s || '?').trim().charAt(0).toUpperCase() || '?';
export const hue = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
export function localToday() {
  const d = new Date();
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
export function addDays(date, n) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const diffDays = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
export const validDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));
export const validDateTime = (s) => !Number.isNaN(new Date(s).getTime());
export function monthDay(date) { const p = date.split('-'); return Number(p[1]) + '月' + Number(p[2]) + '日'; }
export const weekday = (date) => WEEKDAYS[new Date(date + 'T00:00:00Z').getUTCDay()];
export const dotDate = (date) => date.slice(5).replace('-', '.');
export function dateRange(a, b) {
  const prefix = a.slice(0, 4) !== String(new Date().getFullYear()) ? a.slice(0, 4) + '年' : '';
  if (a === b) return prefix + monthDay(a);
  return prefix + monthDay(a) + ' – ' + (b.slice(0, 4) !== a.slice(0, 4) ? b.slice(0, 4) + '年' : '') + monthDay(b);
}
export function dateTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

export const tripDays = (trip) => Math.max(1, diffDays(trip.startDate, trip.endDate) + 1);
export function statusOf(trip) {
  const today = localToday();
  if (today < trip.startDate) return { k: 'upcoming', n: diffDays(today, trip.startDate) };
  if (today > trip.endDate) return { k: 'past', n: diffDays(trip.endDate, today) };
  return { k: 'ongoing', n: diffDays(trip.startDate, today) + 1 };
}

export function placeOf(text) {
  const t = String(text || '').toLowerCase();
  return Object.keys(PLACES).find((id) => PLACES[id].some((k) => t.includes(k))) || null;
}
export const photoOf = (text) => PHOTOS[placeOf(text)] || null;
export const background = (photo) => (photo ? { backgroundImage: `url('${photo.src}')` } : null);
export const progress = (value) => ({ '--p': Math.min(1, value || 0).toFixed(3) });

export function guessType(title) {
  if (/市场|夜市|小吃|火锅|串串|晚餐|午餐|咖啡|茶社|烹饪|早市|汤豆腐/.test(title)) return 'food';
  if (/自驾|高铁|机场|航班|码头/.test(title)) return 'transport';
  if (/手工艺|购物|市集/.test(title)) return 'shopping';
  if (/温泉|按摩|日落|夜景|发呆|自由/.test(title)) return 'free';
  if (/入住|酒店|民宿|客栈/.test(title)) return 'hotel';
  return 'sightseeing';
}
export function parseMembers(text) {
  return [...new Set(String(text || '').split(/[、,，\s]+/).map((s) => s.trim()).filter(Boolean))];
}
