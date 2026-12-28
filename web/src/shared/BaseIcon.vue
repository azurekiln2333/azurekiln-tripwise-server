<script setup>
// 图标路径都是代码里的常量，不接受用户或服务端内容。
defineProps({ paths: { type: String, default: '' } });
</script>

<template>
  <svg class="od-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" v-html="paths"></svg>
</template>
