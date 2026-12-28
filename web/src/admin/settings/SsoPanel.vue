<script setup>
import { computed, nextTick, reactive, ref } from 'vue';
import AdminCheck from '../components/AdminCheck.vue';
import AdminField from '../components/AdminField.vue';
import TestResult from './TestResult.vue';
import { S, TW, toast } from '../store.js';
import { inSettings } from './load.js';
import { callbackHint, ssoDraft, ssoErrors, ssoPayload, testError } from './sso.js';

defineEmits(['undo']);
const draft = computed(() => S.drafts.sso);
const derived = computed(() => S.settings.callbackUrl || '');
const secret = ref(''); // 只存在于输入框，保存成功后清空
const errors = reactive({});
const error = ref('');
const busy = ref(''); // '' | save | test
const result = ref(null);
const callback = ref(null);
const customAtStart = draft.value.customCallback;

/** 切换自定义回调只影响回调地址本身，不动其他还没保存的输入。 */
async function toggleCustom(custom) {
  draft.value.customCallback = custom;
  draft.value.callbackUrl = custom ? derived.value : '';
  errors['sso-callback'] = '';
  await nextTick();
  if (custom) callback.value.focus();
}
function invalid() {
  const found = ssoErrors(draft.value);
  const first = Object.keys(found)[0];
  Object.keys(errors).forEach((id) => { errors[id] = ''; });
  Object.assign(errors, found);
  error.value = first ? '请修正以下字段后重试。' : '';
  if (first) document.getElementById(first).focus();
  return Boolean(first);
}
async function test() {
  if (busy.value || S.savingLogin || invalid()) return;
  const seq = S.seq;
  busy.value = 'test';
  let outcome = null;
  try {
    const res = await TW.admin.settings.testSso(ssoPayload(draft.value, secret.value));
    outcome = res?.ok
      ? { ok: true, text: '连接成功：' + (res.issuer || draft.value.issuer) + '（授权端点 ' + (res.authorizationEndpoint || '未知') + '）' }
      : { ok: false, text: '连接失败：' + testError(res) };
  } catch (e) {
    if (e.status === 404 || e.code === 'not_found') { if (inSettings(seq)) error.value = '服务端尚未支持 SSO 设置，请升级服务端后重试。'; }
    else outcome = { ok: false, text: '连接失败：' + (e.message || '未知错误') };
  } finally {
    busy.value = '';
  }
  if (inSettings(seq)) result.value = outcome;
}
async function save() {
  if (busy.value || S.savingLogin || invalid()) return;
  const seq = S.seq;
  S.savingLogin = true;
  busy.value = 'save';
  try {
    const { sso } = await TW.admin.settings.updateSso(ssoPayload(draft.value, secret.value));
    if (!inSettings(seq)) return;
    S.settings.sso = sso;
    S.settings.effectiveMethods.sso = sso.enabled === true && sso.configured === true;
    S.drafts.sso = ssoDraft(sso);
    secret.value = '';
    result.value = null;
    toast('SSO 设置已保存');
  } catch (e) {
    if (inSettings(seq)) error.value = e.message || '保存失败，请重试';
  } finally {
    S.savingLogin = false;
    busy.value = '';
  }
}
async function copy() {
  const input = callback.value;
  if (!input.value) { toast('还没有回调地址', true); return; }
  try {
    await navigator.clipboard.writeText(input.value);
    toast('回调地址已复制');
  } catch (e) {
    input.select();
    toast('请手动复制已选中的地址');
  }
}
</script>

