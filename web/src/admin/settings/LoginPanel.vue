<script setup>
import { computed, ref } from 'vue';
import AdminCheck from '../components/AdminCheck.vue';
import { S, TW, toast } from '../store.js';
import { inSettings, loginDraft } from './load.js';

defineEmits(['undo']);
const draft = computed(() => S.drafts.login);
const rows = computed(() => [
  ['password', '账号密码登录', '关闭后只能用 SSO 登录，请先确认已有一个可用的 SSO 管理员。', ''],
  ['register', '开放注册', '关闭后前台不再显示注册入口。', draft.value.password ? '' : ' 关闭账号密码登录后注册自动失效。'],
  ['huawei', '华为账号登录', '仅鸿蒙 App 内可用，网页端不支持。', draft.value.huawei && !S.settings.huaweiConfigured ? ' 服务端未配置华为凭据，请先在下方保存 Client ID 与 Client Secret。' : ''],
]);
const busy = ref(false);
const error = ref('');

/** 被拦下时界面必须回到服务端真实状态，不能停在“已关闭”的假象上。 */
function refuse(text) {
  error.value = text;
  S.drafts.login = loginDraft(S.settings.loginMethods);
}
async function save() {
  if (S.savingLogin) return;
  const next = { ...draft.value };
  error.value = '';
  if (!next.password && !S.drafts.sso.enabled) { refuse('关闭账号密码登录前请先开启 SSO 登录，否则将无法登录。'); return; }
  if (!next.password && !S.ssoAdmins.count) { refuse('还没有管理员通过 SSO 登录过，关闭账号密码登录会被服务端拒绝。请先用 SSO 登录一个管理员账号。'); return; }
  const seq = S.seq;
  S.savingLogin = busy.value = true;
  try {
    const result = await TW.admin.settings.updateLoginMethods(next);
    if (!inSettings(seq)) return;
    S.settings.loginMethods = result.loginMethods;
    S.settings.effectiveMethods = result.effectiveMethods;
    S.drafts.login = loginDraft(result.loginMethods);
    toast('登录方式已保存');
  } catch (e) {
    if (inSettings(seq)) error.value = e.message || '保存失败，请重试';
  } finally {
    S.savingLogin = busy.value = false;
  }
}
</script>

<template>
  <section id="settings-login" class="admin-panel">
    <header class="admin-panel-head"><h2>登录方式</h2></header>
    <div class="admin-panel-body">
      <div v-for="[key, label, help, reason] in rows" :key="key" class="admin-toggle-row"><AdminCheck :id="'login-' + key" v-model="draft[key]" :label="label" :help="help + reason" /></div>
      <p id="login-method-error" class="err" role="alert" :hidden="!error">{{ error }}</p>
      <div class="admin-settings-actions"><button type="button" class="btn btn-primary" data-action="save-login-methods" :disabled="busy" @click="save">{{ busy ? '正在保存…' : '保存登录方式' }}</button><button type="button" class="btn btn-quiet" data-action="undo-settings" @click="$emit('undo')">撤销修改</button></div>
    </div>
  </section>
</template>
