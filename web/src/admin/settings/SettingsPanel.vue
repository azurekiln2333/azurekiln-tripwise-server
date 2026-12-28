<script setup>
// 一组设置的外框：标题、错误汇总、保存按钮，以及输入框里回车保存。
const props = defineProps({ form: { type: Object, required: true } });
const { group, title, error, busy, save } = props.form;
function enter(event) {
  if (event.isComposing || event.target.tagName !== 'INPUT') return;
  event.preventDefault();
  save();
}
</script>

<template>
  <section :id="'settings-' + group" class="admin-panel" @keydown.enter="enter">
    <header class="admin-panel-head"><h2>{{ title }}</h2></header>
    <div class="admin-panel-body">
      <slot></slot>
      <p :id="group + '-error'" class="err" role="alert" :hidden="!error">{{ error }}</p>
      <div class="admin-settings-actions"><slot name="actions"></slot><button type="button" class="btn btn-primary" :data-action="'save-' + group" :disabled="Boolean(busy)" @click="save">{{ busy === 'save' ? '正在保存…' : '保存' + title }}</button></div>
    </div>
  </section>
</template>
