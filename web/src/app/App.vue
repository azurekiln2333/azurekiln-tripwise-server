<script setup>
import { onBeforeUnmount, onMounted } from 'vue';
import BrandLogo from '../shared/BrandLogo.vue';
import AccountMenu from './components/AccountMenu.vue';
import AppDialog from './components/AppDialog.vue';
import AppIcon from './components/AppIcon.vue';
import AppNav from './components/AppNav.vue';
import AppTopbar from './components/AppTopbar.vue';
import CreateMenu from './components/CreateMenu.vue';
import ShareDialog from '../share/ShareDialog.vue';
import AiView from './views/AiView.vue';
import DestView from './views/DestView.vue';
import DestsView from './views/DestsView.vue';
import ErrorNotice from './views/ErrorNotice.vue';
import HomeView from './views/HomeView.vue';
import LoginView from './views/LoginView.vue';
import SkeletonView from './views/SkeletonView.vue';
import TripView from './views/TripView.vue';
import TripsView from './views/TripsView.vue';
import { handleError } from './feedback.js';
import { restoreHistory, route } from './nav.js';
import { armedButton, disarm } from './overlays.js';
import { S, TW } from './store.js';

const views = { home: HomeView, trips: TripsView, trip: TripView, dests: DestsView, dest: DestView, ai: AiView, error: ErrorNotice };

// 在捕获阶段判断：按钮自己的处理会立刻重绘界面，冒泡到这里时原按钮可能已经不在页面里。
function click(event) {
  if (S.menuOpen && !event.target.closest('#me-menu') && !event.target.closest('#me-btn')) S.menuOpen = false;
  const action = event.target.closest('[data-act],[data-go]');
  if (action && !action.disabled && armedButton.value && action !== armedButton.value) disarm();
}
function keydown(event) {
  if (event.key === 'Escape' && S.menuOpen) {
    S.menuOpen = false;
    document.getElementById('me-btn').focus();
    return;
  }
  // 页签组：左右方向键、Home、End 切换并激活。
  const tab = event.target;
  if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key) || tab.getAttribute?.('role') !== 'tab') return;
  const tabs = [...tab.parentElement.querySelectorAll('[role="tab"]')];
  const step = event.key === 'ArrowRight' ? 1 : -1;
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (tabs.indexOf(tab) + step + tabs.length) % tabs.length;
  event.preventDefault();
  tabs[next].focus();
  tabs[next].click();
}

// 演示数据保存在浏览器里：回到本页，或别的标签页（如管理后台）改动后重新读取。
let refreshTimer;
function refreshDemo() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(async () => {
    if (!S.conn || S.conn.mode !== 'demo' || document.visibilityState === 'hidden') return;
    if (document.querySelector('dialog[open]')) return;
    TW.reloadDemo();
    S.catalog = null;
    if (!S.user || S.phase !== 'app') return;
    try {
      const user = await TW.me();
      if (document.querySelector('dialog[open]')) return;
      S.user = user;
      route();
    } catch (e) { handleError(e); }
  }, 80);
}
const storage = (event) => { if (event.key === 'tw.demo.changed') refreshDemo(); };

const listeners = [
  [document, 'click', click, true], [document, 'keydown', keydown], [document, 'visibilitychange', refreshDemo],
  [window, 'popstate', restoreHistory], [window, 'hashchange', restoreHistory],
  [window, 'focus', refreshDemo], [window, 'storage', storage],
];
onMounted(() => listeners.forEach(([target, type, fn, capture]) => target.addEventListener(type, fn, capture)));
onBeforeUnmount(() => listeners.forEach(([target, type, fn, capture]) => target.removeEventListener(type, fn, capture)));
</script>

<template>
  <div id="boot" role="status" aria-live="polite" :hidden="S.phase !== 'boot'">
    <div class="od-stack">
      <span class="logo"><BrandLogo /> 行程有谱 </span>
      <p id="boot-msg" class="muted pulse">正在连接服务…</p>
    </div>
  </div>

  <div id="login" :hidden="S.phase !== 'login'"><LoginView v-if="S.phase === 'login'" :key="S.loginRev" /></div>

  <div id="app" :hidden="S.phase !== 'app'">
    <AppTopbar />
    <div id="me-menu" class="menu" :hidden="!S.menuOpen"><AccountMenu v-if="S.user" :key="S.menuRev" /></div>
    <main id="main" class="main" tabindex="-1" :aria-busy="S.loading ? 'true' : null">
      <template v-if="S.user && S.screen">
        <SkeletonView v-if="S.screen.name === 'skeleton'" :view="S.screen.view" />
        <div v-else :key="S.screen.key" class="view-enter"><component :is="views[S.screen.name]" :error="S.screen.error || undefined" /></div>
      </template>
    </main>
    <AppNav id="nav-bottom" class="tabbar" />
  </div>

  <CreateMenu />
  <AppDialog />
  <ShareDialog />
  <div id="toast" :class="['toast', S.toast.on && 'is-on', S.toast.bad && 'is-bad']" role="status" aria-live="polite"><template v-if="S.toast.text"><AppIcon :name="S.toast.bad ? 'alert' : 'check'" /><span>{{ S.toast.text }}</span></template></div>
</template>
