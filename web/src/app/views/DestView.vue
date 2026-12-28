<script setup>
import { computed, nextTick } from 'vue';
import AppIcon from '../components/AppIcon.vue';
import FavoriteButton from '../components/FavoriteButton.vue';
import { PHOTOS, TIMES, TYPE } from '../constants.js';
import { addDays, background, guessType, localToday } from '../format.js';
import { go } from '../nav.js';
import { openTripForm } from '../overlays.js';
import { S } from '../store.js';

const d = computed(() => S.dest);
const photo = computed(() => PHOTOS[S.dest.id]);
const total = computed(() => S.dest.dailyPlan.reduce((n, day) => n + day.length, 0));

function createTrip() {
  const dest = S.dest;
  const start = addDays(localToday(), 14);
  openTripForm({
    mode: 'plan',
    planFrom: dest,
    preset: { title: dest.name + ' · ' + dest.suggestedDays + ' 日游', destination: dest.name, startDate: start, endDate: addDays(start, dest.suggestedDays - 1) },
  });
}
async function askAi() {
  const dest = S.dest;
  S.ai.pane = 'chat';
  await go('ai');
  S.ai.prompt = (S.ai.result ? '把当前方案改为' : '') + dest.name + ' ' + dest.suggestedDays + ' 天，';
  await nextTick();
  const input = document.getElementById('chat-msg');
  if (!input || input.disabled) return;
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}
</script>

<template>
  <section class="hero dest-hero" :style="background(photo)" :role="photo ? 'img' : null" :aria-label="photo ? photo.alt : null"><div class="wrap">
    <div class="hero-top"><button type="button" class="back-btn" data-go="dests" @click="go('dests')"><AppIcon name="left" /><span>目的地</span></button><FavoriteButton class="btn btn-on-photo" :dest="d" labelled /></div>
    <div><span class="badge badge-photo">{{ d.region }}</span><h1 style="margin-top:12px">{{ d.name }}</h1><p class="note">{{ d.summary }}</p><div class="od-cluster" style="margin-top:14px;--od-gap:6px"><span v-for="tag in d.tags" :key="tag" class="badge badge-photo">{{ tag }}</span></div></div>
  </div></section>
  <div class="wrap"><div class="panel-grid" style="padding-top:32px">
    <div>
      <div class="facts"><div class="fact"><span>最佳季节</span><span>{{ d.bestSeason }}</span></div><div class="fact"><span>建议天数</span><span>{{ d.suggestedDays }} 天</span></div><div class="fact"><span>推荐地点</span><span>{{ total }} 处</span></div></div>
      <section class="section"><h2 class="h2" style="margin-bottom:14px">必去亮点</h2><ul class="highlights"><li v-for="h in d.highlights" :key="h"><AppIcon name="pin" />{{ h }}</li></ul></section>
      <section class="section">
        <div class="section-head"><h2 class="h2">推荐路线</h2><span class="muted small">{{ d.dailyPlan.length }} 天 · {{ total }} 个地点</span></div>
        <div class="card card-pad" style="padding-block:4px"><div v-for="(day, i) in d.dailyPlan" :key="i" class="route-day"><div class="d">DAY<b>{{ i + 1 }}</b></div><ol><li v-for="(x, j) in day" :key="j"><span class="time">{{ TIMES[j] || '' }}</span><span class="tag tag-dot" :style="'--dot:var(--t-' + guessType(x) + ')'">{{ TYPE[guessType(x)].label }}</span><span>{{ x }}</span></li></ol></div></div>
      </section>
    </div>
    <aside><div class="card card-pad od-stack" style="--od-gap:14px"><h2 class="h3">按这条路线出发</h2><p class="muted small">选好日期,会自动创建行程并把每天的推荐地点导入「安排」,之后随时可以改。</p><button type="button" class="btn btn-primary btn-block" data-act="create-from-dest" @click="createTrip"><AppIcon name="plus" /><span>用这条路线建行程</span></button><button type="button" class="btn btn-ghost btn-block" data-act="ai-from-dest" @click="askAi"><AppIcon name="route" /><span>让 AI 按我的偏好改</span></button></div></aside>
  </div></div>
</template>
