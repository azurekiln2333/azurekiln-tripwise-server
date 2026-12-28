<script setup>
import AdminField from '../components/AdminField.vue';
import EditorFrame from '../components/EditorFrame.vue';
import { dateOnly, isDate, today } from '../format.js';
import { TW } from '../store.js';
import { useEditor } from './editor.js';

const props = defineProps({ id: { type: String, default: null }, item: { type: Object, required: true }, owners: { type: Array, required: true } });
const { id, item, owners } = props;

const editor = useEditor({
  title: item.title || '', user: item.owner?.id || owners[0].value, destination: item.destination || '',
  start: dateOnly(item.startDate || today()), end: dateOnly(item.endDate || today()),
  budget: item.budget == null ? '' : String(item.budget), note: item.note || '',
}, {
  collect(v) {
    const budget = v.budget === '' ? null : Number(v.budget);
    const errors = {};
    if (!v.title) errors.title = '请填写行程名称';
    else if (v.title.length > 100) errors.title = '行程名称不能超过 100 个字';
    if (!v.destination) errors.destination = '请填写目的地';
    if (!isDate(v.start)) errors.start = '请选择有效的出发日期';
    if (!isDate(v.end)) errors.end = '请选择有效的返回日期';
    else if (isDate(v.start) && v.end < v.start) errors.end = '返回日期不能早于出发日期';
    if (!owners.some((option) => option.value === v.user)) errors.user = '请选择归属用户';
    if (budget !== null && !(Number.isFinite(budget) && budget > 0)) errors.budget = '预算需为大于 0 的数字';
    return { value: { title: v.title, userId: v.user, destination: v.destination, startDate: v.start, endDate: v.end, note: v.note, budget }, errors };
  },
  save: (value) => (id ? TW.admin.trips.update(id, value) : TW.admin.trips.create(value)),
});
const { bind } = editor;
</script>

<template>
  <EditorFrame :title="id ? '编辑行程' : '新建行程'" :sub="id ? '可修改基础字段或转移归属' : '为指定用户创建一段新行程'" :editor="editor" action="save-trip">
    <AdminField v-bind="bind('title')" label="行程名称" maxlength="100" />
    <AdminField v-bind="bind('user')" label="归属用户" :options="owners" hint="选择其他账号即把这段行程转移给该用户。" />
    <AdminField v-bind="bind('destination')" label="目的地" maxlength="80" />
    <div class="form-grid"><AdminField v-bind="bind('start')" label="出发日期" type="date" /><AdminField v-bind="bind('end')" label="返回日期" type="date" /></div>
    <AdminField v-bind="bind('budget')" label="预算（元）" optional type="number" min="0.01" step="0.01" inputmode="decimal" />
    <AdminField v-bind="bind('note')" label="行程备注" optional textarea maxlength="2000" />
  </EditorFrame>
</template>
