<script setup>
import { computed, ref } from 'vue';
import { focusSoon } from '../../shared/focus.js';
import AppIcon from '../components/AppIcon.vue';
import BusyButton from '../components/BusyButton.vue';
import EmptyNote from '../components/EmptyNote.vue';
import FormAlert from '../components/FormAlert.vue';
import ActivityFields from './ActivityFields.vue';
import TimelineItem from './TimelineItem.vue';
import { activityDraft, readActivity, useActivityForm, validateActivity } from './activity-form.js';
import { TIMES, TYPE } from '../constants.js';
import { addDays, dotDate, guessType, monthDay, placeOf, tripDays, weekday } from '../format.js';
import { toast, useBusy } from '../feedback.js';
import { conflictsForDay, currentDay, planningActTypes, savedPlaces } from '../planning.js';
import { S, TW } from '../store.js';
import { addActivity, clearOrder, moveActivity, orderedForDay, tripPath } from '../trip.js';

const trip = computed(() => S.trip);
const days = computed(() => tripDays(S.trip));
const day = computed(() => currentDay(S.trip));
const chips = computed(() => Array.from({ length: days.value }, (_, i) => {
  const date = addDays(S.trip.startDate, i);
  const count = S.trip.activities.filter((a) => a.dayIndex === i).length;
  return { day: i, title: 'D' + (i + 1), text: dotDate(date) + ' ' + weekday(date) + (count ? ' · ' + count + ' 项' : '') };
}));
const outside = computed(() => S.trip.activities.filter((a) => a.dayIndex >= days.value).length);
const date = computed(() => (day.value === 'out' ? null : addDays(S.trip.startDate, day.value)));
const list = computed(() => orderedForDay(S.trip, day.value));
const own = computed(() => list.value.filter((a) => a.dayIndex === day.value).map((a) => a.id));
const done = computed(() => list.value.filter((a) => a.done).length);
const conflicts = computed(() => conflictsForDay(S.trip, day.value));

function show(value) {
  S.day = value;
  focusSoon('[data-act="day"][data-day="' + value + '"]');
}

/* ---------- 调整顺序 ---------- */
const movingUp = useBusy();
const movingDown = useBusy();
const move = (id, delta) => (delta < 0 ? movingUp : movingDown).run(() => moveActivity(id, day.value, delta));

const picked = ref(null);
const swapDays = computed(() => Array.from({ length: days.value }, (_, i) => i).filter((i) => i !== day.value));
const swapTarget = computed({
  get: () => (swapDays.value.includes(picked.value) ? picked.value : swapDays.value[0]),
  set: (value) => { picked.value = Number(value); },
});
const swapping = useBusy();
const swap = () => swapping.run(async () => {
  const from = day.value;
  const to = swapTarget.value;
  S.trip = (await TW.post(tripPath('/days/swap'), { dayA: from, dayB: to })).trip;
  clearOrder(from, to);
  show(to);
  toast('已交换第 ' + (from + 1) + ' 天与第 ' + (to + 1) + ' 天');
});

/* ---------- 添加安排 ---------- */
const type = computed(() => (TYPE[S.actType] ? S.actType : 'sightseeing'));
const form = useActivityForm('act', day.value);
const { busy, run } = useBusy();
const suggesting = useBusy();

function chooseType(next) {
  S.actType = next;
  form.load(activityDraft(day.value, { title: form.values.title }));
}
function add() {
  if (busy.value) return;
  const errors = validateActivity(form, type.value);
  form.alert.value = errors.length ? {
    title: '请修正 ' + errors.length + ' 处',
    items: errors.map(([name, text]) => ({ id: form.id(name), text })),
  } : null;
  if (errors.length) return;
  const body = { dayIndex: day.value, ...readActivity(type.value, form.values) };
  run(async () => {
    await addActivity(body);
    form.load({ ...activityDraft(day.value), 'tk-currency': form.values['tk-currency'] });
    focusSoon('#act-title');
  });
}
const suggestion = computed(() => {
  const id = placeOf(S.trip.destination);
  const dest = id && S.catalog ? S.catalog.find((d) => d.id === id) : null;
  if (!dest || day.value === 'out') return null;
  const plan = dest.dailyPlan[day.value];
  const titles = (plan || dest.highlights).filter((x) => !S.trip.activities.some((a) => a.title === x));
  return titles.length ? { heading: dest.name + '推荐 · ' + (plan ? '第 ' + (day.value + 1) + ' 天路线' : '必去亮点'), titles } : null;
});
const addSuggestion = (title) => suggesting.run(async () => {
  picking.value = title;
  const taken = S.trip.activities.filter((a) => a.dayIndex === day.value).map((a) => a.time);
  const time = TIMES.find((x) => !taken.includes(x));
  await addActivity({ dayIndex: day.value, title, type: guessType(title), ...(time && { time }) });
});
const picking = ref('');
</script>

