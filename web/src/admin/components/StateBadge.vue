<script setup>
const STATES = {
  past: ['已结束', 'muted'], ongoing: ['进行中', 'ok'], upcoming: ['待出发', 'warn'],
  active: ['正常', 'ok'], disabled: ['已停用', 'muted'], published: ['已发布', 'ok'], draft: ['草稿', 'muted'],
  admin: ['管理员', 'ok'], user: ['普通用户', 'muted'],
};
defineProps({ state: { type: String, required: true } });
</script>

<template><span :class="['badge', 'admin-state-' + STATES[state][1]]">{{ STATES[state][0] }}</span></template>
