<script setup>
import { computed } from 'vue';

const props = defineProps({ rows: { type: Array, required: true } });
const WIDTH = 400;
const LEFT = 160;
const top = computed(() => props.rows.slice(0, 5));
const max = computed(() => Math.max(...top.value.map((r) => r.count)) || 1);
const height = computed(() => top.value.length * 48 + 48);
const ticks = computed(() => [...new Set([0, Math.ceil(max.value / 2), max.value])].map((value) => ({ value, x: LEFT + value / max.value * WIDTH })));
const bars = computed(() => top.value.map((r, i) => {
  const name = String(r.destination || '未填写');
  return { name, short: name.length > 9 ? name.slice(0, 8) + '…' : name, count: r.count, y: i * 48 + 32, width: r.count / max.value * WIDTH };
}));
const description = computed(() => top.value.map((r) => r.destination + ' ' + r.count + ' 段行程').join('，'));
</script>

<template>
  <div v-if="!rows.length" class="admin-empty"><h3>暂无行程数据</h3><p>添加行程后会显示目的地分布。</p></div>
  <div v-else class="admin-panel-body">
    <svg class="admin-chart" :viewBox="'0 0 640 ' + height" role="img" aria-labelledby="distribution-title distribution-desc">
      <title id="distribution-title">行程目的地分布</title><desc id="distribution-desc">{{ description }}</desc>
      <template v-for="tick in ticks" :key="tick.value"><line class="chart-grid" :x1="tick.x" y1="8" :x2="tick.x" :y2="height - 32" /><text :x="tick.x" :y="height - 8" text-anchor="middle">{{ tick.value }}</text></template>
      <template v-for="(bar, i) in bars" :key="i"><text x="144" :y="bar.y" text-anchor="end"><title>{{ bar.name }}</title>{{ bar.short }}</text><rect class="chart-bar" :x="LEFT" :y="bar.y - 16" :width="bar.width" height="24" rx="2" /><text class="chart-count" :x="LEFT + 16 + bar.width" :y="bar.y">{{ bar.count }}</text></template>
    </svg>
    <p class="small muted">按行程数量统计 · 最多显示前 5 个目的地</p>
  </div>
</template>
