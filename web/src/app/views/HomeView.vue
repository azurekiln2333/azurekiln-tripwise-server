<script setup>
import { computed } from 'vue';
import AppIcon from '../components/AppIcon.vue';
import NewTripButton from '../components/NewTripButton.vue';
import PhotoImage from '../components/PhotoImage.vue';
import StatusBadge from '../components/StatusBadge.vue';
import TripPass from '../components/TripPass.vue';
import { PHOTOS } from '../constants.js';
import { dateRange, initial, localToday, money, monthDay, photoOf, statusOf, tripDays, weekday } from '../format.js';
import { go } from '../nav.js';
import { S } from '../store.js';

const today = localToday();
const next = computed(() => S.upcoming[0]);
const rest = computed(() => S.upcoming.slice(1));
const line = computed(() => {
  if (!next.value) return '还没有计划中的旅程,挑一个目的地开始吧。';
  const s = statusOf(next.value);
  return s.k === 'ongoing' ? '「' + next.value.title + '」进行中,今天是第 ' + s.n + ' 天。' : '距离「' + next.value.title + '」出发还有 ' + s.n + ' 天。';
});
const greeting = computed(() => {
  const h = new Date().getHours();
  return h < 6 ? '夜深了' : h < 11 ? '早上好' : h < 13 ? '中午好' : h < 18 ? '下午好' : '晚上好';
});
const stats = computed(() => {
  const s = S.stats || {};
  return [
    ['行程', s.trips, '段'], ['去过的目的地', s.visitedDestinations, '个'], ['已旅行', s.traveledDays, '天'],
    ['未完成待办', s.openTodos, '项'], ['收藏', s.favorites, '个'],
  ];
});
const favorites = computed(() => (S.catalog || []).filter((d) => S.favs.includes(d.id)));
const tiles = computed(() => (favorites.value.length ? favorites.value : (S.catalog || []).slice(0, 3)));
</script>

<template>
  <div class="wrap">
    <section class="page-head"><div class="od-stack"><span class="eyebrow">{{ monthDay(today) }} · {{ weekday(today) }}</span><h1 class="h1">{{ greeting }},{{ S.user.nickname }}</h1><p class="lead">{{ line }}</p></div><NewTripButton class="btn btn-primary" /></section>
    <section class="section" aria-label="下一段旅程"><TripPass :trip="next" /></section>
    <section class="section" aria-labelledby="h-stats">
      <div class="section-head"><h2 id="h-stats" class="h2">旅行足迹</h2></div>
      <div class="stats">
        <div v-for="[label, value, unit] in stats" :key="label" class="stat"><span class="k">{{ label }}</span><span class="v">{{ value || 0 }}<small>{{ unit }}</small></span></div>
        <div class="stat"><span class="k">累计花费</span><span class="v"><span class="od-nowrap">{{ money(S.stats?.totalSpent) }}</span></span></div>
      </div>
    </section>
    <section v-if="rest.length" class="section" aria-labelledby="h-next">
      <div class="section-head"><h2 id="h-next" class="h2">接下来</h2><button type="button" class="link-btn" data-go="trips" @click="go('trips')">全部行程<AppIcon name="right" /></button></div>
      <div class="card card-pad" style="padding-block:8px"><div class="row-list">
        <div v-for="t in rest" :key="t.id" class="row-item"><button type="button" class="row-link" data-go="trip" :data-id="t.id" @click="go('trip', { id: t.id })">
          <span class="thumb"><img v-if="photoOf(t.destination)" class="od-media od-media-cover" style="--od-ratio:1/1" :src="photoOf(t.destination).src" alt="" width="64" height="64" loading="lazy"><span v-else class="ph" style="width:100%;height:100%">{{ initial(t.destination) }}</span></span>
          <span class="od-fill"><b class="od-truncate">{{ t.title }}</b><span class="muted small od-truncate">{{ t.destination }} · {{ dateRange(t.startDate, t.endDate) }} · {{ tripDays(t) }} 天</span></span>
          <StatusBadge :trip="t" />
        </button></div>
      </div></div>
    </section>
    <section class="section" aria-labelledby="h-fav">
      <div class="section-head"><h2 id="h-fav" class="h2">{{ favorites.length ? '你收藏的目的地' : '热门目的地' }}</h2><button type="button" class="link-btn" data-go="dests" @click="go('dests')">浏览全部<AppIcon name="right" /></button></div>
      <div class="tiles od-rail">
        <button v-for="d in tiles" :key="d.id" type="button" class="tile" data-go="dest" :data-id="d.id" @click="go('dest', { id: d.id })"><PhotoImage :photo="PHOTOS[d.id]" ratio="4/3" :fallback="d.name" /><span class="cap"><b>{{ d.name }}</b><span>{{ d.region }} · 建议 {{ d.suggestedDays }} 天</span></span></button>
      </div>
    </section>
  </div>
</template>
