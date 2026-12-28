<script setup>
import { computed } from 'vue';
import { focusSoon } from '../../shared/focus.js';
import AppIcon from '../components/AppIcon.vue';
import BusyButton from '../components/BusyButton.vue';
import ConfirmButton from '../components/ConfirmButton.vue';
import EmptyNote from '../components/EmptyNote.vue';
import FormField from '../components/FormField.vue';
import { hue, initial, money, sum } from '../format.js';
import { toast, useBusy } from '../feedback.js';
import { useForm } from '../forms.js';
import { S, TW } from '../store.js';
import { tripPath } from '../trip.js';

const trip = computed(() => S.trip);
const spent = computed(() => sum(S.trip.expenses, (e) => e.amount));
const form = useForm('mb', { name: '' }, {
  rules: {
    name: (v) => (!v.trim() ? '请填写成员名字' : v.trim().length > 20 ? '名字不超过 20 个字'
      : S.trip.members.includes(v.trim()) ? '已经在同行名单里了' : ''),
  },
});
const { busy, run } = useBusy();
const joining = useBusy();

async function save(members, message) {
  S.trip = (await TW.put(tripPath('/members'), { members })).trip;
  focusSoon('#mb-name');
  toast(message);
}
const join = (name) => save(S.trip.members.concat(name), name + ' 已加入同行');
function add() {
  if (busy.value || !form.validate(['name'])) return;
  run(async () => { await join(form.values.name.trim()); form.reset(); });
}
</script>

<template>
  <div class="panel-grid">
    <div>
      <div v-if="trip.members.length" class="card" style="padding:6px 8px"><div class="members"><div v-for="(m, i) in trip.members" :key="m + i" class="member"><span class="avatar" :style="{ '--h': hue(m) }">{{ initial(m) }}</span><span class="od-fill"><b>{{ m }}</b><span v-if="m === S.user?.nickname" class="muted small"> · 我</span></span><ConfirmButton class="icon-btn" data-act="del-member" :data-i="i" :label="'移除 ' + m" confirm-text="确认移除" busy-text="移除中" :action="() => save(trip.members.filter((_, j) => j !== i), m + ' 已移出同行')"><AppIcon name="x" /></ConfirmButton></div></div></div>
      <EmptyNote v-else icon="users" title="一个人也很好" text="和朋友同行的话,把他们加进来,预算会自动算人均。" />
      <div v-if="trip.members.length > 1 && spent" class="alert" style="margin-top:16px"><AppIcon name="wallet" /><span>目前共花费 {{ money(spent) }},按 {{ trip.members.length }} 人平摊每人约 <b>{{ money(spent / trip.members.length) }}</b></span></div>
    </div>
    <aside><div class="add-box">
      <h3 class="h3">添加同行成员</h3>
      <FormField v-bind="form.bind('name')" label="名字" sr-label placeholder="例如:阿哲" maxlength="20" @enter="add" />
      <BusyButton class="btn btn-primary btn-block" data-act="add-member" :busy="busy" busy-text="添加中…" @click="add"><AppIcon name="plus" /><span>添加</span></BusyButton>
      <BusyButton v-if="S.user && !trip.members.includes(S.user.nickname)" class="btn btn-ghost btn-block" data-act="add-me" :busy="joining.busy.value" busy-text="添加中…" @click="joining.run(() => join(S.user.nickname))">把我自己加进去</BusyButton>
    </div></aside>
  </div>
</template>
