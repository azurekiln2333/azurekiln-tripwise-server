<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import AppIcon from './AppIcon.vue';
import { catalog, go } from '../nav.js';
import { closeCreateMenu, createTrigger, openTripForm } from '../overlays.js';
import { S } from '../store.js';

const menu = ref(null);

watch(createTrigger, async (trigger) => {
  const el = menu.value;
  if (!trigger) {
    if (typeof el.hidePopover === 'function' && el.matches(':popover-open')) el.hidePopover();
    return;
  }
  await nextTick();
  if (createTrigger.value !== trigger) return;
  if (typeof el.showPopover === 'function' && !el.matches(':popover-open')) el.showPopover();
  // 优先放在按钮下方，放不下时放到上方，并始终留在屏幕内。
  const box = trigger.getBoundingClientRect();
  const left = Math.max(16, Math.min(box.right - el.offsetWidth, window.innerWidth - el.offsetWidth - 16));
  const below = box.bottom + 8;
  const top = below + el.offsetHeight <= window.innerHeight - 16 ? below : Math.max(16, box.top - el.offsetHeight - 8);
  el.style.left = left + 'px';
  el.style.top = top + 'px';
  el.querySelector('button').focus({ preventScroll: true });
}, { flush: 'post' });

async function manual() {
  closeCreateMenu(true);
  await catalog().catch(() => null);
  openTripForm({ mode: 'new' });
}
async function smart() {
  closeCreateMenu(true);
  S.ai.pane = 'chat';
  await go('ai');
  const input = document.getElementById('chat-msg');
  if (input && !input.disabled) input.focus();
}

function click(event) {
  if (!event.target.closest('#create-menu') && !event.target.closest('[data-act="new-trip"]')) closeCreateMenu();
}
function keydown(event) {
  if (!createTrigger.value) return;
  if (event.key === 'Escape') { event.preventDefault(); closeCreateMenu(true); return; }
  if (event.key === 'Tab') { closeCreateMenu(true); return; }
  if (!menu.value.contains(event.target) || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
  const items = [...menu.value.querySelectorAll('button')];
  const step = event.key === 'ArrowDown' ? 1 : -1;
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
    : (items.indexOf(event.target) + step + items.length) % items.length;
  event.preventDefault();
  items[next].focus();
}
const close = () => closeCreateMenu();
onMounted(() => {
  // 与 App.vue 相同，先判断点击位置，再让按钮自己处理。
  document.addEventListener('click', click, true);
  document.addEventListener('keydown', keydown);
  window.addEventListener('resize', close);
  window.addEventListener('scroll', close, { passive: true });
});
onBeforeUnmount(() => {
  document.removeEventListener('click', click, true);
  document.removeEventListener('keydown', keydown);
  window.removeEventListener('resize', close);
  window.removeEventListener('scroll', close);
});
</script>

<template>
  <div id="create-menu" ref="menu" class="create-menu" role="menu" aria-label="选择创建方式" popover="manual" :hidden="!createTrigger">
    <button type="button" class="create-choice" role="menuitem" data-act="manual-trip" @click="manual"><AppIcon name="edit" /><span class="od-field od-fill"><strong>手动创建</strong><small>自己填写目的地、日期和安排</small></span></button>
    <button type="button" class="create-choice" role="menuitem" data-act="smart-trip" @click="smart"><AppIcon name="route" /><span class="od-field od-fill"><strong>AI 智能生成</strong><small>描述旅行想法，先生成再调整</small></span></button>
  </div>
</template>
