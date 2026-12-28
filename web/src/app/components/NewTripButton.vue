<script setup>
import { computed, ref } from 'vue';
import AppIcon from './AppIcon.vue';
import { createTrigger, toggleCreateMenu } from '../overlays.js';

const el = ref(null);
const open = computed(() => el.value !== null && createTrigger.value === el.value);
</script>

<template>
  <button ref="el" type="button" data-act="new-trip" aria-haspopup="menu" :aria-controls="open ? 'create-menu' : null" :aria-expanded="open ? 'true' : 'false'" @click="toggleCreateMenu(el)"><AppIcon name="plus" /><span>创建行程</span></button>
</template>
