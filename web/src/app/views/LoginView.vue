<script setup>
import { computed, ref } from 'vue';
import BrandLogo from '../../shared/BrandLogo.vue';
import { focusSoon } from '../../shared/focus.js';
import AppIcon from '../components/AppIcon.vue';
import BusyButton from '../components/BusyButton.vue';
import ConnCard from '../components/ConnCard.vue';
import FormAlert from '../components/FormAlert.vue';
import FormField from '../components/FormField.vue';
import { useBusy } from '../feedback.js';
import { accountRule, useForm } from '../forms.js';
import { showLogin, signIn } from '../session.js';
import { S, TW } from '../store.js';

const methods = computed(() => S.auth?.methods || {});
const register = computed(() => Boolean(S.authMode === 'register' && methods.value.password && methods.value.register));
const other = computed(() => methods.value.sso || methods.value.huawei);
const demo = computed(() => S.conn?.mode === 'demo');

const form = useForm('lf', { ...S.lf }, {
  rules: {
    nick: (v) => (!v.trim() ? '请输入昵称' : v.trim().length > 20 ? '昵称不能超过 20 个字' : ''),
    acc: accountRule,
    pw: (v) => (v.length < 6 ? '密码至少 6 位' : ''),
  },
  labels: { nick: '昵称', acc: '账号', pw: '密码' },
  // 切换登录 / 注册或重新检测连接会重建表单，已填内容要留着。
  onInput: (name, f) => { S.lf[name] = f.values[name]; },
});
const { busy, run } = useBusy();
const showPassword = ref(false);
const huaweiNote = ref(false);

function switchMode(mode) {
  S.authMode = mode;
  S.loginNotice = null;
  showLogin();
  focusSoon('#login [data-act="auth-mode"][data-mode="' + mode + '"]');
}
function fillDemo() {
  S.lf.acc = TW.DEMO_ACCOUNT.account;
  S.lf.pw = TW.DEMO_ACCOUNT.password;
  Object.assign(form.values, { acc: S.lf.acc, pw: S.lf.pw });
  Object.assign(form.errors, { acc: '', pw: '' });
  form.alert.value = null;
  focusSoon('#login [data-act="auth-submit"]');
}
function submit() {
  if (busy.value || !form.validate(register.value ? ['nick', 'acc', 'pw'] : ['acc', 'pw'])) return;
  const { nick, acc, pw } = form.values;
  run(async () => {
    try {
      await signIn(register.value, { nick: nick.trim(), acc: acc.trim(), pw });
    } catch (e) {
      if (e.code === 'account_exists') form.errors.acc = e.message;
      else if (e.code === 'invalid_grant') form.errors.pw = e.message;
      else form.fail(e.message);
    }
  });
}
</script>

<template>
  <section class="login-art"><span class="logo"><BrandLogo />行程有谱</span><div><h1>把旅行安排好。</h1><p>规划每天的安排，整理清单、预订和开销。</p></div></section>
  <main class="login-main"><div class="login-card">
    <div class="od-stack" style="--od-gap:6px"><h2 class="h2">{{ register ? '创建账号' : '欢迎回来' }}</h2><p class="muted">{{ register ? '注册后会自动登录' : '登录后继续规划你的旅程' }}</p></div>
    <div v-if="S.loginNotice" class="alert alert-warn" role="status"><AppIcon name="info" /><span>{{ S.loginNotice }}</span></div>
    <div v-if="methods.password && methods.register" class="seg" role="tablist" aria-label="登录或注册">
      <button type="button" role="tab" :aria-selected="register ? 'false' : 'true'" :tabindex="register ? -1 : 0" data-act="auth-mode" data-mode="login" @click="switchMode('login')">登录</button>
      <button type="button" role="tab" :aria-selected="register ? 'true' : 'false'" :tabindex="register ? 0 : -1" data-act="auth-mode" data-mode="register" @click="switchMode('register')">注册</button>
    </div>
    <ConnCard />
    <div v-if="demo && !register" class="demo-hint"><AppIcon name="info" /><span class="od-fill">演示账号 <span class="mono">{{ TW.DEMO_ACCOUNT.account }}</span> / <span class="mono">{{ TW.DEMO_ACCOUNT.password }}</span></span><button type="button" class="btn btn-ghost" data-act="fill-demo" @click="fillDemo">一键填入</button></div>
    <div v-if="methods.password" class="od-stack" style="--od-gap:16px">
      <FormAlert id="lf-sum" :alert="form.alert.value" />
      <FormField v-if="register" v-bind="form.bind('nick')" label="昵称" placeholder="旅伴们怎么称呼你" maxlength="20" autocomplete="nickname" @enter="submit" />
      <FormField v-bind="form.bind('acc')" label="账号" placeholder="手机号或邮箱" autocomplete="username" inputmode="email" @enter="submit" />
      <FormField v-bind="form.bind('pw')" label="密码" wrap="pw-wrap" :type="showPassword ? 'text' : 'password'" placeholder="至少 6 位" :autocomplete="register ? 'new-password' : 'current-password'" @enter="submit">
        <button type="button" class="icon-btn" data-act="pw-toggle" :aria-pressed="showPassword ? 'true' : 'false'" :aria-label="showPassword ? '隐藏密码' : '显示密码'" @click="showPassword = !showPassword"><AppIcon :name="showPassword ? 'eyeoff' : 'eye'" /></button>
      </FormField>
      <BusyButton class="btn btn-primary btn-block" data-act="auth-submit" :busy="busy" :busy-text="register ? '正在注册…' : '正在登录…'" @click="submit">{{ register ? '注册并登录' : '登录' }}</BusyButton>
    </div>
    <div v-if="methods.password && other" class="or">或</div>
    <button v-if="methods.sso" type="button" :class="['btn', methods.password ? 'btn-ghost' : 'btn-primary', 'btn-block']" data-act="sso-login" @click="TW.ssoLogin('/')"><AppIcon name="key" /><span>使用 {{ S.auth.sso?.providerName || '统一身份认证' }} 登录</span></button>
    <template v-if="methods.huawei">
      <button type="button" class="btn btn-ghost btn-block" data-act="huawei" @click="huaweiNote = true"><AppIcon name="user" /><span>华为账号登录</span></button>
      <p id="huawei-note" class="hint" :role="huaweiNote ? 'status' : null" :hidden="!huaweiNote">华为账号登录需要在鸿蒙 App 内拉起授权，网页版暂不支持，请使用其他登录方式。</p>
    </template>
    <p v-if="S.auth && !methods.password && !other" class="hint" role="status">当前没有可用的登录方式，请联系管理员</p>
  </div></main>
</template>
