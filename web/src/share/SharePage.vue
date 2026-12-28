<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watchEffect } from 'vue';
import BaseIcon from '../shared/BaseIcon.vue';
import BrandLogo from '../shared/BrandLogo.vue';
import ShareArticle from './ShareArticle.vue';
import { copyLink } from './copy.js';
import { COPY } from './icons.js';
import { decode } from './snapshot.js';

// 分享内容全部在地址的 # 后面，由浏览器本地解码，不发给服务器。
function read() {
  try {
    const value = new URLSearchParams(location.hash.slice(1)).get('s');
    return value ? { snapshot: decode(value) } : {};
  } catch (e) {
    return { error: e.message || '链接可能不完整或格式不正确，请向分享者重新索取。' };
  }
}
const page = ref(read());
const manual = ref('');
const message = ref('');
const field = ref(null);
function reload() {
  page.value = read();
  manual.value = '';
  message.value = '';
}
watchEffect(() => {
  const { snapshot, error } = page.value;
  document.title = snapshot ? snapshot.t + ' · 行程分享' : error ? '无效的分享链接 · 行程有谱' : '行程分享 · 行程有谱';
});
async function copy() {
  const url = location.href;
  message.value = await copyLink(url, async () => {
    manual.value = url;
    await nextTick();
    return field.value;
  });
}
onMounted(() => window.addEventListener('hashchange', reload));
onBeforeUnmount(() => window.removeEventListener('hashchange', reload));
</script>

<template>
  <header class="share-site-header"><a class="share-brand" href="/" aria-label="行程有谱首页"><BrandLogo /><span>行程有谱</span></a><span class="share-site-label">旅行计划 · 只读分享</span></header>
  <main id="shared-main" class="shared-main" aria-live="polite">
    <ShareArticle v-if="page.snapshot" :snapshot="page.snapshot" />
    <section v-else-if="page.error" class="share-unavailable"><span class="share-kicker">无法读取行程</span><h1>分享链接无法打开</h1><p>{{ page.error }}</p><a class="btn btn-ghost" href="/">返回行程有谱</a></section>
    <section v-else class="share-unavailable"><span class="share-kicker">行程分享</span><h1>从一段行程开始分享</h1><p>在行程详情页点击“分享”，选择公开内容后复制链接。完整的分享链接会直接显示每日安排。</p><a class="btn btn-primary" href="/">打开我的行程</a></section>
  </main>
  <section id="shared-tools" class="shared-tools" aria-label="分享页操作" :hidden="!page.snapshot">
    <div class="shared-tools-row"><button type="button" class="btn btn-ghost" data-share-act="copy-public" @click="copy"><BaseIcon :paths="COPY" /><span>复制此链接</span></button><a class="link-btn" href="/">规划我自己的行程</a></div>
    <label class="sr-only" for="shared-link">完整分享链接</label><input id="shared-link" ref="field" class="input share-link" readonly :hidden="!manual" :value="manual" aria-describedby="shared-message">
    <p id="shared-message" class="hint" role="status" aria-live="polite">{{ message }}</p>
  </section>
</template>
