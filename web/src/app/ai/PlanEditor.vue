<script setup>
import FormField from '../components/FormField.vue';
import { TYPE } from '../constants.js';
import { S } from '../store.js';

// 直接改写当前方案；保存或完成编辑时统一校验，不合格字段的 id 记在 S.ai.invalid。
defineEmits(['edit', 'save']);
defineProps({ plan: { type: Object, required: true } });
const types = Object.keys(TYPE).map((k) => ({ value: k, label: TYPE[k].label }));

const field = (id, target, key, empty = '') => ({
  id,
  modelValue: target[key] || '',
  invalid: S.ai.invalid === id,
  'onUpdate:modelValue': (value) => {
    target[key] = value || empty;
    if (value.trim() && S.ai.invalid === id) S.ai.invalid = null;
  },
});
</script>

<template>
  <article class="card itin">
    <header class="itin-head"><h2 class="h2">编辑生成结果</h2><p>修改后再保存，当前内容尚未创建为行程。</p></header>
    <div class="itin-days od-stack" style="--od-gap:24px">
      <FormField v-bind="field('ar-title', plan, 'title')" label="行程名称" maxlength="40" />
      <FormField v-bind="field('ar-destination', plan, 'destination')" label="目的地" maxlength="40" />
      <FormField v-bind="field('ar-overview', plan, 'overview')" label="行程介绍" tag="textarea" rows="3" maxlength="1000" />
      <section v-for="(day, di) in plan.days" :key="di" class="ai-edit-day">
        <h3 class="h3">第 {{ di + 1 }} 天</h3>
        <div v-for="(a, i) in day.activities" :key="i" class="ai-edit-activity">
          <div class="ai-edit-fields"><FormField v-bind="field('ar-' + di + '-' + i + '-time', a, 'time', null)" label="时间" type="time" /><FormField v-bind="field('ar-' + di + '-' + i + '-title', a, 'title')" :label="'安排 ' + (i + 1)" maxlength="120" /></div>
          <div class="form-grid"><FormField v-bind="field('ar-' + di + '-' + i + '-type', a, 'type')" label="类型" tag="select" :options="types" /><FormField v-bind="field('ar-' + di + '-' + i + '-note', a, 'note')" label="备注" opt maxlength="300" /></div>
        </div>
      </section>
    </div>
    <footer class="itin-foot"><button type="button" class="btn btn-ghost" data-act="ai-edit" @click="$emit('edit')">完成编辑</button><button type="button" class="btn btn-primary" data-act="ai-save" @click="$emit('save')">确认并保存</button></footer>
  </article>
</template>
