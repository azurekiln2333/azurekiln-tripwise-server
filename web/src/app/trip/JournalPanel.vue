<script setup>
import { computed } from 'vue';
import { focusSoon } from '../../shared/focus.js';
import AppIcon from '../components/AppIcon.vue';
import BusyButton from '../components/BusyButton.vue';
import ConfirmButton from '../components/ConfirmButton.vue';
import EmptyNote from '../components/EmptyNote.vue';
import FormField from '../components/FormField.vue';
import { MOOD } from '../constants.js';
import { addDays, dateTime, monthDay, statusOf, tripDays, weekday } from '../format.js';
import { toast, useBusy } from '../feedback.js';
import { required, useForm } from '../forms.js';
import { S, TW } from '../store.js';
import { deleteItem, tripPath } from '../trip.js';

const groups = computed(() => {
  const days = new Map();
  S.trip.journal.forEach((entry) => days.set(entry.dayIndex, (days.get(entry.dayIndex) || []).concat(entry)));
  return [...days].sort((a, b) => a[0] - b[0]).map(([day, entries]) => ({ day, entries, date: addDays(S.trip.startDate, day) }));
});
const dayOptions = computed(() => Array.from({ length: tripDays(S.trip) }, (_, i) => ({
  value: i, label: '第 ' + (i + 1) + ' 天 · ' + monthDay(addDays(S.trip.startDate, i)),
})));
const status = statusOf(S.trip);
const defaultDay = status.k === 'ongoing' ? status.n - 1 : status.k === 'past' ? tripDays(S.trip) - 1 : 0;

const form = useForm('jn', { day: defaultDay, title: '', text: '' }, { rules: { text: required('日记内容不能为空') } });
const { busy, run } = useBusy();

function add() {
  if (busy.value || !form.validate(['text'])) return;
  const { day, title, text } = form.values;
  const body = { dayIndex: Number(day), text: text.trim(), mood: S.jnMood };
  if (title.trim()) body.title = title.trim();
  run(async () => {
    S.trip.journal.push((await TW.post(tripPath('/journal'), body)).entry);
    form.reset(['title', 'text']);
    focusSoon('#jn-text');
    toast('日记已保存');
  });
}
</script>

<template>
  <div class="panel-grid">
    <div>
      <EmptyNote v-if="!groups.length" icon="book" title="写下旅途里的小事" text="一天一篇也好,一句话也好,回来再看会很有意思。" />
      <template v-for="g in groups" :key="g.day">
        <div class="day-head"><b>D{{ g.day + 1 }}</b><span>{{ monthDay(g.date) }} {{ weekday(g.date) }}</span></div>
        <article v-for="j in g.entries" :key="j.id" class="entry">
          <div class="top"><b>{{ j.title || '无标题' }}</b><span class="tag tag-dot" :style="{ '--dot': 'var(--m-' + j.mood + ')' }">{{ MOOD[j.mood] || j.mood }}</span></div>
          <p class="text">{{ j.text }}</p>
          <div class="foot"><span>{{ j.createdAt ? '写于 ' + dateTime(j.createdAt) : '' }}</span><ConfirmButton class="icon-btn" data-act="del-journal" :data-id="j.id" label="删除这篇日记" :action="() => deleteItem('journal', j.id, '/journal/', '#jn-text', '日记已删除')" /></div>
        </article>
      </template>
    </div>
    <aside><div class="add-box">
      <h3 class="h3">写一篇</h3>
      <FormField v-bind="form.bind('day')" label="哪一天" tag="select" :options="dayOptions" />
      <div class="od-stack" style="--od-gap:6px"><span class="label">心情</span><div class="moods" role="group" aria-label="心情"><button v-for="(label, k) in MOOD" :key="k" type="button" class="chip" :style="{ '--dot': 'var(--m-' + k + ')' }" data-act="jn-mood" :data-mood="k" :aria-pressed="S.jnMood === k ? 'true' : 'false'" @click="S.jnMood = k">{{ label }}</button></div></div>
      <FormField v-bind="form.bind('title')" label="标题" opt placeholder="例如:早起看熊猫" maxlength="40" />
      <FormField v-bind="form.bind('text')" label="内容" tag="textarea" placeholder="今天发生了什么?" maxlength="2000" rows="5" />
      <BusyButton class="btn btn-primary btn-block" data-act="add-journal" :busy="busy" busy-text="保存中…" @click="add"><AppIcon name="check" /><span>保存日记</span></BusyButton>
    </div></aside>
  </div>
</template>
