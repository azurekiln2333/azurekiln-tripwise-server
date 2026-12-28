<script setup>
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue';
import AppIcon from '../components/AppIcon.vue';
import { AI_SUGGEST, CHAT_SUGGEST } from '../constants.js';
import { aiOff, sendMessage } from '../ai.js';
import { S } from '../store.js';

const locked = computed(() => S.ai.editing || aiOff());
const off = computed(() => S.ai.sending || locked.value);
const suggestions = computed(() => (S.ai.result ? CHAT_SUGGEST : AI_SUGGEST));

/* ---------- 消息 ---------- */
const ROLES = { me: ['chat-mine', '我'], err: ['chat-error', '未能更新'], bot: ['chat-assistant', '旅行助手'] };
// 只有本页打开后新增的消息播放一次出现动画；播完或切换面板后不再重放。
const firstNew = S.ai.nextId;
const settled = reactive(new Set());
const messages = computed(() => S.ai.messages.map((m, i, all) => {
  const [cls, author] = ROLES[m.role];
  const grouped = i > 0 && m.role !== 'err' && all[i - 1].role === m.role;
  return { ...m, author: grouped ? '' : author, cls: [cls, grouped && 'chat-grouped', m.id > firstNew && !settled.has(m.id) && 'chat-fresh'] };
}));

/* ---------- 滚动：停在底部时跟随新消息，否则保持阅读位置 ---------- */
const log = ref(null);
function restoreScroll() {
  if (log.value) log.value.scrollTop = S.ai.atBottom ? log.value.scrollHeight : S.ai.scrollTop;
}
function scrolled() {
  const { scrollTop, scrollHeight, clientHeight } = log.value;
  S.ai.scrollTop = scrollTop;
  S.ai.atBottom = scrollHeight - scrollTop - clientHeight < 80;
}
function toLatest() {
  const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  log.value.scrollTo({ top: log.value.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  S.ai.atBottom = true;
}
onMounted(restoreScroll);
watch(() => [S.ai.messages.length, S.ai.nextId, S.ai.sending], (now, before) => {
  const justSent = now[2] && !before[2];
  if (log.value && (justSent || S.ai.atBottom)) toLatest();
}, { flush: 'post' });
watch(() => S.ai.pane, async (pane) => {
  S.ai.messages.forEach((m) => settled.add(m.id));
  await nextTick();
  if (pane === 'chat') restoreScroll();
});

/* ---------- 输入 ---------- */
const input = ref(null);
const error = ref('');
let dirty = false;
function check() {
  const text = S.ai.prompt;
  error.value = !text.trim() ? '先描述一下旅行想法或修改要求' : text.length > 4000 ? '最多 4000 字' : '';
  return !error.value;
}
function typed(event) {
  const el = event.target;
  S.ai.prompt = el.value;
  dirty = true;
  if (error.value) check();
  el.style.height = '';
  el.style.height = Math.min(160, el.scrollHeight + 2) + 'px';
}
function enter(event) {
  if (event.isComposing || event.keyCode === 229 || event.shiftKey) return;
  event.preventDefault();
  submit();
}
async function send(text) {
  if (input.value) input.value.style.height = '';
  await sendMessage(text);
  await nextTick();
  // 只有焦点仍在刚提交的控件上才归还；响应不抢走正在查看方案的焦点。
  const active = document.activeElement;
  if (S.view === 'ai' && active && (active.id === 'chat-msg' || active.dataset.act === 'chat-send')) input.value?.focus({ preventScroll: true });
}
function submit() {
  if (off.value) return;
  dirty = true;
  if (!check()) { input.value.focus(); return; }
  send(S.ai.prompt.trim());
}
function suggest(text) {
  S.ai.prompt = text;
  submit();
}
</script>

<template>
  <div class="card chat od-screen">
    <div class="chat-heading od-row"><h2 class="h3 od-fill">对话</h2><button type="button" class="link-btn" data-act="ai-show-plan" @click="S.ai.pane = 'plan'">查看当前方案</button></div>
    <div class="chat-scroll">
      <div id="chat-log" ref="log" class="chat-log" role="log" aria-live="polite" aria-relevant="additions text" @scroll.passive="scrolled">
        <div v-if="!messages.length && !S.ai.sending" class="chat-welcome od-stack"><h2 class="h3">这次想怎么旅行？</h2><p>告诉我目的地、天数和偏好，我先排一版。之后直接说哪里要改。</p></div>
        <div v-for="m in messages" :key="m.id" :class="['chat-message', m.cls]" :data-message-id="m.id" @animationend="settled.add(m.id)">
          <span v-if="m.author" class="chat-author">{{ m.author }}</span>
          <div class="chat-bubble">{{ m.text }}<button v-if="m.role === 'err'" type="button" class="link-btn" data-act="chat-retry" :data-id="m.id" :disabled="S.ai.sending" @click="m.retry && send(m.retry)">重试这条要求</button></div>
        </div>
        <div v-if="S.ai.sending" class="chat-pending" role="status"><span class="typing" aria-hidden="true"><i></i><i></i><i></i></span><span>正在调整方案…</span></div>
      </div>
      <button id="chat-latest" type="button" class="btn btn-ghost chat-latest" data-act="chat-latest" :hidden="S.ai.atBottom" @click="toLatest">回到最新<AppIcon name="down" /></button>
    </div>
    <div class="chat-input">
      <div id="chat-suggestions" class="od-rail" aria-label="推荐要求"><button v-for="s in suggestions" :key="s" type="button" class="chip" data-act="chat-suggest" :data-text="s" :disabled="off" @click="suggest(s)">{{ s }}</button></div>
      <div class="chat-row">
        <label class="sr-only" for="chat-msg">旅行想法或修改要求</label>
        <textarea id="chat-msg" ref="input" class="textarea od-fill" rows="1" maxlength="4000" aria-describedby="chat-msg-err chat-help" placeholder="说说旅行想法，或哪里要改" :aria-invalid="error ? 'true' : null" :disabled="locked" :readonly="S.ai.sending" :aria-busy="S.ai.sending ? 'true' : null" :value="S.ai.prompt" @input="typed" @keydown.enter="enter" @focusout="dirty && check()"></textarea>
        <button type="button" class="btn btn-primary btn-icon" data-act="chat-send" aria-label="发送" :disabled="off" @click="submit"><AppIcon name="send" /></button>
      </div>
      <p id="chat-msg-err" class="err" :hidden="!error"><template v-if="error"><AppIcon name="alert" /><span>{{ error }}</span></template></p>
      <div class="chat-options od-row"><p id="chat-help" class="hint od-fill">{{ S.ai.editing ? '完成方案编辑后可继续对话。' : 'Enter 发送，Shift+Enter 换行。' }}</p><label class="sr-only" for="ai-locale">输出语言</label><select id="ai-locale" v-model="S.ai.locale" class="select" :disabled="off"><option value="zh-CN">中文</option><option value="en">English</option></select></div>
    </div>
  </div>
</template>
