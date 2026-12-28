import { ref } from 'vue';
import { S } from './store.js';

let toastTimer = null;
export function toast(text, kind) {
  const bad = kind === 'bad';
  S.toast = { text, bad, on: true };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { S.toast.on = false; }, bad ? 4000 : 2600);
}
export function handleError(e) {
  if (!e || e.code === 'session_expired') return;
  toast(e.message || '操作没有成功,请重试', 'bad');
}

/** 异步操作的忙碌状态：进行中再次触发会被忽略，未处理的错误统一提示。 */
export function useBusy() {
  const busy = ref(false);
  async function run(task) {
    if (busy.value) return;
    busy.value = true;
    try { await task(); }
    catch (e) { handleError(e); }
    finally { busy.value = false; }
  }
  return { busy, run };
}
