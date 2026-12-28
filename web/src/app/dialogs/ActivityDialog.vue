<script setup>
import { computed, ref } from 'vue';
import { focusSoon } from '../../shared/focus.js';
import BusyButton from '../components/BusyButton.vue';
import ConfirmButton from '../components/ConfirmButton.vue';
import DialogHead from '../components/DialogHead.vue';
import FormAlert from '../components/FormAlert.vue';
import FormField from '../components/FormField.vue';
import ActivityFields from '../trip/ActivityFields.vue';
import { activityDraft, readActivity, useActivityForm, validateActivity } from '../trip/activity-form.js';
import { TYPE } from '../constants.js';
import { tripDays } from '../format.js';
import { toast, useBusy } from '../feedback.js';
import { closeDialog } from '../overlays.js';
import { cleanOrder, planningActTypes } from '../planning.js';
import { S, TW } from '../store.js';
import { clearOrder, findItem, tripPath } from '../trip.js';

const props = defineProps({ activityId: { type: String, required: true } });
const a = findItem('activities', props.activityId);
const type = ref(TYPE[a.type] ? a.type : 'sightseeing');
const day = ref(String(a.dayIndex));
const sub = '第 ' + (a.dayIndex + 1) + ' 天 · ' + TYPE[type.value].label;
const dayOptions = Array.from({ length: Math.max(tripDays(S.trip), a.dayIndex + 1) }, (_, i) => ({ value: i, label: '第 ' + (i + 1) + ' 天' }));
const typeOptions = planningActTypes().map((k) => ({ value: k, label: TYPE[k].label }));
const form = useActivityForm('ea', a.dayIndex, a);
const ticketOpen = computed(() => {
  const t = a.ticketInfo || {};
  return Boolean(t.price != null || t.validFrom || t.validUntil || t.reservationRequired);
});
const { busy, run } = useBusy();
const path = () => tripPath('/activities/' + encodeURIComponent(props.activityId));

/** 换类型时保留名称、备注和描述，其余字段回到已保存的内容。 */
function chooseType(next) {
  const { title, note, desc } = form.values;
  type.value = next;
  form.load(activityDraft(a.dayIndex, { ...a, title: title || a.title, note, description: desc }));
}
async function remove() {
  await TW.del(path());
  S.trip.activities = S.trip.activities.filter((x) => x.id !== props.activityId);
  cleanOrder(S.trip);
  clearOrder(S.day, a.dayIndex);
  closeDialog();
  focusSoon('#act-title');
  toast('安排已删除');
}
/** 换到另一天后，把它从原来那天的自定义顺序移到新一天的末尾。 */
function moveInOrder(from, to) {
  const order = S.trip.dayActivityOrder;
  if (!order || from === to) return;
  const ids = (key) => (Array.isArray(order[key]) ? order[key] : []);
  if (Array.isArray(order[from])) order[from] = ids(from).filter((id) => id !== props.activityId);
  if (!ids(to).includes(props.activityId)) order[to] = ids(to).concat(props.activityId);
}
function save() {
  if (busy.value) return;
  const errors = validateActivity(form, type.value);
  if (errors.length) { form.fail(errors.map((x) => x[1]).join('；')); return; }
  const from = a.dayIndex;
  const body = { ...readActivity(type.value, form.values), dayIndex: Number(day.value) };
  run(async () => {
    try {
      const { activity } = await TW.put(path(), body);
      const index = S.trip.activities.findIndex((x) => x.id === props.activityId);
      if (index >= 0) S.trip.activities[index] = activity;
      moveInOrder(from, activity.dayIndex);
      clearOrder(S.day, from, body.dayIndex);
      closeDialog();
      toast('安排已更新');
    } catch (e) {
      if (e.code !== 'session_expired') form.fail(e.message);
    }
  });
}
</script>

<template>
  <DialogHead title="编辑安排" :sub="sub" />
  <div class="dlg-body">
    <FormAlert id="ea-sum" :alert="form.alert.value" />
    <div class="form-grid">
      <FormField id="ea-day" v-model="day" label="所属天数" tag="select" :options="dayOptions" />
      <FormField id="ea-type" :model-value="type" label="节点类型" tag="select" :options="typeOptions" @update:model-value="chooseType" />
    </div>
    <div id="ea-fields"><ActivityFields :key="type" :type="type" :form="form" :ticket-open="ticketOpen" :submit="save" /></div>
    <ConfirmButton class="icon-btn" data-act="ea-delete" label="删除这个安排" :action="remove" />
  </div>
  <div class="dlg-foot"><button type="button" class="btn btn-quiet" data-act="dlg-close" @click="closeDialog">取消</button><BusyButton class="btn btn-primary" data-act="ea-save" :busy="busy" busy-text="保存中…" @click="save">保存</BusyButton></div>
</template>
