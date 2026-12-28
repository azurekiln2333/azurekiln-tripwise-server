<script setup>
import AppIcon from './AppIcon.vue';

// 表单顶部的错误汇总：多处错误时逐条列出，点一下跳到对应字段。
defineProps({ id: { type: String, required: true }, alert: { type: Object, default: null } });
const focusField = (id) => document.getElementById(id)?.focus();
</script>

<template>
  <div :id="id" class="alert alert-bad" role="alert" :tabindex="alert?.items ? -1 : null" :hidden="!alert">
    <template v-if="alert">
      <AppIcon name="alert" />
      <div v-if="alert.items"><strong>{{ alert.title }}</strong><ul><li v-for="item in alert.items" :key="item.id"><button type="button" class="link-btn" data-act="focus-field" :data-id="item.id" @click="focusField(item.id)">{{ item.text }}</button></li></ul></div>
      <span v-else>{{ alert.message }}</span>
    </template>
  </div>
</template>
