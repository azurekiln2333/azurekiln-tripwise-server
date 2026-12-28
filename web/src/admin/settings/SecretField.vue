<script setup>
import AdminCheck from '../components/AdminCheck.vue';
import AdminField from '../components/AdminField.vue';

// 密钥不回显：输入框永远从空开始，已保存时只提示「留空不修改」。
defineProps({ id: { type: String, required: true }, label: { type: String, required: true }, form: { type: Object, required: true }, error: { type: String, default: '' } });
</script>

<template>
  <AdminField :id="id" v-model="form.secret.value" :label="label" :error="error" optional type="password" autocomplete="new-password" :placeholder="form.draft.secretSaved ? '已保存，留空不修改' : '尚未设置'" hint="密钥不回显；留空保持已保存的值，填写新值则替换。" />
  <AdminCheck v-if="form.draft.secretSaved" :id="form.group + '-clear-secret'" v-model="form.draft.clearSecret" label="清除已保存的密钥" help="留空并勾选时清除；填写新值则优先替换。" />
</template>
