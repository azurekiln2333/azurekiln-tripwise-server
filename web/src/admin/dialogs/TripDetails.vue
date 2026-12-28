<script setup>
import DetailList from '../components/DetailList.vue';
import DialogFrame from '../components/DialogFrame.vue';
import { openEditor } from '../dialog.js';
import { dateOnly, money } from '../format.js';

const props = defineProps({ item: { type: Object, required: true } });
const trip = props.item;
const dayOf = (a) => a.dayIndex || 0;
const activities = (trip.activities || []).slice().sort((a, b) => dayOf(a) - dayOf(b) || String(a.time || '').localeCompare(String(b.time || '')));
const days = [...new Set(activities.map(dayOf))].map((day) => [day, activities.filter((a) => dayOf(a) === day)]);
const COUNTS = [['安排', 'activities'], ['待办', 'todos'], ['行李', 'packing'], ['花费', 'expenses'], ['预订', 'bookings'], ['日记', 'journal'], ['成员', 'members']];
const counts = COUNTS.map(([label, key]) => label + ' ' + (trip.counts?.[key] || 0)).join(' · ');
</script>

<template>
  <DialogFrame title="行程详情" cancel="关闭">
    <DetailList :items="[['行程', trip.title], ['目的地', trip.destination], ['归属用户', trip.owner ? trip.owner.nickname + ' · ' + trip.owner.account : '未知用户'], ['出行日期', dateOnly(trip.startDate) + ' 至 ' + dateOnly(trip.endDate)], ['预算', money(trip.budget)], ['备注', trip.note]]" />
    <h3 class="h3">每日安排</h3>
    <p v-if="!days.length" class="small muted">尚未添加安排。</p>
    <template v-for="[day, rows] in days" :key="day">
      <h4 class="admin-day-head">第 {{ day + 1 }} 天</h4>
      <ul class="admin-detail-list"><li v-for="a in rows" :key="a.id"><small>{{ [a.date, a.time].filter(Boolean).join(' · ') || '未定时间' }}{{ a.done ? ' · 已完成' : '' }}</small><span>{{ a.title }}</span><span v-if="a.note" class="admin-detail-copy">{{ a.note }}</span></li></ul>
    </template>
    <h3 class="h3">关联内容</h3>
    <DetailList :items="[['行程子项', counts]]" />
    <template #action><button type="button" class="btn btn-primary" data-action="edit" data-kind="trips" :data-id="trip.id" @click="openEditor('trips', trip.id)">编辑行程</button></template>
  </DialogFrame>
</template>
