<script setup>
import { computed } from 'vue';
import { focusSoon } from '../../shared/focus.js';
import AppIcon from '../components/AppIcon.vue';
import BusyButton from '../components/BusyButton.vue';
import ConfirmButton from '../components/ConfirmButton.vue';
import EmptyNote from '../components/EmptyNote.vue';
import FormAlert from '../components/FormAlert.vue';
import FormField from '../components/FormField.vue';
import { BOOK, BOOK_ICON } from '../constants.js';
import { dateTime, validDateTime } from '../format.js';
import { toast, useBusy } from '../feedback.js';
import { required, useForm } from '../forms.js';
import { S, TW } from '../store.js';
import { deleteItem, tripPath } from '../trip.js';

const trip = computed(() => S.trip);
const titleHint = computed(() => (S.bkType === 'hotel' ? '例如:祇园町屋民宿' : S.bkType === 'other' ? '例如:冰河湖游船' : '例如:上海 → 大阪'));
const form = useForm('bk', { title: '', provider: '', conf: '', start: '', end: '', note: '' }, {
  rules: {
    title: required('请填写预订标题'),
    start: (v) => (!v || validDateTime(v) ? '' : '开始时间无效'),
    end: (v, all) => (!v ? '' : !validDateTime(v) ? '结束时间无效' : all.start && v < all.start ? '结束时间不能早于开始时间' : ''),
  },
  labels: { title: '预订标题', start: '开始时间', end: '结束时间' },
  onInput: (name, f) => { if (name === 'start' && f.values.end) f.check('end'); },
});
const { busy, run } = useBusy();

function add() {
  if (busy.value || !form.validate(['title', 'start', 'end'])) return;
  const v = form.values;
  const body = { type: S.bkType, title: v.title.trim() };
  if (v.provider.trim()) body.provider = v.provider.trim();
  if (v.conf.trim()) body.confirmationNo = v.conf.trim();
  if (v.note.trim()) body.note = v.note.trim();
  if (v.start) body.start = new Date(v.start).toISOString();
  if (v.end) body.end = new Date(v.end).toISOString();
  run(async () => {
    try {
      S.trip.bookings.push((await TW.post(tripPath('/bookings'), body)).booking);
      S.trip.bookings.sort((a, b) => String(a.start || '9999').localeCompare(String(b.start || '9999')));
      form.reset();
      focusSoon('#bk-title');
      toast('预订已保存');
    } catch (e) {
      if (e.code !== 'session_expired') form.fail(e.message);
    }
  });
}
async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('确认号已复制');
  } catch (e) {
    toast('复制没有成功,确认号是 ' + text, 'bad');
  }
}
</script>

<template>
  <div class="panel-grid">
    <div>
      <EmptyNote v-if="!trip.bookings.length" icon="ticket" title="机票、酒店、火车票都放这里" text="确认号随时一键复制,按出发时间自动排序。" />
      <article v-for="b in trip.bookings" :key="b.id" :class="['ticket', 'bk-' + b.type]">
        <div class="side"><AppIcon :name="BOOK_ICON[b.type] || 'ticket'" /><span>{{ BOOK[b.type] || '其他' }}</span></div>
        <div class="main">
          <div class="top"><div class="od-fill"><b>{{ b.title }}</b><span v-if="b.provider">{{ b.provider }}</span></div><ConfirmButton class="icon-btn" data-act="del-booking" :data-id="b.id" :label="'删除预订:' + b.title" :action="() => deleteItem('bookings', b.id, '/bookings/', '#bk-title', '预订已删除')" /></div>
          <div v-if="b.start || b.end" class="when"><div class="od-cell"><span>开始</span><span>{{ b.start ? dateTime(b.start) : '—' }}</span></div><span class="arrow"><AppIcon name="arrow" /></span><div class="od-cell"><span>结束</span><span>{{ b.end ? dateTime(b.end) : '—' }}</span></div></div>
          <div v-if="b.confirmationNo"><span class="conf"><span>确认号 {{ b.confirmationNo }}</span><button type="button" class="icon-btn" data-act="copy" :data-text="b.confirmationNo" aria-label="复制确认号" @click="copy(b.confirmationNo)"><AppIcon name="copy" /></button></span></div>
          <p v-if="b.note" class="bk-note">{{ b.note }}</p>
        </div>
      </article>
    </div>
    <aside><div class="add-box">
      <h3 class="h3">添加预订</h3>
      <FormAlert id="bk-sum" :alert="form.alert.value" />
      <div class="od-stack" style="--od-gap:6px"><span class="label">类型</span><div class="od-cluster" role="group" aria-label="预订类型"><button v-for="(label, k) in BOOK" :key="k" type="button" class="chip" data-act="bk-type" :data-type="k" :aria-pressed="S.bkType === k ? 'true' : 'false'" @click="S.bkType = k"><AppIcon :name="BOOK_ICON[k]" />{{ label }}</button></div></div>
      <FormField v-bind="form.bind('title')" label="标题" :placeholder="titleHint" maxlength="60" />
      <div class="form-grid">
        <FormField v-bind="form.bind('provider')" label="平台 / 公司" opt placeholder="例如:东方航空" maxlength="40" />
        <FormField v-bind="form.bind('conf')" label="确认号" opt placeholder="例如:M7QX2K" maxlength="40" autocapitalize="characters" />
      </div>
      <FormField v-bind="form.bind('start')" label="开始时间" type="datetime-local" opt />
      <FormField v-bind="form.bind('end')" label="结束时间" type="datetime-local" opt />
      <FormField v-bind="form.bind('note')" label="备注" opt placeholder="例如:含早餐" maxlength="80" />
      <BusyButton class="btn btn-primary btn-block" data-act="add-booking" :busy="busy" busy-text="保存中…" @click="add"><AppIcon name="plus" /><span>保存预订</span></BusyButton>
    </div></aside>
  </div>
</template>
