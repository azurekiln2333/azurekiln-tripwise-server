<script setup>
import { computed } from 'vue';
import AppIcon from '../components/AppIcon.vue';
import { TYPE } from '../constants.js';

defineEmits(['edit', 'save']);
const props = defineProps({ plan: { type: Object, required: true }, disabled: Boolean });
const total = computed(() => props.plan.days.reduce((n, day) => n + day.activities.length, 0));
</script>

<template>
  <article class="card itin">
    <header class="itin-head"><span class="eyebrow">{{ plan.destination }} · {{ plan.days.length }} 天 · {{ total }} 项安排</span><h2 class="h2">{{ plan.title }}</h2><p>{{ plan.overview }}</p></header>
    <div class="itin-days"><div v-for="(day, di) in plan.days" :key="di" class="itin-day"><div class="d">第 <b>{{ day.dayIndex + 1 }}</b> 天</div><div><div v-for="(a, i) in day.activities" :key="i" class="itin-act"><span class="time">{{ a.time || '—' }}</span><div><b>{{ a.title }}</b><span class="tag">{{ TYPE[a.type] ? TYPE[a.type].label : a.type }}</span><p v-if="a.note">{{ a.note }}</p></div></div></div></div></div>
    <footer class="itin-foot"><p class="hint">出发前请确认开放时间与交通。</p><div class="od-cluster"><button type="button" class="btn btn-ghost" data-act="ai-edit" :disabled="disabled" @click="$emit('edit')"><AppIcon name="edit" /><span>编辑安排</span></button><button type="button" class="btn btn-primary" data-act="ai-save" :disabled="disabled" @click="$emit('save')"><AppIcon name="plus" /><span>保存为行程</span></button></div></footer>
  </article>
</template>
