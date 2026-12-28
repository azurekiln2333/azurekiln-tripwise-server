<script setup>
import { computed } from 'vue';
import { focusSoon } from '../../shared/focus.js';
import AppIcon from '../components/AppIcon.vue';
import BusyButton from '../components/BusyButton.vue';
import ConfirmButton from '../components/ConfirmButton.vue';
import EmptyNote from '../components/EmptyNote.vue';
import FormAlert from '../components/FormAlert.vue';
import FormField from '../components/FormField.vue';
import { CAT } from '../constants.js';
import { money, progress, sum } from '../format.js';
import { toast, useBusy } from '../feedback.js';
import { positive, required, useForm } from '../forms.js';
import { S, TW } from '../store.js';
import { deleteItem, tripPath } from '../trip.js';

const trip = computed(() => S.trip);
const spent = computed(() => sum(S.trip.expenses, (e) => e.amount));
const over = computed(() => Boolean(S.trip.budget && spent.value > S.trip.budget));
const byCategory = computed(() => Object.keys(CAT)
  .map((k) => ({ k, amount: sum(S.trip.expenses.filter((e) => e.category === k), (e) => e.amount) }))
  .filter((x) => x.amount > 0).sort((a, b) => b.amount - a.amount));
const status = computed(() => {
  const { budget } = S.trip;
  if (!budget) return '还没有设置预算,设一个总额,超支时会提醒你。';
  return over.value ? '已超支 ' + money(spent.value - budget)
    : '还剩 ' + money(budget - spent.value) + ',已用 ' + Math.round((spent.value / budget) * 100) + '%';
});
const categoryOptions = Object.keys(CAT).map((k) => ({ value: k, label: CAT[k].label }));

const budgetForm = useForm('bd', { amount: '' }, { rules: { amount: positive('预算需为大于 0 的数字') } });
const form = useForm('exp', { title: '', amount: '', cat: 'food' }, {
  rules: { title: required('请填写花费项目'), amount: positive('金额需为大于 0 的数字') },
  labels: { title: '花费项目', amount: '金额' },
});
const saving = useBusy();
const { busy, run } = useBusy();

function saveBudget() {
  if (saving.busy.value || !budgetForm.validate(['amount'])) return;
  saving.run(async () => {
    S.trip = (await TW.put(tripPath('/budget'), { budget: Number(budgetForm.values.amount) })).trip;
    budgetForm.reset();
    focusSoon('#bd-amount');
    toast('预算已设为 ' + money(S.trip.budget));
  });
}
async function clearBudget() {
  S.trip = (await TW.put(tripPath('/budget'), { budget: null })).trip;
  focusSoon('#bd-amount');
  toast('预算已清除');
}
function add() {
  if (busy.value || !form.validate(['title', 'amount'])) return;
  run(async () => {
    const { title, amount, cat } = form.values;
    const { expense } = await TW.post(tripPath('/expenses'), { title: title.trim(), amount: Number(amount), category: cat });
    S.trip.expenses.push(expense);
    form.reset(['title', 'amount']);
    focusSoon('#exp-title');
    toast('记下了 ' + money(expense.amount));
  });
}
</script>

<template>
  <div class="panel-grid">
    <div>
      <div class="card card-pad budget-top">
        <span class="eyebrow">已花费</span>
        <div class="budget-figure"><span class="num">{{ money(spent) }}</span><span v-if="trip.budget" class="of">/ 预算 {{ money(trip.budget) }}</span></div>
        <span v-if="trip.budget" :class="['bar', over && 'is-over']"><i :style="progress(spent / trip.budget)"></i></span>
        <div class="od-cluster"><span :class="over ? 'badge badge-warn' : 'muted small'">{{ status }}</span><span v-if="trip.members.length > 1 && spent" class="badge"><AppIcon name="users" />人均 {{ money(spent / trip.members.length) }} · {{ trip.members.length }} 人</span></div>
        <div class="inline-form">
          <FormField v-bind="budgetForm.bind('amount')" :label="trip.budget ? '调整预算(元)' : '设置预算(元)'" type="number" :placeholder="trip.budget ? String(trip.budget) : '例如:8000'" min="1" step="100" inputmode="decimal" @enter="saveBudget" />
          <BusyButton class="btn btn-primary" data-act="set-budget" style="margin-top:26px" :busy="saving.busy.value" busy-text="保存中…" @click="saveBudget">保存预算</BusyButton>
          <ConfirmButton v-if="trip.budget" class="btn btn-quiet" data-act="clear-budget" style="margin-top:26px" confirm-text="确认清除" busy-text="清除中…" :action="clearBudget">清除预算</ConfirmButton>
        </div>
      </div>
      <div v-if="byCategory.length" class="card card-pad od-stack" style="--od-gap:14px;margin-top:16px">
        <h3 class="h3">花在哪儿</h3>
        <div class="stack" role="img" aria-label="各分类花费占比"><i v-for="x in byCategory" :key="x.k" :style="{ '--c': 'var(--c-' + x.k + ')', flex: x.amount + ' 1 0' }"></i></div>
        <ul class="legend"><li v-for="x in byCategory" :key="x.k" :style="{ '--c': 'var(--c-' + x.k + ')' }"><span class="sw"></span><span>{{ CAT[x.k].label }}</span><span class="amt">{{ money(x.amount) }}</span><span class="pct">{{ Math.round((x.amount / spent) * 100) }}%</span></li></ul>
      </div>
      <div v-if="trip.expenses.length" class="card" style="margin-top:16px;padding:6px 8px">
        <div v-for="e in trip.expenses" :key="e.id" class="exp-row" :style="{ '--c': 'var(--c-' + e.category + ')' }"><span class="cat-ic"><AppIcon :name="CAT[e.category]?.icon || 'more'" /></span><span class="od-fill"><b class="od-truncate">{{ e.title }}</b><span class="muted small">{{ CAT[e.category]?.label || e.category }}</span></span><span class="amt">{{ money(e.amount) }}</span><ConfirmButton class="icon-btn" data-act="del-expense" :data-id="e.id" :label="'删除花费:' + e.title" :action="() => deleteItem('expenses', e.id, '/expenses/', '#exp-title', '花费已删除')" /></div>
      </div>
      <div v-else style="margin-top:16px"><EmptyNote icon="wallet" title="还没有记账" text="机票、住宿、吃饭……花一笔记一笔。" /></div>
    </div>
    <aside><div class="add-box">
      <h3 class="h3">记一笔</h3>
      <FormAlert id="exp-sum" :alert="form.alert.value" />
      <FormField v-bind="form.bind('title')" label="花费项目" placeholder="例如:往返机票" maxlength="40" @enter="add" />
      <div class="form-grid">
        <FormField v-bind="form.bind('amount')" label="金额(元)" type="number" placeholder="0" min="0.01" step="0.01" inputmode="decimal" @enter="add" />
        <FormField v-bind="form.bind('cat')" label="分类" tag="select" :options="categoryOptions" />
      </div>
      <BusyButton class="btn btn-primary btn-block" data-act="add-expense" :busy="busy" busy-text="记录中…" @click="add"><AppIcon name="plus" /><span>记下这笔</span></BusyButton>
    </div></aside>
  </div>
</template>
