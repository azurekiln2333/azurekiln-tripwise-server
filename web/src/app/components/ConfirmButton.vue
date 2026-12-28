<script setup>
import { computed, ref } from 'vue';
import AppIcon from './AppIcon.vue';
import { useBusy } from '../feedback.js';
import { arm, armedButton, disarm } from '../overlays.js';

// 删除类操作：第一次点击变成「确认删除」，3 秒内再点才执行。
const props = defineProps({
  label: { type: String, default: null },
  confirmText: { type: String, default: '确认删除' },
  busyText: { type: String, default: '删除中' },
  action: { type: Function, required: true },
});
const el = ref(null);
const { busy, run } = useBusy();
const armed = computed(() => el.value !== null && armedButton.value === el.value);

function click() {
  if (!armed.value) { arm(el.value); return; }
  disarm();
  run(props.action);
}
</script>

<template>
  <button ref="el" type="button" :class="{ 'is-armed': armed || busy }" :aria-label="armed && label ? '再次点击' + confirmText : label" :aria-busy="busy ? 'true' : null" :disabled="busy" @click="click">
    <template v-if="busy"><span class="spinner" aria-hidden="true"></span><span>{{ busyText }}</span></template>
    <template v-else-if="armed"><AppIcon name="trash" /><span>{{ confirmText }}</span></template>
    <slot v-else><AppIcon name="trash" /></slot>
  </button>
</template>
