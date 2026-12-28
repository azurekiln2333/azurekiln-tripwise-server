<script setup>
import DialogFrame from './DialogFrame.vue';

// 编辑弹窗外框：错误汇总、保存按钮，以及输入框和下拉框里回车保存。
const props = defineProps({ title: { type: String, required: true }, sub: { type: String, required: true }, editor: { type: Object, required: true }, action: { type: String, required: true } });
const { summary, saving, submit, focus } = props.editor;
function enter(event) {
  if (event.isComposing || !/^(INPUT|SELECT)$/.test(event.target.tagName)) return;
  event.preventDefault();
  submit();
}
</script>

<template>
  <DialogFrame :title="title" :sub="sub" @enter="enter">
    <div id="admin-form-error" class="alert alert-bad admin-error-summary" role="alert" :hidden="!summary"><template v-if="summary"><strong>{{ summary.message }}</strong><button v-for="[name, text] in summary.items" :key="name" type="button" class="link-btn" data-action="focus-field" :data-target="'edit-' + name" @click="focus(name)">{{ text }}</button></template></div>
    <slot></slot>
    <template #action><button type="button" class="btn btn-primary" :data-action="action" :disabled="saving" @click="submit">{{ saving ? '正在保存…' : '保存' }}</button></template>
  </DialogFrame>
</template>
