<script setup>
import AppIcon from './AppIcon.vue';
import BusyButton from './BusyButton.vue';
import { initial } from '../format.js';
import { useBusy } from '../feedback.js';
import { go } from '../nav.js';
import { openAccount, openConfirm } from '../overlays.js';
import { reconnect, resetDemo, setTheme, signOut } from '../session.js';
import { S } from '../store.js';

const THEMES = [['system', '跟随系统', 'monitor'], ['light', '浅色', 'sun'], ['dark', '深色', 'moon']];
const checking = useBusy();
const leaving = useBusy();

function openChat() {
  S.ai.pane = 'chat';
  go('ai');
}
function confirmReset() {
  S.menuOpen = false;
  openConfirm({
    title: '重置演示数据?',
    text: '你在演示模式里新建或修改的行程、收藏都会被清掉,恢复成初始示例,并需要重新登录。',
    ok: '重置',
    danger: true,
    onOk: resetDemo,
  });
}
</script>

<template>
  <div class="menu-head"><span class="avatar avatar-lg">{{ initial(S.user.nickname) }}</span><div class="od-fill"><strong>{{ S.user.nickname }}</strong><span>{{ S.user.account }}</span></div></div>
  <div class="menu-sep"></div>
  <BusyButton class="menu-item" data-act="reconnect" :busy="checking.busy.value" busy-text="检测中…" @click="checking.run(() => reconnect(null, false))"><AppIcon name="refresh" /><span>重新检测连接</span></BusyButton>
  <button type="button" class="menu-item" data-act="account" @click="openAccount"><AppIcon name="key" /><span>账号信息</span></button>
  <button type="button" class="menu-item" data-act="open-chat" @click="openChat"><AppIcon name="chat" /><span>旅行问答</span></button>
  <a v-if="S.user.role === 'admin'" class="menu-item" href="/admin"><AppIcon name="monitor" /><span>管理后台</span></a>
  <div class="menu-sep"></div>
  <div class="menu-label">外观</div>
  <div class="seg" role="group" aria-label="主题"><button v-for="[theme, label, icon] in THEMES" :key="theme" type="button" data-act="theme" :data-theme="theme" :aria-pressed="S.theme === theme ? 'true' : 'false'" @click="setTheme(theme)"><AppIcon :name="icon" /><span>{{ label }}</span></button></div>
  <div class="menu-sep"></div>
  <button v-if="S.conn.mode === 'demo'" type="button" class="menu-item" data-act="reset-demo" @click="confirmReset"><AppIcon name="refresh" /><span>重置演示数据</span></button>
  <BusyButton class="menu-item danger" data-act="logout" :busy="leaving.busy.value" busy-text="正在退出…" @click="leaving.run(signOut)"><AppIcon name="logout" /><span>退出登录</span></BusyButton>
</template>
