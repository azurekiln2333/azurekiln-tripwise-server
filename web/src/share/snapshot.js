/** 分享链接只携带用户选中的公开内容，绝不把整个行程对象或登录信息写进地址。 */
export const TYPES = { sightseeing: '观光', location: '地点', transport: '交通', food: '美食', hotel: '住宿', shopping: '购物', free: '自由活动' };
const DAY = 86400000;
const BASE_KEY = 'tw.share.base.v1';

export const validDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const daysBetween = (start, end) => Math.round((Date.parse(end) - Date.parse(start)) / DAY) + 1;
export const dateAt = (start, day) => new Date(Date.parse(start) + day * DAY).toISOString().slice(0, 10);
export const displayDate = (iso) => new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'short', timeZone: 'UTC' }).format(new Date(iso));

function text(value, limit, label, required) {
  if (value == null && !required) return '';
  if (typeof value !== 'string' || value.length > limit || (required && !value.trim())) throw new Error(label + '为空或过长，无法放入分享链接');
  return value.trim();
}

/** 校验并只保留允许公开的字段；生成链接和读取链接都经过这里。 */
export function normalize(raw) {
  if (!raw || raw.v !== 1 || !Number.isInteger(raw.c) || raw.c < 1 || raw.c > 366) throw new Error('分享内容格式无效，或行程超过 366 天');
  const out = { v: 1, t: text(raw.t, 100, '行程名称', true), d: text(raw.d, 80, '目的地', true), c: raw.c, a: [] };
  if (raw.s != null || raw.e != null) {
    if (!validDate(raw.s) || !validDate(raw.e) || raw.e < raw.s || daysBetween(raw.s, raw.e) !== raw.c) throw new Error('分享的出行日期无效');
    out.s = raw.s;
    out.e = raw.e;
  }
  if (!Array.isArray(raw.a) || raw.a.length > 200) throw new Error('一次最多分享 200 项安排，请精简安排或取消公开每日安排');
  out.a = raw.a.map((row) => {
    if (!Array.isArray(row) || !Number.isInteger(row[0]) || row[0] < 0 || row[0] > 3660) throw new Error('每日安排的天数格式无效');
    const time = text(row[1], 5, '安排时间');
    if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('安排时间格式无效');
    return [row[0], time, text(row[2], 160, '安排标题', true), Object.hasOwn(TYPES, row[3]) ? row[3] : 'free', text(row[4], 1000, '安排备注')];
  }).sort((a, b) => a[0] - b[0] || (a[1] || '99:99').localeCompare(b[1] || '99:99'));
  out.p = raw.p === true;
  if (raw.n) out.n = text(raw.n, 2000, '行程备注');
  if (raw.b != null) {
    if (typeof raw.b !== 'number' || !Number.isFinite(raw.b) || raw.b <= 0 || raw.b > 1e12) throw new Error('分享的总预算无效');
    out.b = raw.b;
  }
  return out;
}

export function encode(snapshot) {
  const bytes = new TextEncoder().encode(JSON.stringify(snapshot));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function decode(value) {
  if (!value || value.length > 30000 || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('分享链接不完整或过长，请向分享者重新索取');
  const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4));
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  return normalize(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
}

/** 按勾选项从行程里取出要公开的内容。 */
export function snapshotOf(trip, options) {
  const out = { v: 1, t: trip.title, d: trip.destination, c: daysBetween(trip.startDate, trip.endDate), p: options.plan, a: [] };
  if (options.dates) { out.s = trip.startDate; out.e = trip.endDate; }
  if (options.plan) out.a = (trip.activities || []).map((a) => [a.dayIndex, a.time || '', a.title, a.type || 'free', options.notes ? a.note || '' : '']);
  if (options.notes && trip.note) out.n = trip.note;
  if (options.budget && trip.budget != null) out.b = Number(trip.budget);
  return normalize(out);
}

/** 部署后始终用当前网站的地址；离线打开时用上次填写的部署地址。 */
export function defaultBase() {
  return location.protocol === 'http:' || location.protocol === 'https:' ? location.origin + '/'
    : window.TW?.store.get(BASE_KEY) || document.baseURI;
}
export const rememberBase = (base) => window.TW?.store.set(BASE_KEY, base.trim());

export function shareLink(trip, options, base) {
  const data = snapshotOf(trip, options);
  const url = new URL('share.html', base.trim() || document.baseURI);
  if (!['https:', 'http:', 'file:'].includes(url.protocol) || url.username || url.password) throw new Error('请填写完整的网页首页地址，例如 https://trip.example.com/index.html');
  url.search = '';
  url.hash = 's=' + encode(data);
  if (url.href.length > 30000) throw new Error('分享链接太长，请先取消公开备注，或取消公开每日安排后再试');
  return { data, url: url.href, local: url.protocol === 'file:' || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) };
}
