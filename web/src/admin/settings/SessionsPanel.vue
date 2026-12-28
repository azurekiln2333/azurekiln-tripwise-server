<script setup>
import { computed } from 'vue';
import AdminField from '../components/AdminField.vue';
import SettingsPanel from './SettingsPanel.vue';
import { useSettingsForm } from './form.js';

const form = useSettingsForm('sessions');
const { bind, draft } = form;
// 秒数不好读，随输入换算成小时或天。
const about = (value, unit) => {
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds > 0 ? (seconds / unit).toLocaleString('zh-CN', { maximumFractionDigits: 2 }) : '—';
};
const accessHint = computed(() => '单位秒，300–86400 秒；当前约 ' + about(draft.accessTokenTtl, 3600) + ' 小时。仅影响保存后新签发的令牌。');
const refreshHint = computed(() => '单位秒，3600–31536000 秒，且不得短于访问令牌；当前约 ' + about(draft.refreshTokenTtl, 86400) + ' 天。已有令牌到期时间不变。');
</script>

<template>
  <SettingsPanel :form="form"><div class="form-grid"><AdminField v-bind="bind('accessTokenTtl')" label="访问令牌有效期（秒）" type="number" min="300" max="86400" step="1" :hint="accessHint" /><AdminField v-bind="bind('refreshTokenTtl')" label="刷新令牌有效期（秒）" type="number" min="3600" max="31536000" step="1" :hint="refreshHint" /></div></SettingsPanel>
</template>
