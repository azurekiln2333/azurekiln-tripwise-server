<script setup>
import { computed, reactive, ref, watch } from 'vue';
import BaseIcon from '../shared/BaseIcon.vue';
import ShareArticle from './ShareArticle.vue';
import { copyLink } from './copy.js';
import { CLOSE, COPY } from './icons.js';
import { defaultBase, rememberBase, shareLink } from './snapshot.js';

defineEmits(['close']);
const props = defineProps({ trip: { type: Object, required: true } });
const OPTIONS = [
  ['dates', '出行日期', '显示具体的出发和返回日期'],
  ['plan', '每日安排', '公开时间和活动标题，请留意住宿地点等信息'],
  ['notes', '行程与安排备注', '备注可能含有私人信息，建议检查后再公开'],
  ['budget', '总预算', '只显示总预算，不包含花费明细'],
];
const options = reactive({ dates: true, plan: true, notes: false, budget: false });
const base = ref(defaultBase());
const previewing = ref(false);
const hosting = ref('');
const message = ref({ text: '', bad: false });
const field = ref(null);
const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

// 选项或地址一变就重新生成；current 为空表示这次选择无法生成链接。
const result = computed(() => {
  try { return { current: shareLink(props.trip, options, base.value), error: '' }; }
  catch (e) { return { current: null, error: e.message || '暂时无法生成分享链接' }; }
});
const current = computed(() => result.value.current);
watch(result, ({ current: link, error }) => {
  message.value = { text: error, bad: Boolean(error) };
  if (link) {
    hosting.value = link.local ? '当前是本机地址，其他人通常无法打开。将整个项目部署为可访问的网站，再填写部署后的首页地址即可分享。'
      : '请确认此地址已公开部署，且包含 share.html 和 assets 目录。预览环境的地址不一定能让其他人访问。';
  }
}, { immediate: true });

async function copy() {
  const link = current.value;
  rememberBase(base.value);
  const text = await copyLink(link.url, () => field.value);
  if (current.value === link) message.value = { text, bad: false };
}
async function systemShare() {
  const link = current.value;
  const report = (text, bad) => { if (current.value === link) message.value = { text, bad }; };
  try {
    await navigator.share({ title: link.data.t, text: '查看这段旅行的行程安排', url: link.url });
    report('已交给系统分享', false);
  } catch (e) {
    if (e.name !== 'AbortError') report('系统分享未完成，可以使用复制链接。', true);
  }
}
</script>

<template>
  <div class="dlg-head"><div class="od-fill"><h2 id="share-title">分享行程</h2><p>先选择公开内容，再预览分享页。</p></div><button type="button" class="icon-btn" data-share-act="close" aria-label="关闭分享窗口" @click="$emit('close')"><BaseIcon :paths="CLOSE" /></button></div>
  <div class="dlg-body">
    <div class="share-selection"><label v-for="[key, title, helper] in OPTIONS" :key="key" class="share-option"><input :id="'share-' + key" v-model="options[key]" type="checkbox"><span class="od-field"><strong>{{ title }}</strong><small>{{ helper }}</small></span></label></div>
    <p class="share-privacy">预订及确认号、花费明细、日记、同行人和账号信息始终不包含在此链接中。</p>
    <details class="share-deployment"><summary>本地演示如何分享给别人？</summary><p>需要先将整个项目部署到可访问的网站。可在下方填入部署后的首页地址，生成对应的分享链接。</p><label class="field" for="share-base"><span>已部署的首页地址（选填）</span><input id="share-base" v-model="base" class="input" type="url" placeholder="https://trip.example.com/index.html" aria-describedby="share-hosting share-message"></label></details>
    <p id="share-hosting" class="hint">{{ hosting }}</p>
    <div class="field"><label for="share-link">分享链接</label><input id="share-link" ref="field" class="input share-link" type="text" readonly spellcheck="false" aria-describedby="share-length share-message" :value="current ? current.url : ''"><p id="share-length" class="hint">{{ current ? '链接包含所选内容的副本' + (current.url.length > 8000 ? '，链接较长，发送时请保持完整' : '') : '' }}</p></div>
    <p class="share-privacy">任何拿到链接的人都能查看。链接是内容副本，之后修改或删除原行程不会撤回已发出的链接。</p>
    <p id="share-message" :class="['hint', message.bad && 'err']" role="status" aria-live="polite">{{ message.text }}</p>
    <div class="share-preview-actions"><button id="share-preview-toggle" type="button" class="link-btn" data-share-act="preview" aria-controls="share-preview" :aria-expanded="previewing ? 'true' : 'false'" :disabled="!current" @click="previewing = !previewing">{{ previewing ? '收起预览' : '预览公开内容' }}</button><a id="share-open" class="link-btn" target="_blank" rel="noopener noreferrer" :href="current ? current.url : null" :aria-disabled="current ? null : 'true'" :tabindex="current ? null : -1">新窗口打开分享页</a></div>
    <section id="share-preview" class="share-preview" aria-label="分享内容预览" :hidden="!previewing"><ShareArticle v-if="previewing && current" :snapshot="current.data" preview /></section>
  </div>
  <div class="dlg-foot"><button type="button" class="btn btn-quiet" data-share-act="close" @click="$emit('close')">完成</button><button v-if="canShare" id="share-native" type="button" class="btn btn-ghost" data-share-act="native" :disabled="!current" @click="systemShare">系统分享</button><button id="share-copy" type="button" class="btn btn-primary" data-share-act="copy" :disabled="!current" @click="copy"><BaseIcon :paths="COPY" /><span>复制链接</span></button></div>
</template>
