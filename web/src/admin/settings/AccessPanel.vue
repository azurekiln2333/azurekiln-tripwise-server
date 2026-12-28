<script setup>
import AdminField from '../components/AdminField.vue';
import SettingsPanel from './SettingsPanel.vue';
import { useSettingsForm } from './form.js';

const form = useSettingsForm('access');
const { bind } = form;
</script>

<template>
  <SettingsPanel :form="form">
    <AdminField v-bind="bind('corsOrigins')" label="允许访问 API 的前端来源（CORS）" optional textarea :rows="4" hint="每行一个 HTTP(S) origin，例如 https://travel.example.com；最多 50 条，不含凭据、路径或通配符。留空允许所有来源（*）。" />
    <AdminField v-bind="bind('webApiOrigins')" label="网页允许连接的 API 来源（CSP）" optional textarea :rows="4" hint="每行一个 HTTP(S) origin；最多 50 条，不含凭据、路径或通配符。留空只允许同源连接；保存后重新加载网页生效。跨域 API 还需独立允许前端来源。" />
  </SettingsPanel>
</template>
