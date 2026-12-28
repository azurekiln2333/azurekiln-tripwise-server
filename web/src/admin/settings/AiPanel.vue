<script setup>
import AdminField from '../components/AdminField.vue';
import SecretField from './SecretField.vue';
import SettingsPanel from './SettingsPanel.vue';
import TestResult from './TestResult.vue';
import { useSettingsForm } from './form.js';

const form = useSettingsForm('ai');
const { bind, busy, errors, result, test } = form;
</script>

<template>
  <SettingsPanel :form="form">
    <AdminField v-bind="bind('baseUrl')" label="API 地址" type="url" placeholder="https://api.openai.com/v1" hint="OpenAI 兼容 API 的基础地址，支持 HTTP 或 HTTPS。" />
    <div class="form-grid"><AdminField v-bind="bind('model')" label="模型" optional maxlength="200" placeholder="例如 gpt-4o-mini" /><AdminField v-bind="bind('timeoutMs')" label="请求超时（毫秒）" type="number" min="1000" max="120000" step="1" hint="1000–120000 毫秒，默认 60000 毫秒。" /></div>
    <SecretField id="ai-api-key" label="API Key" :form="form" :error="errors.apiKey" />
    <div id="ai-test-result"><TestResult :result="result" /></div>
    <template #actions><button type="button" class="btn btn-quiet" data-action="test-ai" :disabled="Boolean(busy)" @click="test">{{ busy === 'test' ? '正在测试…' : '测试连接' }}</button></template>
  </SettingsPanel>
</template>
