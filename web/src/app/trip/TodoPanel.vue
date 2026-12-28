<script setup>
import { computed, ref } from 'vue';
import { focusSoon } from '../../shared/focus.js';
import AppIcon from '../components/AppIcon.vue';
import BusyButton from '../components/BusyButton.vue';
import CheckButton from '../components/CheckButton.vue';
import ConfirmButton from '../components/ConfirmButton.vue';
import EmptyNote from '../components/EmptyNote.vue';
import FormField from '../components/FormField.vue';
import ProgressHead from './ProgressHead.vue';
import { QUICK_TODOS } from '../constants.js';
import { useBusy } from '../feedback.js';
import { required, useForm } from '../forms.js';
import { S, TW } from '../store.js';
import { deleteItem, toggleItem, tripPath } from '../trip.js';

const trip = computed(() => S.trip);
const quick = computed(() => QUICK_TODOS.filter((x) => !S.trip.todos.some((t) => t.title === x)));
const form = useForm('td', { title: '' }, { rules: { title: required('请填写待办内容') } });
const { busy, run } = useBusy();
const quickBusy = useBusy();
const picked = ref('');

async function create(title) {
  S.trip.todos.push((await TW.post(tripPath('/todos'), { title })).todo);
  focusSoon('#td-title');
}
function add() {
  if (busy.value || !form.validate(['title'])) return;
  run(async () => { await create(form.values.title.trim()); form.reset(); });
}
const addQuick = (title) => quickBusy.run(() => { picked.value = title; return create(title); });
</script>

<template>
  <div class="panel-grid">
    <div>
      <template v-if="trip.todos.length">
        <ProgressHead label="出发前准备" :items="trip.todos" />
        <div class="card list-card"><div v-for="x in trip.todos" :key="x.id" :class="['li', x.done && 'is-done']"><CheckButton data-act="toggle-todo" :data-id="x.id" :checked="x.done" :label="'完成:' + x.title" @click="toggleItem('todos', x.id, '/todos/', 'todo')" /><span class="item-title">{{ x.title }}</span><ConfirmButton class="icon-btn" data-act="del-todo" :data-id="x.id" :label="'删除待办:' + x.title" :action="() => deleteItem('todos', x.id, '/todos/', '#td-title', '待办已删除')" /></div></div>
      </template>
      <EmptyNote v-else icon="checks" title="出发前要做的事,都记在这里" text="签证、换汇、订票……做完一项勾一项。" />
    </div>
    <aside><div class="add-box">
      <h3 class="h3">新增待办</h3>
      <FormField v-bind="form.bind('title')" label="要做什么" sr-label placeholder="例如:兑换外币" maxlength="60" @enter="add" />
      <BusyButton class="btn btn-primary btn-block" data-act="add-todo" :busy="busy" busy-text="添加中…" @click="add"><AppIcon name="plus" /><span>添加</span></BusyButton>
      <div v-if="quick.length" class="od-stack"><span class="label">常用</span><div class="od-cluster"><BusyButton v-for="x in quick" :key="x" class="chip" data-act="add-todo-quick" :data-title="x" :busy="quickBusy.busy.value && picked === x" busy-text="添加中…" @click="addQuick(x)"><AppIcon name="plus" />{{ x }}</BusyButton></div></div>
    </div></aside>
  </div>
</template>
