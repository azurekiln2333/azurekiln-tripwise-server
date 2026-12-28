<script setup>
import BrandLogo from '../../shared/BrandLogo.vue';
import AppIcon from './AppIcon.vue';
import AppNav from './AppNav.vue';
import { initial } from '../format.js';
import { go } from '../nav.js';
import { S } from '../store.js';
</script>

<template>
  <header class="topbar">
    <div class="wrap topbar-in">
      <button type="button" class="brand" data-go="home" aria-label="行程有谱 · 回到首页" @click="go('home')"><BrandLogo /><span>行程有谱</span></button>
      <AppNav id="nav-top" class="nav" />
      <div class="top-right">
        <button id="me-btn" type="button" class="me-btn" data-act="menu" aria-haspopup="true" :aria-expanded="S.menuOpen ? 'true' : 'false'" aria-controls="me-menu" :aria-label="'账号菜单:' + (S.user?.nickname || '')" @click="S.menuOpen = !S.menuOpen"><span class="avatar">{{ initial(S.user?.nickname) }}</span><span class="name">{{ S.user?.nickname }}</span><AppIcon name="down" /></button>
      </div>
    </div>
  </header>
</template>
