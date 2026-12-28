<script setup>
// 「标签 + 值」列表；空值统一显示为未填写。
defineProps({ items: { type: Array, required: true } });
</script>

<template><ul class="admin-detail-list"><li v-for="[label, value] in items" :key="label"><small>{{ label }}</small><span class="admin-detail-copy">{{ value == null || value === '' ? '未填写' : value }}</span></li></ul></template>
