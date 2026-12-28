<script setup>
import { computed } from 'vue';
import { focusSoon } from '../../shared/focus.js';
import AppIcon from './AppIcon.vue';
import BusyButton from './BusyButton.vue';
import FormField from './FormField.vue';
import { useBusy } from '../feedback.js';
import { useForm } from '../forms.js';
import { reconnect } from '../session.js';
import { S, TW } from '../store.js';

// 同源服务连接正常时什么都不显示；离线、演示或自定义地址时给出可操作的入口。
const conn = computed(() => S.conn || {});
const quiet = computed(() => conn.value.mode === 'remote' && conn.value.sameOrigin && !conn.value.explicitBase && S.auth);
const customAddress = computed(() => location.protocol === 'file:' || conn.value.explicitBase);

const form = useForm('api', { base: S.conn?.base || TW.DEFAULT_BASE }, {
  rules: { base: (v) => (/^https?:\/\/[^\s/]+/i.test(v.trim()) ? '' : '请输入以 http:// 或 https:// 开头的地址') },
});
const checking = useBusy();
const demoing = useBusy();
const leaving = useBusy();
const connecting = useBusy();

function openAddress() {
  S.connOpen = true;
  focusSoon('#api-base');
}
function connect() {
  if (connecting.busy.value || !form.validate(['base'])) return;
  connecting.run(() => reconnect(form.values.base.trim().replace(/\/+$/, ''), true));
}
</script>

<template>
  <div v-if="!quiet" id="conn-card" class="conn-card">
    <div v-if="conn.mode === 'offline'" class="conn-row"><span class="od-fill"><strong>未连接服务</strong><span class="sub">无法连接 {{ conn.base.replace(/^https?:\/\//, '') }}，请稍后重试</span></span></div>
    <p v-if="conn.mode === 'demo'" class="hint">演示数据只保存在当前浏览器，不会同步到服务端。</p>
    <BusyButton class="btn btn-ghost" data-act="reconnect-login" :busy="checking.busy.value" busy-text="检测中…" @click="checking.run(() => reconnect(null, true))"><AppIcon name="refresh" /><span>重新检测</span></BusyButton>
    <BusyButton v-if="conn.mode === 'offline'" class="btn btn-ghost" data-act="use-demo" :busy="demoing.busy.value" busy-text="检测中…" @click="demoing.run(() => reconnect('demo', true))">使用离线演示</BusyButton>
    <BusyButton v-if="conn.mode === 'demo'" class="btn btn-ghost" data-act="leave-demo" :busy="leaving.busy.value" busy-text="检测中…" @click="leaving.run(() => reconnect('remote', true))">连接真实服务</BusyButton>
    <div v-if="customAddress && S.connOpen" class="conn-base">
      <FormField v-bind="form.bind('base')" label="服务地址" sr-label :placeholder="TW.DEFAULT_BASE" inputmode="url" autocomplete="off" @enter="connect" />
      <BusyButton class="btn" data-act="connect-base" :busy="connecting.busy.value" busy-text="检测中…" @click="connect">连接</BusyButton>
    </div>
    <div v-else-if="customAddress"><button type="button" class="link-btn" data-act="conn-open" @click="openAddress">连接其他地址<AppIcon name="right" /></button></div>
  </div>
</template>
