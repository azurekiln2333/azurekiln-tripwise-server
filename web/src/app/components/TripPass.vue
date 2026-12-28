<script setup>
import { computed } from 'vue';
import AppIcon from './AppIcon.vue';
import NewTripButton from './NewTripButton.vue';
import StatusBadge from './StatusBadge.vue';
import { background, dotDate, photoOf, progress, statusOf, sum, tripDays, weekday } from '../format.js';
import { go } from '../nav.js';

// 首页的「下一段旅程」卡片。
const props = defineProps({ trip: { type: Object, default: null } });
const photo = computed(() => photoOf(props.trip?.destination));
const status = computed(() => statusOf(props.trip));
const bars = computed(() => {
  const { todos, packing, expenses, budget } = props.trip;
  const done = (list) => list.filter((x) => x.done).length;
  const spent = sum(expenses, (e) => e.amount);
  return [
    { label: '待办', text: done(todos) + '/' + todos.length, value: todos.length ? done(todos) / todos.length : 0 },
    { label: '行李', text: done(packing) + '/' + packing.length, value: packing.length ? done(packing) / packing.length : 0 },
    { label: '预算', text: budget ? Math.round((spent / budget) * 100) + '%' : '未设', value: budget ? spent / budget : 0, over: Boolean(budget && spent > budget) },
  ];
});
</script>

<template>
  <article v-if="!trip" class="pass pass-empty"><div class="pass-main">
    <span class="eyebrow">下一段旅程</span><h2 class="pass-title">还没有计划中的旅程</h2><p class="muted">从目的地挑一条推荐路线,或者让 AI 先帮你排一版。</p>
    <div class="od-cluster"><NewTripButton class="btn btn-primary" /><button type="button" class="btn btn-ghost" data-go="dests" @click="go('dests')"><AppIcon name="compass" /><span>看看目的地</span></button></div>
  </div></article>
  <article v-else class="pass">
    <div class="pass-photo" :style="background(photo)" :role="photo ? 'img' : null" :aria-label="photo ? photo.alt : null"><StatusBadge :trip="trip" photo /></div>
    <div class="pass-main">
      <div class="pass-route"><div class="od-cell"><span class="code">{{ dotDate(trip.startDate) }}</span><span class="city">出发 · {{ weekday(trip.startDate) }}</span></div><div class="od-cell" style="text-align:right"><span class="code">{{ dotDate(trip.endDate) }}</span><span class="city">返回 · {{ weekday(trip.endDate) }}</span></div></div>
      <h2 class="pass-title">{{ trip.title }}</h2>
      <div class="pass-meta"><div class="od-cell"><span>目的地</span><span class="od-truncate">{{ trip.destination }}</span></div><div class="od-cell"><span>天数</span><span>{{ tripDays(trip) }} 天</span></div><div class="od-cell"><span>同行</span><span>{{ trip.members.length ? trip.members.length + ' 人' : '独自出发' }}</span></div></div>
      <div class="pass-prog"><div v-for="b in bars" :key="b.label" class="od-cell"><span class="lbl"><span>{{ b.label }}</span><b>{{ b.text }}</b></span><span :class="['bar', b.over && 'is-over']"><i :style="progress(b.value)"></i></span></div></div>
    </div>
    <div class="pass-stub">
      <div class="countdown"><span class="big">{{ status.k === 'ongoing' ? 'D' + status.n : status.n }}</span><span class="unit">{{ status.k === 'ongoing' ? '旅行进行中' : status.n === 1 ? '天后 · 明天出发' : '天后出发' }}</span></div>
      <button type="button" class="btn btn-primary" data-go="trip" :data-id="trip.id" @click="go('trip', { id: trip.id })"><span>查看行程</span><AppIcon name="arrow" /></button>
    </div>
  </article>
</template>
