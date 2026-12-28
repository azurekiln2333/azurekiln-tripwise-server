import { reactive } from 'vue';
import { handleError, toast } from './feedback.js';
import { actsForDay, cleanOrder } from './planning.js';
import { focusSoon } from '../shared/focus.js';
import { S, TW } from './store.js';

/** 当前行程的增删改；成功后以服务端返回的内容更新界面。 */
export const tripPath = (sub = '') => '/api/trips/' + encodeURIComponent(S.trip.id) + sub;
export const findItem = (list, id) => (S.trip ? S.trip[list].find((x) => x.id === id) : null);

const toggling = new Set(); // 同一项的上一次勾选还没有结果时，忽略重复点击
export async function toggleItem(list, id, path, key) {
  const item = findItem(list, id);
  if (!item || toggling.has(id)) return;
  const next = !item.done;
  item.done = next;
  toggling.add(id);
  try {
    const res = await TW.put(tripPath(path + encodeURIComponent(id)), { done: next });
    Object.assign(item, res[key]);
  } catch (e) {
    item.done = !next;
    handleError(e);
  } finally {
    toggling.delete(id);
  }
}

export async function deleteItem(list, id, path, focus, message) {
  await TW.del(tripPath(path + encodeURIComponent(id)));
  S.trip[list] = S.trip[list].filter((x) => x.id !== id);
  if (list === 'activities') cleanOrder(S.trip);
  focusSoon(focus);
  toast(message);
}

// 上移、下移先在本地生效，服务端确认后以返回的行程为准。
const localOrder = reactive({});
export const clearOrder = (...days) => days.forEach((day) => { if (day != null) delete localOrder[day]; });

export function orderedForDay(trip, day) {
  const list = actsForDay(trip, day);
  const ids = day === 'out' ? null : localOrder[day];
  if (!ids || !ids.length) return list;
  const rank = new Map(ids.map((id, i) => [id, i]));
  const at = (a) => (rank.has(a.id) ? rank.get(a.id) : Number.MAX_SAFE_INTEGER);
  return list.slice().sort((a, b) => at(a) - at(b));
}

export async function moveActivity(id, day, delta) {
  const ids = orderedForDay(S.trip, day).filter((a) => a.dayIndex === day).map((a) => a.id);
  const from = ids.indexOf(id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= ids.length) return;
  const previous = localOrder[day];
  [ids[from], ids[to]] = [ids[to], ids[from]];
  localOrder[day] = ids;
  focusSoon('[data-act="' + (delta < 0 ? 'move-act-up' : 'move-act-down') + '"][data-id="' + CSS.escape(id) + '"]');
  try {
    const res = await TW.put(tripPath('/days/' + day + '/order'), { activityIds: ids });
    if (res && res.trip) S.trip = res.trip;
    clearOrder(day);
  } catch (e) {
    if (previous) localOrder[day] = previous; else clearOrder(day);
    handleError(e);
  }
}

export async function addActivity(body) {
  const res = await TW.post(tripPath('/activities'), body);
  S.trip.activities.push(res.activity);
  clearOrder(body.dayIndex);
  toast('已添加到第 ' + (body.dayIndex + 1) + ' 天');
}

export async function setFavorite(id, on) {
  const previous = S.favs.slice();
  S.favs = on ? [...new Set([...S.favs, id])] : S.favs.filter((x) => x !== id);
  try {
    const path = '/api/favorites/' + encodeURIComponent(id);
    S.favs = (on ? await TW.post(path) : await TW.del(path)).ids;
    toast(on ? '已收藏' : '已取消收藏');
  } catch (e) {
    S.favs = previous;
    handleError(e);
  }
}
