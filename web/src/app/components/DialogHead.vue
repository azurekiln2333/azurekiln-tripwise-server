<script setup>
import AppIcon from './AppIcon.vue';
import { closeDialog } from '../overlays.js';

defineProps({ title: { type: String, required: true }, sub: { type: String, default: '' } });
</script>

<template>
  <div class="dlg-head"><div class="od-fill"><h2 id="dlg-title">{{ title }}</h2><p v-if="sub">{{ sub }}</p></div><button type="button" class="icon-btn" data-act="dlg-close" aria-label="关闭" @click="closeDialog"><AppIcon name="x" /></button></div>
</template>
