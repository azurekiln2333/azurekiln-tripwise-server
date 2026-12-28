<script setup>
import AdminField from '../components/AdminField.vue';
import SecretField from './SecretField.vue';
import SettingsPanel from './SettingsPanel.vue';
import { useSettingsForm } from './form.js';

const form = useSettingsForm('huawei');
const { bind, errors } = form;
</script>

<template>
  <SettingsPanel :form="form">
    <AdminField v-bind="bind('clientId')" label="Client ID" optional autocomplete="off" hint="保存凭据后，还需在登录方式中开启华为账号登录。" />
    <SecretField id="huawei-client-secret" label="Client Secret" :form="form" :error="errors.clientSecret" />
    <details class="admin-details"><summary>高级地址</summary><div class="od-stack"><AdminField v-bind="bind('tokenUrl')" label="令牌地址" type="url" hint="仅支持 HTTPS；通常保留华为默认地址。" /><AdminField v-bind="bind('userInfoUrl')" label="用户信息地址" type="url" hint="仅支持 HTTPS；通常保留华为默认地址。" /></div></details>
  </SettingsPanel>
</template>
