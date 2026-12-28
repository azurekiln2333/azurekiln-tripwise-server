<script setup>
import { computed, nextTick, onBeforeUnmount } from 'vue';
import AdminIcon from '../components/AdminIcon.vue';
import StateBadge from '../components/StateBadge.vue';
import { askRemove, openDetails, openEditor } from '../dialog.js';
import { dateOnly, money, sourceText, tripStatus } from '../format.js';
import { loadList } from '../nav.js';
import { S, VIEWS, emptyList } from '../store.js';

// 用户、行程、目的地共用一套列表：搜索、筛选、分页，只有表格列不同。
const KINDS = {
  users: {
    search: '昵称或账号', create: '添加用户', filters: [['all', '全部状态'], ['active', '正常'], ['disabled', '已停用']],
    columns: [['用户', 26], ['角色', 10], ['行程', 8], ['最近登录', 16], ['状态', 10], ['操作', 30]],
    name: (x) => x.nickname, sub: (x) => x.account + ' · ' + sourceText(x.source),
  },
  trips: {
    search: '行程、目的地或用户', create: '新建行程', filters: [['all', '全部状态'], ['upcoming', '待出发'], ['ongoing', '进行中'], ['past', '已结束']],
    columns: [['行程', 24], ['日期', 14], ['归属', 14], ['预算', 10], ['状态', 10], ['操作', 28]],
    name: (x) => x.title, sub: (x) => x.destination,
  },
  destinations: {
    search: '目的地、地区或标签', create: '添加目的地', filters: [['all', '全部状态'], ['published', '已发布'], ['draft', '草稿']],
    columns: [['目的地', 30], ['地区', 20], ['推荐天数', 12], ['状态', 10], ['操作', 28]],
    name: (x) => x.name, sub: (x) => (x.tags || []).join('、'),
  },
};
const ROLES = [['all', '全部角色'], ['admin', '管理员'], ['user', '普通用户']];
const kind = S.view;
const { search, create, filters, columns, name, sub } = KINDS[kind];
const items = computed(() => S.list.data?.items || []);
const total = computed(() => S.list.data?.total || 0);
const pages = computed(() => Math.max(1, Math.ceil(total.value / S.list.size)));
const filtered = computed(() => Boolean(S.list.q) || S.list.filter !== 'all' || S.list.role !== 'all');

let timer = null;
onBeforeUnmount(() => clearTimeout(timer));
function change(key, value) {
  S.list[key] = value;
  S.list.page = 1;
  clearTimeout(timer);
  if (key === 'q') timer = setTimeout(loadList, 260); else loadList();
}
async function clear() {
  S.list = { ...emptyList(), data: S.list.data };
  await loadList();
  await nextTick();
  document.getElementById('admin-search')?.focus();
}
async function turn(page) {
  S.list.page = page;
  await loadList();
  await nextTick();
  document.querySelector('#admin-records [data-action="page"]:not(:disabled)')?.focus();
}
const lastLogin = (value) => (value ? new Date(value).toLocaleDateString('zh-CN') : '从未登录');
</script>

<template>
  <section class="admin-panel">
    <div class="admin-filters">
      <label class="field" for="admin-search"><span class="label">搜索</span><input id="admin-search" class="input" type="search" :placeholder="search" :value="S.list.q" @input="change('q', $event.target.value)"></label>
      <label class="field" for="admin-filter"><span class="label">状态</span><select id="admin-filter" class="select" :value="S.list.filter" @change="change('filter', $event.target.value)"><option v-for="[value, label] in filters" :key="value" :value="value">{{ label }}</option></select></label>
      <label v-if="kind === 'users'" class="field" for="admin-role"><span class="label">角色</span><select id="admin-role" class="select" :value="S.list.role" @change="change('role', $event.target.value)"><option v-for="[value, label] in ROLES" :key="value" :value="value">{{ label }}</option></select></label>
      <button type="button" class="btn btn-quiet" data-action="clear-filters" @click="clear">清除筛选</button>
      <button type="button" class="btn btn-primary" data-action="new" :data-kind="kind" @click="openEditor(kind)"><AdminIcon name="plus" /><span>{{ create }}</span></button>
    </div>
    <div id="admin-records" aria-live="polite">
      <table v-if="items.length" class="admin-table">
        <caption class="sr-only">{{ VIEWS[kind].title }}</caption>
        <colgroup><col v-for="[label, width] in columns" :key="label" :style="{ width: width + '%' }"></colgroup>
        <thead><tr><th v-for="[label] in columns" :key="label" scope="col">{{ label }}</th></tr></thead>
        <tbody><tr v-for="x in items" :key="x.id">
          <td :data-label="columns[0][0]"><button type="button" class="admin-record-title" data-action="details" :data-kind="kind" :data-id="x.id" @click="openDetails(kind, x.id)"><span class="od-clamp-2">{{ name(x) }}</span></button><span class="admin-record-sub">{{ sub(x) }}</span></td>
          <template v-if="kind === 'users'">
            <td data-label="角色"><StateBadge :state="x.role === 'admin' ? 'admin' : 'user'" /></td><td data-label="行程">{{ x.tripCount || 0 }} 段</td><td data-label="最近登录"><span class="admin-nowrap">{{ lastLogin(x.lastLoginAt) }}</span></td><td data-label="状态"><StateBadge :state="x.disabled ? 'disabled' : 'active'" /></td>
          </template>
          <template v-else-if="kind === 'trips'">
            <td data-label="日期"><span class="admin-date-range"><span>{{ dateOnly(x.startDate) }}</span><span>至 {{ dateOnly(x.endDate) }}</span></span></td><td data-label="归属">{{ x.owner?.nickname || '未知用户' }}</td><td data-label="预算"><span class="admin-nowrap">{{ money(x.budget) }}</span></td><td data-label="状态"><StateBadge :state="tripStatus(x)" /></td>
          </template>
          <template v-else>
            <td data-label="地区">{{ x.region }}</td><td data-label="推荐天数">{{ x.suggestedDays }} 天</td><td data-label="状态"><StateBadge :state="x.published === false ? 'draft' : 'published'" /></td>
          </template>
          <td data-label="操作"><div class="admin-row-actions"><button type="button" class="link-btn" data-action="details" :data-kind="kind" :data-id="x.id" @click="openDetails(kind, x.id)">详情</button><button type="button" class="link-btn" data-action="edit" :data-kind="kind" :data-id="x.id" @click="openEditor(kind, x.id)">编辑</button><button type="button" class="link-btn danger" data-action="remove" :data-kind="kind" :data-id="x.id" @click="askRemove(kind, x.id)">删除</button></div></td>
        </tr></tbody>
      </table>
      <div v-else class="admin-empty"><h3>{{ filtered ? '没有匹配的记录' : '还没有记录' }}</h3><p>{{ filtered ? '调整关键词或清除筛选后再试。' : '使用右侧的添加按钮开始。' }}</p></div>
      <div class="admin-list-footer"><span>共 {{ total }} 条记录{{ items.length ? '，第 ' + S.list.page + ' / ' + pages + ' 页' : '' }}</span><div class="admin-pages"><button type="button" class="btn btn-ghost" data-action="page" :data-page="S.list.page - 1" :disabled="S.list.page <= 1" @click="turn(S.list.page - 1)">上一页</button><span>{{ S.list.page }} / {{ pages }}</span><button type="button" class="btn btn-ghost" data-action="page" :data-page="S.list.page + 1" :disabled="S.list.page >= pages" @click="turn(S.list.page + 1)">下一页</button></div></div>
    </div>
  </section>
</template>
