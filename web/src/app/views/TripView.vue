<script setup>
import { computed, nextTick } from 'vue';
import AppIcon from '../components/AppIcon.vue';
import StatusBadge from '../components/StatusBadge.vue';
import BookPanel from '../trip/BookPanel.vue';
import BudgetPanel from '../trip/BudgetPanel.vue';
import JournalPanel from '../trip/JournalPanel.vue';
import MembersPanel from '../trip/MembersPanel.vue';
import PackPanel from '../trip/PackPanel.vue';
import PlanPanel from '../trip/PlanPanel.vue';
import TodoPanel from '../trip/TodoPanel.vue';
import { TABS } from '../constants.js';
import { background, dateRange, money, photoOf, progress, sum, tripDays } from '../format.js';
import { toast } from '../feedback.js';
import { go } from '../nav.js';
import { closeDialog, disarm, openConfirm, openTripForm } from '../overlays.js';
import { openShare } from '../../share/dialog.js';
import { S, TW } from '../store.js';

const panels = { plan: PlanPanel, todo: TodoPanel, pack: PackPanel, budget: BudgetPanel, book: BookPanel, journal: JournalPanel, members: MembersPanel };
const trip = computed(() => S.trip);
const counts = computed(() => {
  const t = S.trip;
  return {
    plan: t.activities.length, todo: t.todos.filter((x) => !x.done).length, pack: t.packing.length,
    budget: t.expenses.length, book: t.bookings.length, journal: t.journal.length, members: t.members.length,
  };
});
const cards = computed(() => {
  const t = S.trip;
  const checked = (tab, icon, label, list) => {
    const done = list.filter((x) => x.done).length;
    return { tab, icon, label, value: done, of: ' / ' + list.length, part: list.length ? done / list.length : 0 };
  };
  const spent = sum(t.expenses, (e) => e.amount);
  return [
    checked('plan', 'list', '安排完成', t.activities), checked('todo', 'checks', '待办', t.todos), checked('pack', 'luggage', '行李', t.packing),
    { tab: 'budget', icon: 'wallet', label: '花费', value: money(spent), money: true, of: t.budget ? ' / ' + money(t.budget) : ' 未设预算',
      part: t.budget ? spent / t.budget : 0, over: Boolean(t.budget && spent > t.budget) },
  ];
});

async function choose(tab) {
  disarm();
  S.tab = tab;
  await nextTick();
  // 往下滚动后切换标签，回到内容开头而不是停在上一个标签的位置。
  const top = document.querySelector('.topbar').offsetHeight;
  const anchor = document.getElementById('trip-summary').getBoundingClientRect().bottom + window.scrollY - top + 8;
  if (window.scrollY > anchor) window.scrollTo(0, anchor);
  document.getElementById('tab-' + tab).scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function remove() {
  const t = S.trip;
  openConfirm({
    title: '删除这段行程?',
    text: '「' + t.title + '」的安排、待办、行李、花费、预订和日记会一起删除,无法恢复。',
    ok: '删除行程',
    danger: true,
    onOk: async () => {
      await TW.del('/api/trips/' + encodeURIComponent(t.id));
      closeDialog();
      go('trips');
      toast('行程已删除');
    },
  });
}
</script>

<template>
  <template v-if="trip">
    <section class="hero trip-hero" :style="background(photoOf(trip.destination))"><div class="wrap">
      <div class="hero-top"><button type="button" class="back-btn" data-go="trips" @click="go('trips')"><AppIcon name="left" /><span>我的行程</span></button><div class="hero-actions"><button type="button" class="btn btn-on-photo" data-act="share-trip" @click="openShare(trip, $event.currentTarget)"><AppIcon name="share" /><span>分享</span></button><button type="button" class="btn btn-on-photo" data-act="edit-trip" @click="openTripForm({ mode: 'edit', trip })"><AppIcon name="edit" /><span>编辑</span></button><button type="button" class="btn btn-on-photo btn-icon" data-act="delete-trip" aria-label="删除行程" @click="remove"><AppIcon name="trash" /></button></div></div>
      <div id="trip-hero-meta">
        <StatusBadge :trip="trip" photo />
        <h1 style="margin-top:12px">{{ trip.title }}</h1>
        <div class="meta"><span><AppIcon name="pin" />{{ trip.destination }}</span><span><AppIcon name="calendar" />{{ dateRange(trip.startDate, trip.endDate) }}</span><span><AppIcon name="clock" />{{ tripDays(trip) }} 天</span><span v-if="trip.members.length"><AppIcon name="users" />{{ trip.members.join('、') }}</span></div>
        <p v-if="trip.note" class="note">{{ trip.note }}</p>
      </div>
    </div></section>
    <div class="wrap"><div id="trip-summary" class="trip-summary">
      <button v-for="c in cards" :key="c.tab" type="button" class="sum-card" data-act="tab" :data-tab="c.tab" @click="choose(c.tab)"><span class="k">{{ c.label }}</span><span class="v"><span v-if="c.money" class="od-nowrap">{{ c.value }}</span><template v-else>{{ c.value }}</template><small>{{ c.of }}</small></span><span :class="['bar', c.over && 'is-over']"><i :style="progress(c.part)"></i></span></button>
    </div></div>
    <div class="tabs"><div class="wrap"><div id="trip-tabs" class="od-rail" role="tablist" aria-label="行程内容">
      <button v-for="x in TABS" :id="'tab-' + x.id" :key="x.id" type="button" class="tab" role="tab" aria-controls="trip-panel" :aria-selected="S.tab === x.id ? 'true' : 'false'" :tabindex="S.tab === x.id ? 0 : -1" data-act="tab" :data-tab="x.id" @click="choose(x.id)"><AppIcon :name="x.icon" /><span>{{ x.label }}</span><span class="cnt" :data-cnt="x.id" :hidden="!counts[x.id]">{{ counts[x.id] || '' }}</span></button>
    </div></div></div>
    <div class="wrap"><section id="trip-panel" class="panel" role="tabpanel" :aria-labelledby="'tab-' + S.tab"><component :is="panels[S.tab]" :key="S.tab + S.tripRev" /></section></div>
  </template>
</template>
