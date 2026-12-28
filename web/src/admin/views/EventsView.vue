<script setup>
import AdminIcon from '../components/AdminIcon.vue';
import { actionName, dateTime } from '../format.js';
import { loadMoreEvents } from '../nav.js';
import { S } from '../store.js';

const COLUMNS = [['时间', 18], ['操作者', 16], ['动作', 14], ['对象', 22], ['描述', 30]];
</script>

<template>
  <section v-if="!S.events.items.length" class="admin-panel"><div class="admin-empty"><AdminIcon name="history" /><h3>还没有操作记录</h3><p>管理员修改用户、行程、目的地或登录方式后会记录在这里。</p></div></section>
  <section v-else class="admin-panel">
    <table class="admin-table admin-table-events">
      <caption class="sr-only">操作记录</caption>
      <colgroup><col v-for="[label, width] in COLUMNS" :key="label" :style="{ width: width + '%' }"></colgroup>
      <thead><tr><th v-for="[label] in COLUMNS" :key="label" scope="col">{{ label }}</th></tr></thead>
      <tbody><tr v-for="(event, i) in S.events.items" :key="event.id || i">
        <td data-label="时间"><span class="admin-nowrap">{{ dateTime(event.at) }}</span></td>
        <td data-label="操作者">{{ event.actor?.nickname || event.actor?.account || '未知' }}</td>
        <td data-label="动作">{{ actionName(event.action) }}</td>
        <td data-label="对象">{{ event.target?.label || event.target?.id || '—' }}<span class="admin-record-sub">{{ event.target?.type || '' }}</span></td>
        <td data-label="描述">{{ event.detail || '—' }}</td>
      </tr></tbody>
    </table>
    <div class="admin-list-footer"><span>共 {{ S.events.items.length }} 条{{ S.events.done ? '' : '，还有更早的记录' }}</span><button v-if="!S.events.done" type="button" class="btn btn-ghost" data-action="more-events" :disabled="S.events.loading" @click="loadMoreEvents">{{ S.events.loading ? '正在加载…' : '加载更多' }}</button></div>
  </section>
</template>
