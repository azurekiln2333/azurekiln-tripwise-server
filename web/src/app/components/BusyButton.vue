<script setup>
// 异步按钮：忙碌时禁用并显示进度文字。class、data-* 与点击事件由调用处传入。
defineProps({
  busy: Boolean,
  busyText: { type: String, default: '处理中…' },
  disabled: Boolean,
});
</script>

<template>
  <button type="button" :aria-busy="busy ? 'true' : null" :disabled="busy || disabled">
    <template v-if="busy"><span class="spinner" aria-hidden="true"></span><span>{{ busyText }}</span></template>
    <slot v-else></slot>
  </button>
</template>
