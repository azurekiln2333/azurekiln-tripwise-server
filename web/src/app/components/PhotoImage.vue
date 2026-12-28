<script setup>
import { initial } from '../format.js';

// 目的地照片；没有照片时用首字占位。
defineProps({ photo: { type: Object, default: null }, ratio: { type: String, required: true }, fallback: { type: String, default: '' } });
</script>

<template>
  <img v-if="photo" class="od-media od-media-cover" :style="{ '--od-ratio': ratio }" :src="photo.src" :alt="photo.alt" :width="photo.w" :height="photo.h" loading="lazy" decoding="async">
  <span v-else class="ph" :style="{ aspectRatio: ratio }" aria-hidden="true">{{ initial(fallback) }}</span>
</template>
