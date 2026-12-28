<script setup>
import { computed } from 'vue';
import AppIcon from '../components/AppIcon.vue';
import { go, route } from '../nav.js';

const props = defineProps({ error: { type: Object, default: null } });
const missing = computed(() => props.error?.status === 404);
</script>

<template>
  <div class="wrap error-page"><div class="empty">
    <AppIcon name="alert" />
    <h2 class="h3">{{ missing ? '没有找到这个内容' : '加载失败' }}</h2>
    <p>{{ error?.message || '请稍后再试' }}</p>
    <div class="od-cluster" style="justify-content:center">
      <button v-if="!missing" type="button" class="btn btn-primary" data-act="retry" @click="route()"><AppIcon name="refresh" /><span>重试</span></button>
      <button type="button" class="btn btn-ghost" data-go="home" @click="go('home')">回到首页</button>
    </div>
  </div></div>
</template>
