import { reactive } from 'vue';

/** 分享对话框：打开时复制一份行程，之后的选择只作用于这份副本。 */
export const share = reactive({ trip: null, trigger: null });

export function openShare(trip, trigger) {
  share.trigger = trigger || document.activeElement;
  share.trip = JSON.parse(JSON.stringify(trip));
}
