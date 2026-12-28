<script setup>
import AppIcon from './AppIcon.vue';

defineProps({ icon: { type: String, required: true }, title: { type: String, required: true }, text: { type: String, default: '' } });
</script>

<template>
  <div class="empty empty-sm"><AppIcon :name="icon" /><p class="h3">{{ title }}</p><p v-if="text" class="small">{{ text }}</p><slot></slot></div>
</template>