<template>
  <div class="days od-rail" aria-label="选择第几天">
    <button v-for="c in chips" :key="c.day" type="button" class="day-chip" data-act="day" :data-day="c.day" :aria-pressed="day === c.day ? 'true' : 'false'" @click="show(c.day)"><b>{{ c.title }}</b><span>{{ c.text }}</span></button>
    <button v-if="outside" type="button" class="day-chip" data-act="day" data-day="out" :aria-pressed="day === 'out' ? 'true' : 'false'" @click="show('out')"><b>日期外</b><span>{{ outside }} 项</span></button>
  </div>
  <datalist id="dl-trip-places"><option v-for="name in savedPlaces(trip)" :key="name" :value="name"></option></datalist>
  <div class="panel-grid">
    <div>
      <div class="section-head">
        <div><h2 class="h2">{{ day === 'out' ? '日期范围外的安排' : '第 ' + (day + 1) + ' 天' }}</h2><p class="muted small">{{ date ? monthDay(date) + ' ' + weekday(date) : '这些安排的天数超出了当前行程日期,可以编辑行程把日期放宽' }}</p></div>
        <div class="od-cluster" style="--od-gap:8px;align-items:center">
          <div v-if="day !== 'out' && days > 1" class="day-swap"><label class="sr-only" for="day-swap-target">交换到哪一天</label><select id="day-swap-target" v-model="swapTarget" class="select" aria-label="交换到哪一天"><option v-for="i in swapDays" :key="i" :value="i">第 {{ i + 1 }} 天</option></select><BusyButton class="btn btn-ghost" data-act="swap-day" :data-day="day" :busy="swapping.busy.value" busy-text="交换中…" @click="swap">与所选日交换</BusyButton></div>
          <span v-if="list.length" :class="['badge', done === list.length && 'badge-ok']">{{ done }}/{{ list.length }} 已完成</span>
        </div>
      </div>
      <div v-if="conflicts.length" class="conflict-banner" role="status"><AppIcon name="alert" /><div><strong>有 {{ conflicts.length }} 处时间可能重叠</strong><ul><li v-for="(c, i) in conflicts" :key="i">{{ c.message }}</li></ul></div></div>
      <div v-if="list.length" class="timeline"><TimelineItem v-for="a in list" :key="a.id" :trip="trip" :activity="a" :day="day" :position="own.indexOf(a.id)" :count="own.length" @move="move(a.id, $event)" /></div>
      <EmptyNote v-else icon="list" title="这一天还空着" text="在右侧添加安排,或者点推荐路线里的地点。" />
    </div>
    <aside><template v-if="day !== 'out'">
      <div class="add-box">
        <h3 class="h3">添加到第 {{ day + 1 }} 天</h3>
        <div class="node-types od-cluster" role="group" aria-label="路线点类型"><button v-for="k in planningActTypes()" :key="k" type="button" class="chip" data-act="act-type" :data-type="k" :aria-pressed="S.actType === k ? 'true' : 'false'" @click="chooseType(k)"><AppIcon :name="TYPE[k].icon" />{{ TYPE[k].label }}</button></div>
        <FormAlert id="act-sum" :alert="form.alert.value" />
        <div id="act-fields"><ActivityFields :key="type" :type="type" :form="form" ticket-open :submit="add" /></div>
        <BusyButton class="btn btn-primary btn-block" data-act="add-activity" :busy="busy" busy-text="添加中…" @click="add"><AppIcon name="plus" /><span>添加安排</span></BusyButton>
      </div>
      <div v-if="suggestion" class="card card-pad suggest"><h3 class="h3">{{ suggestion.heading }}</h3><p class="muted small">点一下就加进这一天</p><div class="od-cluster"><button v-for="(x, i) in suggestion.titles" :key="x" type="button" class="chip" data-act="add-suggest" :data-title="x" :data-i="i" :disabled="suggesting.busy.value && picking === x" @click="addSuggestion(x)"><AppIcon name="plus" />{{ x }}</button></div></div>
    </template></aside>
  </div>
</template>
