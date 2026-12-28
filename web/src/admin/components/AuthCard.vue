<script setup>
import { computed, ref } from 'vue';
import AdminIcon from './AdminIcon.vue';
import { signIn } from '../session.js';
import { S, TW, toast } from '../store.js';

const methods = computed(() => S.auth?.methods || { password: true });
const demo = computed(() => S.conn?.mode === 'demo');
const other = computed(() => methods.value.sso || methods.value.huawei);
const provider = computed(() => S.auth?.sso?.providerName || '统一身份认证');
const account = ref('');
const password = ref('');
const busy = ref(false);
const error = ref('');

async function submit() {
  if (busy.value) return;
  if (!account.value.trim() || !password.value) { error.value = '请输入账号和密码'; return; }
  busy.value = true;
  try { await signIn(account.value.trim(), password.value); }
  catch (e) { error.value = e.message || '登录失败，请重试'; }
  finally { busy.value = false; }
}
function enter(event) {
  if (event.isComposing) return;
  event.preventDefault();
  submit();
}
function huawei() {
  const text = '华为账号登录需要在鸿蒙 App 内拉起授权，网页版暂不支持，请使用其他登录方式。';
  if (methods.value.password) error.value = text; else toast(text, true);
}
</script>

<template>
  <div class="admin-auth-card">
    <div class="admin-auth-head"><h1>管理后台登录</h1><p>使用管理员账号登录后管理用户、行程与目的地。</p></div>
    <div v-if="S.notice" class="alert alert-warn" role="status"><AdminIcon name="info" /><span>{{ S.notice }}</span></div>
    <div v-if="demo" class="admin-auth-demo"><AdminIcon name="info" /><span>本地演示账号 <span class="mono">{{ TW.DEMO_ACCOUNT.account }}</span> / <span class="mono">{{ TW.DEMO_ACCOUNT.password }}</span></span></div>
    <div v-if="methods.password" class="od-stack admin-auth-fields">
      <div id="admin-login-error" class="alert alert-bad" role="alert" :hidden="!error">{{ error }}</div>
      <div class="field"><label for="admin-acc">账号</label><input id="admin-acc" v-model="account" class="input" type="text" autocomplete="username" inputmode="email" placeholder="手机号或邮箱" aria-describedby="admin-login-error" @keydown.enter="enter"></div>
      <div class="field"><label for="admin-pw">密码</label><input id="admin-pw" v-model="password" class="input" type="password" autocomplete="current-password" placeholder="至少 6 位" aria-describedby="admin-login-error" @keydown.enter="enter"></div>
      <button id="admin-login-submit" type="button" class="btn btn-primary btn-block" data-action="login-submit" :disabled="busy" @click="submit">{{ busy ? '正在登录…' : '登录' }}</button>
    </div>
    <p v-if="methods.password && other" class="admin-auth-or"><span>或</span></p>
    <button v-if="methods.sso" type="button" :class="['btn', methods.password ? 'btn-ghost' : 'btn-primary', 'btn-block']" data-action="login-sso" @click="TW.ssoLogin('/admin')"><AdminIcon name="key" /><span>使用 {{ provider }} 登录</span></button>
    <button v-if="methods.huawei" type="button" class="btn btn-ghost btn-block" data-action="login-huawei" @click="huawei"><AdminIcon name="users" /><span>华为账号登录</span></button>
    <p v-if="!methods.password && !other" class="hint" role="status">当前没有可用的登录方式，请联系管理员</p>
    <p v-if="demo" class="hint">演示模式下登录只校验本浏览器内的演示账号。</p>
    <p v-else-if="methods.password" class="hint">首次部署时，初始管理员账号和密码打印在服务启动日志里（Docker：<span class="mono">docker compose logs tripwise</span>）。</p>
    <p class="admin-auth-foot"><a class="link-btn" href="index.html">返回旅行前台</a></p>
  </div>
</template>
