<script setup>
import { computed } from 'vue';
import AppIcon from './AppIcon.vue';
import { NAV, NAV_OF } from '../constants.js';
import { go } from '../nav.js';
import { S } from '../store.js';

const current = computed(() => NAV_OF[S.view] || 'home');
</script>

<template>
  <nav aria-label="主导航">
    <button v-for="n in NAV" :key="n.id" type="button" :data-go="n.id" :aria-current="current === n.id ? 'page' : null" @click="go(n.id)"><AppIcon :name="n.icon" /><span>{{ n.label }}</span></button>
  </nav>
</template>
