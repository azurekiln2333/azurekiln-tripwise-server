<script setup>
import { computed } from 'vue';
import { focusSoon } from '../../shared/focus.js';
import AppIcon from '../components/AppIcon.vue';
import BusyButton from '../components/BusyButton.vue';
import CheckButton from '../components/CheckButton.vue';
import ConfirmButton from '../components/ConfirmButton.vue';
import EmptyNote from '../components/EmptyNote.vue';
import FormField from '../components/FormField.vue';
import ProgressHead from './ProgressHead.vue';
import { PACKING_TEMPLATE } from '../constants.js';
import { toast, useBusy } from '../feedback.js';
import { useForm } from '../forms.js';
import { S, TW } from '../store.js';
import { deleteItem, toggleItem, tripPath } from '../trip.js';

const trip = computed(() => S.trip);
const missing = computed(() => PACKING_TEMPLATE.filter((x) => !S.trip.packing.some((p) => p.name === x)).length);
const form = useForm('pk', { name: '' }, {
  rules: { name: (v) => (!v.trim() ? '请填写行李名称' : S.trip.packing.some((p) => p.name === v.trim()) ? '该行李已存在' : '') },
});
const { busy, run } = useBusy();
const filling = useBusy();

function add() {
  if (busy.value || !form.validate(['name'])) return;
  run(async () => {
    try {
      S.trip.packing.push((await TW.post(tripPath('/packing'), { name: form.values.name.trim() })).item);
      form.reset();
      focusSoon('#pk-name');
    } catch (e) {
      if (e.status !== 409) throw e;
      form.errors.name = e.message;
    }
  });
}
const fill = () => filling.run(async () => {
  const before = S.trip.packing.length;
  S.trip = (await TW.post(tripPath('/packing/template'))).trip;
  focusSoon('#pk-name');
  const added = S.trip.packing.length - before;
  toast(added ? '补上了 ' + added + ' 件常用物品' : '常用物品都已经在清单里了');
});
</script>

<template>
  <div class="panel-grid">
    <div>
      <template v-if="trip.packing.length">
        <ProgressHead label="已装箱" :items="trip.packing" />
        <div class="card list-card"><div class="pack-grid"><div v-for="x in trip.packing" :key="x.id" :class="['li', x.done && 'is-done']"><CheckButton data-act="toggle-pack" :data-id="x.id" :checked="x.done" :label="'已装好:' + x.name" @click="toggleItem('packing', x.id, '/packing/', 'item')" /><span class="item-title">{{ x.name }}</span><ConfirmButton class="icon-btn" data-act="del-pack" :data-id="x.id" :label="'删除行李:' + x.name" :action="() => deleteItem('packing', x.id, '/packing/', '#pk-name', '已从清单移除')" /></div></div></div>
      </template>
      <EmptyNote v-else icon="luggage" title="行李清单还是空的" text="先用常用模板补齐 10 件必带物品,再按需增减。"><BusyButton class="btn btn-primary" data-act="pack-template" :busy="filling.busy.value" busy-text="补齐中…" @click="fill"><AppIcon name="checks" /><span>按模板补齐</span></BusyButton></EmptyNote>
    </div>
    <aside>
      <div class="add-box">
        <h3 class="h3">加一件行李</h3>
        <FormField v-bind="form.bind('name')" label="物品名称" sr-label placeholder="例如:转换插头" maxlength="40" @enter="add" />
        <BusyButton class="btn btn-primary btn-block" data-act="add-pack" :busy="busy" busy-text="添加中…" @click="add"><AppIcon name="plus" /><span>添加</span></BusyButton>
      </div>
      <div v-if="trip.packing.length" class="card card-pad od-stack" style="--od-gap:10px"><h3 class="h3">常用模板</h3><p class="muted small">{{ missing ? '还差 ' + missing + ' 件常用物品,一键补上,已有的不会重复。' : '常用的 10 件都已在清单里了。' }}</p><BusyButton class="btn btn-ghost" data-act="pack-template" :busy="filling.busy.value" busy-text="补齐中…" :disabled="!missing" @click="fill"><AppIcon name="checks" /><span>按模板补齐</span></BusyButton></div>
    </aside>
  </div>
</template>
