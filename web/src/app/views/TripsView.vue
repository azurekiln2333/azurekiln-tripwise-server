<script setup>
import { ref } from 'vue';
import AppIcon from '../components/AppIcon.vue';
import NewTripButton from '../components/NewTripButton.vue';
import PhotoImage from '../components/PhotoImage.vue';
import StatusBadge from '../components/StatusBadge.vue';
import ErrorNotice from './ErrorNotice.vue';
import { dateRange, money, photoOf, sum, tripDays } from '../format.js';
import { useBusy } from '../feedback.js';
import { fetchTrips, go } from '../nav.js';
import { S } from '../store.js';

const SCOPES = [['upcoming', '即将出发'], ['past', '已结束'], ['all', '全部']];
const { busy, run } = useBusy();
const slow = ref(false);
const error = ref(null);
const shown = ref(S.scope); // 当前列表对应的筛选，取到新数据后才跟着变

function choose(scope) {
  if (S.scope === scope) return;
  run(async () => {
    S.scope = scope;
    const timer = setTimeout(() => { slow.value = true; }, 300);
    try {
      await fetchTrips();
      shown.value = scope;
      error.value = null;
    } catch (e) {
      error.value = e;
      throw e;
    } finally {
      clearTimeout(timer);
      slow.value = false;
    }
  });
}
const spent = (t) => sum(t.expenses, (e) => e.amount);
</script>

<template>
  <div class="wrap">
    <section class="page-head"><div class="od-stack"><span class="eyebrow">我的行程</span><h1 class="h1">我的行程</h1></div><NewTripButton class="btn btn-primary" /></section>
    <div style="margin-top:24px"><div class="seg" role="group" aria-label="筛选行程"><button v-for="[scope, label] in SCOPES" :key="scope" type="button" data-act="scope" :data-scope="scope" :aria-pressed="S.scope === scope ? 'true' : 'false'" @click="choose(scope)">{{ label }}</button></div></div>
    <div id="trips-body" style="margin-top:24px" aria-live="polite" :aria-busy="busy ? 'true' : null">
      <div v-if="slow" class="od-grid cards"><div v-for="i in 3" :key="i" class="skel" style="height:300px"></div></div>
      <ErrorNotice v-else-if="error" :error="error" />
      <div v-else-if="!S.tripsData.length" class="empty">
        <AppIcon name="suitcase" />
        <h2 class="h3">{{ shown === 'past' ? '还没有已结束的行程' : '还没有计划中的行程' }}</h2>
        <p>{{ shown === 'past' ? '旅行回来后,行程会出现在这里。' : '新建一个,或者从目的地的推荐路线开始。' }}</p>
        <div class="od-cluster" style="justify-content:center"><NewTripButton class="btn btn-primary" /><button type="button" class="btn btn-ghost" data-go="dests" @click="go('dests')">看看目的地</button></div>
      </div>
      <div v-else class="od-grid cards">
        <button v-for="t in S.tripsData" :key="t.id" type="button" class="card trip-card hover-lift" data-go="trip" :data-id="t.id" @click="go('trip', { id: t.id })">
          <span class="media"><PhotoImage :photo="photoOf(t.destination)" ratio="16/10" :fallback="t.destination" /><StatusBadge :trip="t" photo /></span>
          <span class="body"><span class="title od-clamp-2">{{ t.title }}</span><span class="sub"><AppIcon name="pin" /><span class="od-truncate">{{ t.destination }}</span></span><span class="sub"><AppIcon name="calendar" /><span>{{ dateRange(t.startDate, t.endDate) }} · {{ tripDays(t) }} 天</span></span>
            <span class="foot"><span><AppIcon name="list" />{{ t.activities.length }} 项安排</span><span v-if="t.members.length"><AppIcon name="users" />{{ t.members.length }} 人</span><span v-if="spent(t)"><AppIcon name="wallet" />{{ money(spent(t)) }}</span></span></span>
        </button>
        <NewTripButton v-if="shown !== 'past'" class="trip-card-new" />
      </div>
    </div>
  </div>
</template>
