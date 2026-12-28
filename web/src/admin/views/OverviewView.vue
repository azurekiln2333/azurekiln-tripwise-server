<script setup>
import { computed } from 'vue';
import AdminIcon from '../components/AdminIcon.vue';
import DistributionChart from '../components/DistributionChart.vue';
import StateBadge from '../components/StateBadge.vue';
import { openDetails } from '../dialog.js';
import { dateOnly, dateTime, eventLabel, tripStatus } from '../format.js';
import { navigate } from '../nav.js';
import { S } from '../store.js';

const counts = computed(() => S.overview.counts || {});
const recent = computed(() => S.overview.recentTrips || []);
const events = computed(() => S.overview.events || []);
const metrics = computed(() => {
  const c = counts.value;
  return [
    ['用户', c.users, (c.activeUsers || 0) + ' 个正常账号', 'users'],
    ['行程', c.trips, (c.upcomingTrips || 0) + ' 段待出发', 'trips'],
    ['在途行程', c.ongoingTrips, '按出发和返回日期统计', 'trips'],
    ['已发布目的地', c.publishedDestinations, (c.draftDestinations || 0) + ' 个草稿', 'destinations'],
  ];
});
const todo = computed(() => [
  ['目的地草稿', (counts.value.draftDestinations || 0) + ' 个待发布', 'destinations'],
  ['停用账号', (counts.value.disabledUsers || 0) + ' 个账号', 'users'],
]);
const loginRisk = computed(() => {
  const a = S.overview.attention || {};
  return (a.ssoEnabled && !a.ssoConfigured) || a.passwordLogin === false;
});
</script>

<template>
  <section class="admin-metrics" aria-label="数据概览"><button v-for="[title, value, caption, view] in metrics" :key="title" type="button" class="admin-metric" :data-nav="view" @click="navigate(view)"><span>{{ title }}</span><strong>{{ value || 0 }}</strong><span>{{ caption }}</span></button></section>
  <div class="admin-overview">
    <div class="admin-column">
      <section class="admin-panel">
        <header class="admin-panel-head"><h2>最近更新的行程</h2><button class="link-btn" type="button" data-nav="trips" @click="navigate('trips')">全部行程<AdminIcon name="arrow" /></button></header>
        <table v-if="recent.length" class="admin-table"><thead><tr><th>行程</th><th>日期</th><th>状态</th></tr></thead><tbody><tr v-for="t in recent" :key="t.id">
          <td data-label="行程"><button type="button" class="admin-record-title" data-action="details" data-kind="trips" :data-id="t.id" @click="openDetails('trips', t.id)"><span class="od-clamp-2">{{ t.title }}</span></button><span class="admin-record-sub">{{ t.destination }} · {{ t.owner?.nickname || '未知用户' }}</span></td>
          <td data-label="日期"><span class="admin-date-range"><span>{{ dateOnly(t.startDate) }}</span><span>至 {{ dateOnly(t.endDate) }}</span></span></td>
          <td data-label="状态"><StateBadge :state="tripStatus(t)" /></td>
        </tr></tbody></table>
        <div v-else class="admin-empty"><h3>暂无行程</h3><p>前往行程管理新建第一段行程。</p></div>
      </section>
      <section class="admin-panel"><header class="admin-panel-head"><h2>行程目的地分布</h2></header><DistributionChart :rows="S.overview.destinationDistribution || []" /></section>
    </div>
    <div class="admin-column">
      <section class="admin-panel">
        <header class="admin-panel-head"><h2>需要关注</h2></header>
        <div class="admin-panel-body admin-status-list"><div v-for="[label, value, view] in todo" :key="label" class="admin-status-row"><span class="od-field"><strong>{{ label }}</strong><small>{{ value }}</small></span><button type="button" class="link-btn" :data-nav="view" @click="navigate(view)">查看<AdminIcon name="arrow" /></button></div></div>
        <div v-if="loginRisk" class="admin-panel-body admin-panel-warn" role="note"><AdminIcon name="info" /><span>SSO 已开启但配置不完整，或账号密码登录已关闭，请到接入设置确认至少一种可用登录方式。</span></div>
      </section>
      <section class="admin-panel">
        <header class="admin-panel-head"><h2>最近操作</h2><button class="link-btn" type="button" data-nav="events" @click="navigate('events')">全部记录<AdminIcon name="arrow" /></button></header>
        <div class="admin-panel-body"><div v-for="(event, i) in events" :key="event.id || i" class="admin-event"><p>{{ eventLabel(event) }}</p><time :datetime="event.at">{{ dateTime(event.at) }}</time></div><p v-if="!events.length" class="small muted">暂无管理操作。修改数据后会记录在这里。</p></div>
      </section>
    </div>
  </div>
</template>
