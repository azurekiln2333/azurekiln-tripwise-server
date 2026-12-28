<script setup>
import AdminIcon from './AdminIcon.vue';
import { closeDialog } from '../dialog.js';

defineEmits(['enter']);
defineProps({ title: { type: String, required: true }, sub: { type: String, default: '' }, cancel: { type: String, default: '取消' } });
</script>

<template>
  <div class="dlg-head"><div class="od-fill"><h2 id="admin-dialog-title">{{ title }}</h2><p v-if="sub">{{ sub }}</p></div><button type="button" class="icon-btn" data-action="close-dialog" aria-label="关闭" @click="closeDialog"><AdminIcon name="close" /></button></div>
  <div class="dlg-body" @keydown.enter="$emit('enter', $event)"><slot></slot></div>
  <div class="dlg-foot"><button type="button" class="btn btn-quiet" data-action="close-dialog" @click="closeDialog">{{ cancel }}</button><slot name="action"></slot></div>
</template>
