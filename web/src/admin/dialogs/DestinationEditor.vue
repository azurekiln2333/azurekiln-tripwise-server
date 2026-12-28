<script setup>
import AdminCheck from '../components/AdminCheck.vue';
import AdminField from '../components/AdminField.vue';
import EditorFrame from '../components/EditorFrame.vue';
import { lines } from '../format.js';
import { TW } from '../store.js';
import { useEditor } from './editor.js';

const props = defineProps({ id: { type: String, default: null }, item: { type: Object, required: true } });
const { id, item } = props;
const split = (text, separator) => text.split(separator).map((v) => v.trim()).filter(Boolean);
// 服务端的提示对应到哪个字段。
const FIELD_OF = [[/名称/, 'name'], [/id/, 'id'], [/标签/, 'tags'], [/亮点/, 'highlights'], [/同一天/, 'plan'], [/天数/, 'days']];

const editor = useEditor({
  ...(!id && { id: '' }),
  name: item.name || '', region: item.region || '', summary: item.summary || '', season: item.bestSeason || '',
  days: String(item.suggestedDays || 3), tags: (item.tags || []).join('、'), highlights: (item.highlights || []).join('\n'),
  plan: (item.dailyPlan || []).map((day) => (day || []).join('；')).join('\n'), published: Boolean(id) && item.published !== false,
}, {
  collect(v) {
    const value = {
      name: v.name, region: v.region, summary: v.summary, bestSeason: v.season, suggestedDays: Number(v.days),
      tags: split(v.tags, /[、,，]/), highlights: lines(v.highlights), dailyPlan: lines(v.plan).map((day) => split(day, /[；;]/)),
      published: v.published, ...(v.id && { id: v.id }),
    };
    const errors = {};
    if (value.id && !/^[a-z0-9-]{2,40}$/.test(value.id)) errors.id = '目的地 id 需为 2–40 位小写字母、数字或连字符';
    if (!value.name) errors.name = '请填写目的地名称';
    else if (value.name.length > 40) errors.name = '名称不能超过 40 个字';
    if (!value.region) errors.region = '请填写所属地区';
    if (!value.summary) errors.summary = '请填写目的地介绍';
    if (!Number.isInteger(value.suggestedDays) || value.suggestedDays < 1 || value.suggestedDays > 14) errors.days = '建议天数需为 1 至 14 的整数';
    if (value.tags.length > 8) errors.tags = '最多填写 8 个标签';
    return { value, errors };
  },
  save: (value) => (id ? TW.admin.destinations.update(id, value) : TW.admin.destinations.create(value)),
  saved: (value) => (value.published ? '已保存并发布' : '已保存为草稿'),
  fieldOf: (message) => FIELD_OF.find(([pattern]) => pattern.test(message))?.[1],
});
const { bind, values } = editor;
</script>

<template>
  <EditorFrame :title="id ? '编辑目的地' : '添加目的地'" :sub="id ? '修改介绍、标签与发布状态' : '新建默认保存为草稿'" :editor="editor" action="save-destination">
    <div v-if="!id" class="form-grid"><AdminField v-bind="bind('id')" label="目的地 id" optional maxlength="40" placeholder="例如 kyoto" hint="2–40 位小写字母、数字或连字符，留空由服务端生成。" /></div>
    <div class="form-grid"><AdminField v-bind="bind('name')" label="目的地名称" maxlength="40" /><AdminField v-bind="bind('region')" label="所属地区" maxlength="80" /></div>
    <AdminField v-bind="bind('summary')" label="目的地介绍" textarea maxlength="1000" />
    <div class="form-grid"><AdminField v-bind="bind('season')" label="最佳季节" optional maxlength="100" /><AdminField v-bind="bind('days')" label="建议天数" type="number" min="1" max="14" step="1" /></div>
    <AdminField v-bind="bind('tags')" label="标签" optional maxlength="120" hint="用顿号或中英文逗号分隔，最多 8 个。" />
    <AdminField v-bind="bind('highlights')" label="推荐亮点" optional textarea :rows="4" hint="每行一条。" />
    <AdminField v-bind="bind('plan')" label="每日安排" optional textarea :rows="5" hint="每行一天，同一天的活动用“；”分隔。" />
    <AdminCheck id="edit-published" v-model="values.published" label="发布到目的地目录" help="关闭时为草稿，前台目录与生成行程不展示。" />
  </EditorFrame>
</template>
