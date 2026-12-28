<script setup>
import { progress } from '../format.js';

defineProps({ label: { type: String, required: true }, items: { type: Array, required: true } });
const done = (items) => items.filter((x) => x.done).length;
</script>

<template>
  <div class="progress-head"><span class="label">{{ label }}</span><span class="num">{{ done(items) }}<small> / {{ items.length }}</small></span></div>
  <span class="bar" style="margin-bottom:20px"><i :style="progress(done(items) / items.length)"></i></span>
</template>
