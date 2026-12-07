'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadApi } = require('./helpers/web-sandbox');

const copy = (value) => JSON.parse(JSON.stringify(value));

async function demo() {
  const api = loadApi({ href: 'https://trip.example.test/?demo=1' });
  await api.TW.connect();
  await api.TW.login('13800138000', 'tripwise');
  return api;
}

test('demo plan chat edits a clone of the current plan repeatedly without a network call', async () => {
  const { TW, requests } = await demo();
  const first = await TW.post('/api/ai/plan-chat', { message: '京都三天', locale: 'zh-CN' });
  const before = copy(first.itinerary);
  const second = await TW.post('/api/ai/plan-chat', { message: '第二天改成去博物馆', itinerary: first.itinerary });
  assert.deepEqual(copy(first.itinerary), before, 'do not mutate the caller plan');
  assert.match(second.itinerary.days[1].activities[0].title, /博物馆/);
  assert.deepEqual(copy(second.itinerary.days[0]), before.days[0]);
  const third = await TW.post('/api/ai/plan-chat', { message: '第一天改成去咖啡馆', itinerary: second.itinerary });
  assert.match(third.itinerary.days[0].activities[0].title, /咖啡馆/);
  assert.deepEqual(copy(third.itinerary.days[1]), copy(second.itinerary.days[1]));
  const added = await TW.post('/api/ai/plan-chat', { message: '加一天', itinerary: third.itinerary });
  assert.equal(added.itinerary.days.length, 4);
  assert.equal(added.itinerary.days[3].dayIndex, 3);
  assert.match(added.reply, /演示/);
  const long = await TW.post('/api/ai/plan-chat', { message: '京都14天' });
  const eleventh = await TW.post('/api/ai/plan-chat', { message: '第十一天改成去博物馆', itinerary: long.itinerary });
  assert.deepEqual(copy(eleventh.itinerary.days[0]), copy(long.itinerary.days[0]));
  assert.match(eleventh.itinerary.days[10].activities[0].title, /博物馆/);
  const invalidDay = await TW.post('/api/ai/plan-chat', { message: '第十五天改成去博物馆', itinerary: long.itinerary });
  assert.deepEqual(copy(invalidDay.itinerary), copy(long.itinerary));
  assert.equal(requests.length, 0);
});

test('demo plan chat reports unsupported edits honestly and rejects invalid context', async () => {
  const { TW } = await demo();
  const first = await TW.post('/api/ai/plan-chat', { message: '京都三天' });
  const unchanged = await TW.post('/api/ai/plan-chat', { message: '不知道的复杂要求', itinerary: first.itinerary });
  assert.deepEqual(copy(unchanged.itinerary), copy(first.itinerary));
  assert.match(unchanged.reply, /演示/);
  for (const body of [{ message: '' }, { message: 'hi', itinerary: {} }, { message: 'hi', history: [{ role: 'system', content: 'hi' }] }]) {
    await assert.rejects(TW.post('/api/ai/plan-chat', body), { code: 'invalid_request', status: 400 });
  }
  await assert.rejects(TW.post('/api/ai/plan-chat', { message: 'hi', history: Array(21).fill({ role: 'user', content: 'hi' }) }),
    { code: 'ai_context_too_large', status: 413 });
});

function views() {
  const api = loadApi({ href: 'https://trip.example.test/' });
  const source = fs.readFileSync(path.resolve(__dirname, '../web/assets/app.js'), 'utf8').replace(/\r\n/g, '\n');
  const marker = '  boot();\n})();';
  assert.equal(source.split(marker).length, 2);
  vm.runInContext(source.replace(marker, '  window.aiViews = { S, aiHTML, chatLogHTML, chatHistory };\n})();'), api.context);
  return api.context.aiViews;
}

test('AI view combines chat and plan, escapes messages and has no successful model status clutter', () => {
  const { S, aiHTML, chatLogHTML } = views();
  S.conn = { mode: 'remote' };
  S.ai.status = { configured: true, model: 'private-model-status' };
  S.ai.messages = [{ id: 1, role: 'me', text: '<img src=x>' }, { id: 2, role: 'bot', text: '<script>bad</script>' }];
  const html = aiHTML();
  assert.match(html, /id="chat-msg"/);
  assert.match(html, /id="ai-out"/);
  assert.match(html, /data-act="ai-pane"/);
  assert.doesNotMatch(html, /ai-tab-gen|ai-tab-chat|private-model-status|class="ai-status"/);
  const log = chatLogHTML();
  assert.match(log, /&lt;img src=x&gt;/);
  assert.match(log, /&lt;script&gt;bad&lt;\/script&gt;/);
  assert.doesNotMatch(log, /<img src=x>|<script>bad/);
});

test('provider history is a bounded recent window without failed messages or error text', () => {
  const { S, chatHistory } = views();
  S.ai.messages = Array.from({ length: 100 }, (_, index) => ({ id: index + 1, role: index % 2 ? 'bot' : 'me', text: '字'.repeat(2000) }));
  S.ai.messages.push({ id: 101, role: 'me', text: '失败请求', failed: true });
  S.ai.messages.push({ id: 102, role: 'err', text: '上游错误' });
  const history = copy(chatHistory());
  assert.ok(history.length <= 20);
  assert.ok(Buffer.byteLength(JSON.stringify(history)) <= 24 * 1024);
  assert.ok(history.length > 0);
  assert.ok(history.every((entry) => ['user', 'assistant'].includes(entry.role)));
  assert.doesNotMatch(JSON.stringify(history), /失败请求|上游错误/);
});