<template>
  <section id="settings-sso" class="admin-panel">
    <header class="admin-panel-head"><h2>SSO 提供方</h2></header>
    <div class="admin-panel-body">
      <AdminCheck id="sso-enabled" v-model="draft.enabled" label="开启 SSO 登录" help="开启后登录页会显示“使用 {提供方} 登录”按钮。" />
      <div class="form-grid"><AdminField id="sso-name" v-model="draft.providerName" label="显示名称" :error="errors['sso-name']" maxlength="40" placeholder="例如 公司统一认证" /><AdminField id="sso-issuer" v-model="draft.issuer" label="Issuer" type="url" :error="errors['sso-issuer']" placeholder="https://login.example.com" /></div>
      <div class="form-grid">
        <AdminField id="sso-client-id" v-model="draft.clientId" label="Client ID" :error="errors['sso-client-id']" autocomplete="off" />
        <div class="field"><label for="sso-client-secret">Client Secret</label><input id="sso-client-secret" v-model="secret" class="input" type="password" autocomplete="new-password" :placeholder="draft.secretSaved ? '已保存，留空不修改' : '未设置（公共客户端可留空）'" aria-describedby="sso-client-secret-hint"><p id="sso-client-secret-hint" class="hint">密钥只在保存时提交一次，页面与服务端响应都不会回显明文。</p><AdminCheck v-if="draft.secretSaved" id="sso-clear-secret" v-model="draft.clearSecret" label="清除已保存的密钥" help="切换为公共客户端或重新配置时使用。" /></div>
      </div>
      <div class="form-grid"><AdminField id="sso-scope" v-model="draft.scope" label="Scope" placeholder="openid profile email" /></div>
      <div class="field">
        <label for="sso-callback">回调地址</label>
        <div class="admin-copy-row"><input id="sso-callback" ref="callback" class="input" type="url" :value="draft.customCallback ? draft.callbackUrl : derived" :readonly="!draft.customCallback" :aria-invalid="errors['sso-callback'] ? 'true' : null" placeholder="https://你的域名/api/auth/oidc/callback" aria-describedby="sso-callback-hint sso-callback-error" @input="draft.callbackUrl = $event.target.value"><button type="button" class="btn btn-quiet" data-action="copy-callback" @click="copy">复制</button></div>
        <p id="sso-callback-hint" class="hint">{{ callbackHint(derived, draft.customCallback) }}</p><p id="sso-callback-error" class="err" :hidden="!errors['sso-callback']">{{ errors['sso-callback'] }}</p>
        <details class="admin-details" :open="customAtStart"><summary>自定义回调地址</summary><AdminCheck id="sso-custom-callback" :model-value="draft.customCallback" label="使用自定义回调地址" help="勾选后可以直接编辑上面的地址。反向代理改了对外域名时使用。" @update:model-value="toggleCustom" /></details>
      </div>
      <AdminCheck id="sso-auto-create" v-model="draft.autoCreateUsers" label="自动创建用户" help="首次 SSO 登录时自动建号（不会按邮箱关联已有本地账号）。" />
      <div class="form-grid"><AdminField id="sso-domains" v-model="draft.allowedEmailDomains" label="允许的邮箱域名" optional textarea hint="每行一条；留空表示不限制域名。" /><AdminField id="sso-admin-subjects" v-model="draft.adminSubjects" label="管理员 Subject" optional textarea hint="每行一条，命中即授予管理员。" /></div>
      <AdminField id="sso-admin-emails" v-model="draft.adminEmails" label="管理员邮箱" optional textarea hint="每行一条，需邮箱已验证。" />
      <div id="sso-test-result"><TestResult :result="result" /></div>
      <p id="sso-error" class="err" role="alert" :hidden="!error">{{ error }}</p>
      <div class="admin-settings-actions"><button type="button" class="btn btn-quiet" data-action="test-sso" :disabled="busy === 'test'" @click="test">{{ busy === 'test' ? '正在测试…' : '测试连接' }}</button><button type="button" class="btn btn-primary" data-action="save-sso" :disabled="busy === 'save'" @click="save">{{ busy === 'save' ? '正在保存…' : '保存 SSO 设置' }}</button><button type="button" class="btn btn-quiet" data-action="undo-settings" @click="$emit('undo')">撤销修改</button></div>
    </div>
  </section>
</template>
