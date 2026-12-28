import { nextTick } from 'vue';

/** 等本次界面更新完成后再聚焦；目标不存在或不可用时保持原样。 */
export async function focusSoon(selector) {
  await nextTick();
  const el = document.querySelector(selector);
  if (el) el.focus({ preventScroll: true });
  return el;
}
