<script setup>
import { computed } from 'vue';
import { statusOf } from '../format.js';

const props = defineProps({ trip: { type: Object, required: true }, photo: Boolean });
const status = computed(() => statusOf(props.trip));
</script>

<template>
  <span v-if="status.k === 'ongoing'" class="badge badge-accent">旅行中 · 第 {{ status.n }} 天</span>
  <span v-else :class="['badge', photo && 'badge-photo']">{{ status.k === 'past' ? '已结束' : status.n === 1 ? '明天出发' : status.n + ' 天后出发' }}</span>
</template>
