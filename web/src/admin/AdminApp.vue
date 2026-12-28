<script setup>
import { onBeforeUnmount, onMounted } from 'vue';
import BrandLogo from '../shared/BrandLogo.vue';
import AdminDialog from './dialogs/AdminDialog.vue';
import AdminIcon from './components/AdminIcon.vue';
import AuthCard from './components/AuthCard.vue';
import ForbiddenCard from './components/ForbiddenCard.vue';
import OfflineCard from './components/OfflineCard.vue';
import EventsView from './views/EventsView.vue';
import ListView from './views/ListView.vue';
import OverviewView from './views/OverviewView.vue';
import SettingsView from './views/SettingsView.vue';
import { today } from './format.js';
import { hashChanged, loadView, navigate } from './nav.js';
import { authLost, setTheme, signOut } from './session.js';
import { S, TW, VIEWS } from './store.js';

const cards = { login: AuthCard, offline: OfflineCard, forbidden: ForbiddenCard };
const views = { overview: OverviewView, users: ListView, trips: ListView, destinations: ListView, events: EventsView, settings: SettingsView };
const fullDate = () => new Intl.DateTimeFormat('zh-CN', { dateStyle: 'full' }).format(new Date());

TW.onAuthLost(authLost);
onMounted(() => window.addEventListener('hashchange', hashChanged));
onBeforeUnmount(() => window.removeEventListener('hashchange', hashChanged));
</script>

<template>
  <div id="admin-boot" class="admin-boot" role="status" aria-live="polite" :hidden="S.phase !== 'boot'"><span class="admin-boot-mark" aria-hidden="true"><BrandLogo /></span><p>正在连接服务…</p></div>
  <div id="admin-auth" class="admin-auth" :hidden="!cards[S.phase]"><component :is="cards[S.phase]" v-if="cards[S.phase]" /></div>
  <div id="admin-shell" class="admin-shell" :hidden="S.phase !== 'ready'">
    <aside id="admin-sidebar" class="admin-sidebar" :data-open="S.navOpen ? 'true' : 'false'">
      <div class="admin-brand-row">
        <a class="admin-brand" href="index.html" aria-label="行程有谱，返回旅行前台"><BrandLogo /><span class="od-field"><strong>行程有谱</strong><small>管理后台</small></span></a>
        <button id="admin-menu-toggle" class="icon-btn admin-menu-toggle" type="button" data-action="toggle-nav" aria-label="展开管理导航" aria-controls="admin-nav" :aria-expanded="S.navOpen ? 'true' : 'false'" @click="S.navOpen = !S.navOpen"><AdminIcon name="menu" /></button>
      </div>
      <nav id="admin-nav" class="admin-nav" aria-label="管理导航"><button v-for="(meta, view) in VIEWS" :key="view" type="button" :data-nav="view" :aria-current="S.view === view ? 'page' : null" @click="navigate(view)"><AdminIcon :name="meta.icon" /><span>{{ meta.title }}</span></button></nav>
      <div class="admin-side-foot"><label class="field" for="admin-theme"><span class="label">外观</span><select id="admin-theme" class="select" :value="S.theme" @change="setTheme($event.target.value)"><option value="system">跟随系统</option><option value="light">浅色</option><option value="dark">深色</option></select></label></div>
    </aside>
    <div class="admin-content">
      <header class="admin-topbar">
        <div class="admin-crumb"><span>管理后台</span><span aria-hidden="true">/</span><strong id="admin-crumb">{{ VIEWS[S.view].title }}</strong><span id="admin-me" data-role="me">{{ S.phase === 'ready' ? S.me?.nickname || S.me?.account || '' : '' }}</span></div>
        <div class="admin-top-actions"><button id="admin-sign-out" type="button" class="btn btn-quiet" data-action="sign-out" @click="signOut">退出登录</button><a class="btn btn-ghost" href="index.html">返回前台<AdminIcon name="arrow" /></a></div>
      </header>
      <main id="admin-main" class="admin-main" tabindex="-1">
        <template v-if="S.phase === 'ready'">
          <section class="admin-heading"><div><h1 class="h1">{{ VIEWS[S.view].title }}</h1><p>{{ VIEWS[S.view].sub }}</p></div><time v-if="S.view === 'overview'" :datetime="today()">{{ fullDate() }}</time></section>
          <div v-if="S.conn?.mode === 'demo'" class="admin-notice" role="note"><AdminIcon name="info" /><span>本地演示：{{ S.view === 'events' || S.view === 'settings' ? '离线演示不支持接入设置与操作记录。' : '数据保存在当前浏览器，修改只影响本机。' }}</span></div>
          <section v-if="S.body.state === 'loading'" class="admin-panel"><div class="admin-empty" role="status"><p>{{ S.body.text || '正在加载…' }}</p></div></section>
          <section v-else-if="S.body.state === 'error'" class="admin-panel"><div class="admin-empty" role="alert"><AdminIcon name="info" /><h3>加载失败</h3><p>{{ S.body.text || '请求没有成功，请重试。' }}</p><button type="button" class="btn btn-quiet" data-action="reload" @click="loadView">重试</button></div></section>
          <component :is="views[S.view]" v-else :key="S.view" />
        </template>
      </main>
    </div>
  </div>
  <AdminDialog />
  <div id="admin-toast" :class="['toast', S.toast.on && 'is-on', S.toast.bad && 'is-bad']" role="status" aria-live="polite">{{ S.toast.text }}</div>
</template>
