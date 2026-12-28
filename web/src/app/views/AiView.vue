<script setup>
import { computed, nextTick } from 'vue';
import AppIcon from '../components/AppIcon.vue';
import ChatPane from '../ai/ChatPane.vue';
import PlanEditor from '../ai/PlanEditor.vue';
import PlanResult from '../ai/PlanResult.vue';
import { aiOff, invalidField, resetAi } from '../ai.js';
import { addDays, localToday } from '../format.js';
import { toast } from '../feedback.js';
import { catalog, go, route } from '../nav.js';
import { closeDialog, openConfirm, openTripForm } from '../overlays.js';
import { S } from '../store.js';

const PANES = [['chat', '对话'], ['plan', '当前方案']];
const ai = computed(() => S.ai);

/** 方案不合格时进入编辑并定位到第一个有问题的字段。 */
function valid() {
  const field = invalidField(S.ai.result);
  if (!field) return true;
  S.ai.editing = true;
  S.ai.invalid = field;
  nextTick(() => document.getElementById(field)?.focus());
  toast('请检查方案必填内容、字数和时间格式', 'bad');
  return false;
}
async function toggleEdit() {
  if (S.ai.sending || (S.ai.editing && !valid())) return;
  S.ai.editing = !S.ai.editing;
  await nextTick();
  (document.getElementById('ar-title') || document.querySelector('#ai-out [data-act="ai-edit"]'))?.focus();
}
async function save() {
  const plan = S.ai.result;
  if (!plan || S.ai.sending || !valid()) return;
  const acts = plan.days.flatMap((day) => day.activities.map((a) => ({
    dayIndex: day.dayIndex, title: a.title, type: a.type, ...(a.time && { time: a.time }), ...(a.note && { note: a.note }),
  })));
  const start = addDays(localToday(), 14);
  const seq = S.seq;
  await catalog().catch(() => null);
  if (seq !== S.seq || !S.user || S.ai.result !== plan || S.ai.sending) return;
  openTripForm({
    mode: 'plan',
    acts,
    preset: { title: plan.title.slice(0, 40), destination: plan.destination.slice(0, 40), startDate: start, endDate: addDays(start, plan.days.length - 1) },
  });
}
function startOver() {
  if (S.ai.sending) return;
  const start = () => { resetAi(); closeDialog(); route(); };
  if (!S.ai.result && !S.ai.messages.length) { start(); return; }
  openConfirm({ title: '开始新方案？', text: '当前对话和未保存的方案将被清空，已保存的行程不受影响。', ok: '开始新方案', onOk: start });
}
</script>

<template>
  <div class="wrap ai-page">
    <div class="creation-breadcrumb"><button type="button" class="link-btn" data-act="create-back" @click="go(ai.from)"><AppIcon name="left" />返回{{ ai.from === 'trips' ? '我的行程' : '首页' }}</button></div>
    <section class="page-head ai-page-head"><div class="od-stack"><h1 class="h1">一起调整旅行方案</h1><p class="lead">先说想去哪儿，再告诉我哪里要改。</p></div><button type="button" class="btn btn-ghost" data-act="ai-new" :disabled="ai.sending" @click="startOver">新方案</button></section>
    <div v-if="aiOff()" class="alert alert-warn ai-notice" role="status"><AppIcon name="info" /><span>{{ S.conn.mode === 'demo' ? '暂无已发布的演示目的地，请先在管理后台发布目的地。' : 'AI 服务尚未配置，请联系管理员；你仍可手动创建行程。' }}</span></div>
    <div v-if="!ai.status" class="alert alert-warn ai-notice" role="status"><AppIcon name="info" /><span>无法确认 AI 是否可用，可以尝试发送，或重新打开此页。</span></div>
    <div class="seg ai-pane-switch" role="group" aria-label="对话与方案"><button v-for="[pane, label] in PANES" :key="pane" type="button" data-act="ai-pane" :data-pane="pane" :aria-pressed="ai.pane === pane ? 'true' : 'false'" :aria-controls="'ai-' + pane + '-pane'" @click="ai.pane = pane">{{ label }}</button></div>
    <div class="ai-layout" :data-pane="ai.pane">
      <section id="ai-chat-pane" class="ai-chat-pane" aria-label="方案对话"><ChatPane /></section>
      <section id="ai-plan-pane" class="ai-plan-pane" aria-label="当前方案" :aria-busy="ai.sending ? 'true' : null"><div id="ai-out">
        <PlanEditor v-if="ai.result && ai.editing" :plan="ai.result" @edit="toggleEdit" @save="save" />
        <PlanResult v-else-if="ai.result" :plan="ai.result" :disabled="ai.sending" @edit="toggleEdit" @save="save" />
        <div v-else class="ai-empty od-stack"><AppIcon name="route" /><h2 class="h3">当前方案</h2><p class="small">发送旅行想法后，这里会出现按天安排。继续对话可以修改，满意后再保存为行程。</p><p v-if="ai.sending" role="status">正在生成方案…</p></div>
      </div></section>
    </div>
  </div>
</template>
