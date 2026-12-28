<script setup>
import BusyButton from '../components/BusyButton.vue';
import DialogHead from '../components/DialogHead.vue';
import FormAlert from '../components/FormAlert.vue';
import FormField from '../components/FormField.vue';
import { TIMES } from '../constants.js';
import { addDays, diffDays, guessType, localToday, parseMembers, validDate } from '../format.js';
import { toast, useBusy } from '../feedback.js';
import { required, useForm } from '../forms.js';
import { go, setTitle } from '../nav.js';
import { closeDialog } from '../overlays.js';
import { S, TW } from '../store.js';
import { tripPath } from '../trip.js';

// mode: new 手动创建 / edit 编辑 / plan 从推荐路线(planFrom)或 AI 方案(acts)创建。
const props = defineProps({
  mode: { type: String, required: true },
  trip: { type: Object, default: () => ({}) },
  preset: { type: Object, default: () => ({}) },
  acts: { type: Array, default: null },
  planFrom: { type: Object, default: null },
});
const { trip, preset } = props;
const editing = props.mode === 'edit';
const start = trip.startDate || preset.startDate || addDays(localToday(), 14);
const previousMembers = (trip.members || []).slice();

const form = useForm('tf', {
  title: trip.title || preset.title || '',
  dest: trip.destination || preset.destination || '',
  start,
  end: trip.endDate || preset.endDate || addDays(start, 2),
  budget: trip.budget != null ? String(trip.budget) : preset.budget || '',
  members: previousMembers.join('、'),
  note: trip.note || preset.note || '',
}, {
  rules: {
    title: required('请填写行程名称'),
    dest: required('请填写目的地'),
    start: (v) => (validDate(v) ? '' : '请选择出发日期'),
    end: (v, all) => (!validDate(v) ? '请选择返回日期' : validDate(all.start) && v < all.start ? '返回日期不能早于出发日期' : ''),
    budget: (v) => (!v.trim() || (Number.isFinite(Number(v)) && Number(v) > 0) ? '' : '预算需为大于 0 的数字'),
  },
  labels: { title: '行程名称', dest: '目的地', start: '出发日期', end: '返回日期', budget: '预算' },
  onInput: (name, f) => { if (name === 'start' && f.dirty.has('end')) f.check('end'); },
});
const { busy, run } = useBusy();

const heading = editing ? '编辑行程' : props.mode === 'plan' ? '保存为行程' : '手动创建行程';
const sub = editing ? '修改名称、日期、预算或备注'
  : props.mode !== 'plan' ? '先填基本信息,安排、待办、行李之后再加'
    : props.acts ? '会同时导入 ' + props.acts.length + ' 项安排' : '会按推荐路线自动导入每天的安排';
const busyText = editing ? '保存中…' : props.acts?.length || props.planFrom ? '正在创建行程…' : '创建中…';

/** 推荐路线转成每日安排；超过路线天数的日子留空。 */
function routeActivities(dest, days) {
  return dest.dailyPlan.slice(0, Math.min(days, 14)).flatMap((titles, dayIndex) => titles
    .map((title, i) => ({ dayIndex, title, time: TIMES[i], type: guessType(title) })));
}

async function update(body, members) {
  S.trip = (await TW.put(tripPath(), body)).trip;
  if (members.join('\u0000') !== previousMembers.join('\u0000')) {
    const res = await TW.put(tripPath('/members'), { members });
    if (res && res.trip) S.trip = res.trip;
    else S.trip.members = members;
  }
  closeDialog();
  S.tripRev += 1;
  setTitle(S.trip.title);
  toast('行程已更新');
}
async function create(body) {
  const activities = props.planFrom ? routeActivities(props.planFrom, diffDays(body.startDate, body.endDate) + 1) : props.acts || [];
  if (activities.length) body.activities = activities;
  const { trip: created } = await TW.post('/api/trips', body);
  closeDialog();
  go('trip', { id: created.id });
  toast(activities.length ? '行程已创建,导入了 ' + activities.length + ' 项安排' : '行程已创建');
}

function save() {
  if (busy.value || !form.validate(['title', 'dest', 'start', 'end', 'budget'])) return;
  const { values } = form;
  const members = parseMembers(values.members);
  const budget = values.budget.trim();
  const body = {
    title: values.title.trim(), destination: values.dest.trim(),
    startDate: values.start, endDate: values.end, note: values.note.trim(),
  };
  if (members.length) body.members = members;
  if (editing) body.budget = budget ? Number(budget) : null;
  else if (budget) body.budget = Number(budget);
  run(async () => {
    try { await (editing ? update(body, members) : create(body)); }
    catch (e) { if (e.code !== 'session_expired') form.fail(e.message); }
  });
}
</script>

<template>
  <DialogHead :title="heading" :sub="sub" />
  <div class="dlg-body">
    <FormAlert id="tf-sum" :alert="form.alert.value" />
    <FormField v-bind="form.bind('title')" label="行程名称" placeholder="例如:京都 · 初冬红叶" maxlength="40" @enter="save" />
    <FormField v-bind="form.bind('dest')" label="目的地" placeholder="例如:京都" maxlength="40" list="dl-dests" @enter="save" />
    <datalist id="dl-dests"><option v-for="d in S.catalog || []" :key="d.id" :value="d.name"></option></datalist>
    <div class="form-grid">
      <FormField v-bind="form.bind('start')" label="出发日期" type="date" />
      <FormField v-bind="form.bind('end')" label="返回日期" type="date" />
    </div>
    <FormField v-bind="form.bind('budget')" label="预算(元)" type="number" opt placeholder="例如:8000" min="1" step="100" inputmode="decimal" @enter="save" />
    <FormField v-bind="form.bind('members')" label="同行人" opt placeholder="例如:林夏、阿哲" hint="多人用顿号或逗号隔开" maxlength="200" />
    <FormField v-bind="form.bind('note')" label="备注" tag="textarea" opt placeholder="这次旅行想要什么感觉?" maxlength="200" rows="3" />
  </div>
  <div class="dlg-foot"><button type="button" class="btn btn-quiet" data-act="dlg-close" @click="closeDialog">取消</button><BusyButton class="btn btn-primary" data-act="tf-save" :busy="busy" :busy-text="busyText" @click="save">{{ editing ? '保存修改' : '创建行程' }}</BusyButton></div>
</template>
