import { shallowRef } from 'vue';
import { S, TW } from './store.js';

/* ---------- 创建行程菜单 ---------- */
export const createTrigger = shallowRef(null);
export function closeCreateMenu(refocus) {
  const trigger = createTrigger.value;
  createTrigger.value = null;
  if (refocus && trigger && trigger.isConnected) trigger.focus({ preventScroll: true });
}
export function toggleCreateMenu(trigger) {
  if (createTrigger.value === trigger) { closeCreateMenu(true); return; }
  S.menuOpen = false;
  createTrigger.value = trigger;
}

/* ---------- 删除前的二次确认：同一时间只有一个按钮待确认，3 秒后复原 ---------- */
export const armedButton = shallowRef(null);
let armTimer = null;
export function disarm() {
  clearTimeout(armTimer);
  armedButton.value = null;
}
export function arm(button) {
  disarm();
  armedButton.value = button;
  armTimer = setTimeout(disarm, 3000);
}

/* ---------- 对话框 ---------- */
let dialogKey = 0;
export const returnFocus = { element: null, selector: null };

/** 列表重绘后原按钮可能已被替换，用 id 或 data-* 重新找到它。 */
function focusKey(el) {
  if (!el || el === document.body || !el.closest) return null;
  if (el.id) return '#' + CSS.escape(el.id);
  if (!el.dataset || !el.dataset.act) return null;
  return ['id', 'tab', 'day', 'i', 'mood', 'type'].filter((k) => el.dataset[k] != null)
    .reduce((key, k) => key + '[data-' + k + '="' + CSS.escape(el.dataset[k]) + '"]', '[data-act="' + el.dataset.act + '"]');
}
export function openDialog(kind, props = {}, cls = '') {
  if (!document.getElementById('dlg')?.open) {
    returnFocus.element = document.activeElement;
    returnFocus.selector = focusKey(document.activeElement);
  }
  S.dlg = { kind, props, cls, key: ++dialogKey };
}
export function closeDialog() {
  const el = document.getElementById('dlg');
  if (el && el.open) el.close();
}
export const openConfirm = (props) => openDialog('confirm', props, 'dlg-sm');
export const openTripForm = (props) => openDialog('trip', props);
export const openActivity = (activityId) => openDialog('activity', { activityId }, 'dlg-sm');

export async function openAccount() {
  S.menuOpen = false;
  S.account = { user: null, error: '' };
  openDialog('account', {}, 'dlg-sm');
  try {
    S.user = await TW.me();
    S.account = { user: S.user, error: '' };
  } catch (e) {
    S.account = { user: null, error: e.message };
  }
}
