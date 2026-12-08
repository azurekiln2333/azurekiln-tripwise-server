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

function assertPlanBounds(itinerary) {
  assert.deepEqual(Object.keys(itinerary).sort(), ['days', 'destination', 'overview', 'title']);
  for (const [key, maximum] of [['destination', 120], ['title', 120], ['overview', 1000]]) {
    assert.equal(typeof itinerary[key], 'string');
    assert.ok(itinerary[key].trim() && itinerary[key].length <= maximum, key);
  }
  assert.ok(itinerary.days.length >= 1 && itinerary.days.length <= 14);
  let total = 0;
  for (const [index, day] of itinerary.days.entries()) {
    assert.deepEqual(Object.keys(day).sort(), ['activities', 'dayIndex']);
    assert.equal(day.dayIndex, index);
    assert.ok(day.activities.length >= 1 && day.activities.length <= 8);
    total += day.activities.length;
    for (const activity of day.activities) {
      assert.deepEqual(Object.keys(activity).sort(), ['note', 'time', 'title', 'type']);
      assert.ok(activity.title.trim() && activity.title.length <= 120);
      assert.ok(activity.note === null || typeof activity.note === 'string' && activity.note.length <= 300);
      assert.ok(activity.time === null || /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(activity.time));
      assert.ok(['sightseeing', 'transport', 'food', 'hotel', 'shopping', 'free'].includes(activity.type));
    }
  }
  assert.ok(total <= 60, 'total activity cap');
}

test('demo plan chat bounds catalogue-derived counts and text without changing the legacy generator', async (t) => {
  for (const fixture of [
    { name: '九项城市', suggestedDays: 2, dailyPlan: [Array.from({ length: 9 }, (_, index) => '景点' + index), ['次日景点']] },
    { name: '长程城市', suggestedDays: 14, dailyPlan: Array.from({ length: 14 }, (_, day) => Array.from({ length: 8 }, (_, index) => day + '日景点' + index)) },
    { name: '长文城市', suggestedDays: 2, summary: '介'.repeat(1001), tags: ['慢'.repeat(120), '游'.repeat(120)],
      bestSeason: '季'.repeat(301), highlights: ['亮'.repeat(121)], dailyPlan: [['景'.repeat(121)]] },
  ]) {
    await t.test(fixture.name, async () => {
      const { TW, requests } = await demo();
      TW.demoAdmin.saveDestination({ id: 'bounded-catalogue', region: '测试地区', summary: '目录介绍', tags: [],
        bestSeason: '', highlights: [], published: true, ...fixture });
      const before = copy(TW.demoAdmin.snapshot().destinations);
      for (const locale of ['zh-CN', 'en']) {
        const legacy = await TW.post('/api/ai/itinerary', { prompt: fixture.name, locale });
        const generated = await TW.post('/api/ai/plan-chat', { message: fixture.name, locale });
        const itinerary = copy(generated.itinerary);
        assertPlanBounds(itinerary);
        assert.equal(itinerary.days.length, fixture.suggestedDays, 'keep every requested day nonempty');
        assert.equal(itinerary.days[0].activities[0].title, fixture.dailyPlan[0][0].slice(0, 120));
        const continued = await TW.post('/api/ai/plan-chat', { message: '第二天改成去博物馆', itinerary });
        assertPlanBounds(copy(continued.itinerary));
        assert.deepEqual(copy(continued.itinerary.days[0]), itinerary.days[0]);
        assert.match(continued.itinerary.days[1].activities[0].title, /博物馆$/);
        assert.deepEqual(copy((await TW.post('/api/ai/itinerary', { prompt: fixture.name, locale })).itinerary), copy(legacy.itinerary));
        if (fixture.name === '九项城市') assert.equal(legacy.itinerary.days[0].activities.length, 9);
        if (fixture.name === '长程城市') assert.equal(legacy.itinerary.days.flatMap((day) => day.activities).length, 112);
        if (fixture.name === '长文城市') {
          assert.equal(legacy.itinerary.overview.length, 1001);
          assert.equal(legacy.itinerary.days[0].activities[0].title.length, 121);
          assert.ok(legacy.itinerary.days[0].activities[0].note.length > 300);
        }
      }
      assert.deepEqual(copy(TW.demoAdmin.snapshot().destinations), before, 'do not rewrite the catalogue');
      assert.equal(requests.length, 0);
    });
  }
});

test('demo plan chat fills legal empty catalogue days without changing legacy output or day order', async (t) => {
  for (const fixture of [
    { name: '首日留空城', dailyPlan: [[], ['次日景点']] },
    { name: '中日留空城', dailyPlan: [['首日景点'], [], ['末日景点']] },
    { name: '全日留空城', dailyPlan: Array.from({ length: 14 }, () => []) },
    { name: '空白归一城', dailyPlan: [[' ', '\t'], [' 次日景点 ', ' '], ['\r\n']] },
    { name: '边界留空城', dailyPlan: Array.from({ length: 14 }, (_, day) => [0, 6, 13].includes(day)
      ? [] : Array.from({ length: 9 }, (_, index) => day + '日景点' + index)) },
  ]) {
    await t.test(fixture.name, async () => {
      const { TW, context, requests } = await demo();
      vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../web/assets/admin-api.js'), 'utf8'), context);
      const normalized = fixture.dailyPlan.map((day) => day.map((title) => title.trim()).filter(Boolean));
      const created = await TW.admin.destinations.create({ id: 'empty-day-catalogue', name: fixture.name,
        region: '测试地区', summary: '目录介绍', suggestedDays: fixture.dailyPlan.length,
        tags: [], bestSeason: '春秋', highlights: [], dailyPlan: fixture.dailyPlan, published: true });
      assert.equal(created.destination.published, true);
      assert.deepEqual(copy(created.destination.dailyPlan), normalized, 'management accepts and normalizes empty days');
      const before = copy(TW.demoAdmin.snapshot().destinations);
      for (const locale of ['zh-CN', 'en']) {
        const legacy = copy((await TW.post('/api/ai/itinerary', { prompt: fixture.name, locale })).itinerary);
        assert.equal(legacy.days.length, normalized.length);
        for (const [index, titles] of normalized.entries()) {
          assert.equal(legacy.days[index].dayIndex, index);
          assert.deepEqual(legacy.days[index].activities.map((activity) => activity.title), titles,
            'legacy succeeds and keeps every original empty day and following activity');
        }
        await assert.rejects(TW.post('/api/ai/plan-chat', { message: '继续', itinerary: legacy, locale }),
          { status: 400, code: 'invalid_request' }, 'a submitted empty current plan remains invalid');
        const generated = await TW.post('/api/ai/plan-chat', { message: fixture.name, locale }).catch((error) => {
          assert.fail('first plan-chat turn rejected a legal empty catalogue day: ' + JSON.stringify({ status: error.status, code: error.code }));
        });
        const itinerary = copy(generated.itinerary);
        assertPlanBounds(itinerary);
        assert.equal(itinerary.days.length, normalized.length, 'never drop or move an empty day');
        for (const [index, titles] of normalized.entries()) {
          if (titles.length) {
            assert.deepEqual(itinerary.days[index].activities, legacy.days[index].activities.slice(0, itinerary.days[index].activities.length),
              'keep the retained activities on their original day');
          } else {
            assert.deepEqual(itinerary.days[index].activities, [{ title: locale === 'en' ? 'Free time' : '自由活动',
              time: null, type: 'free', note: null }], 'derive one bounded neutral activity for this day only');
          }
        }
        if (fixture.name === '边界留空城') assert.equal(itinerary.days.flatMap((day) => day.activities).length, 60);
        assert.deepEqual(copy((await TW.post('/api/ai/itinerary', { prompt: fixture.name, locale })).itinerary), legacy);
        assert.deepEqual(copy(TW.demoAdmin.snapshot().destinations), before, 'generation never rewrites the catalogue');
      }
      assert.equal(requests.length, 0);
    });
  }
});

test('demo plan chat keeps derived revision and added-day titles inside the plan limit', async (t) => {
  const { TW } = await demo();
  const first = await TW.post('/api/ai/plan-chat', { message: '京都三天' });
  const current = { ...copy(first.itinerary), destination: '地'.repeat(120) };
  const before = copy(current);
  for (const [message, day, title] of [
    ['第二天改成去博物馆', 1, current.destination.slice(0, 117) + '博物馆'],
    ['第一天改成去咖啡馆', 0, current.destination.slice(0, 117) + '咖啡馆'],
    ['加一天', 3, '自由探索' + current.destination.slice(0, 116)],
  ]) {
    await t.test(message, async () => {
      const result = copy((await TW.post('/api/ai/plan-chat', { message, itinerary: current })).itinerary);
      assertPlanBounds(result);
      assert.equal(result.destination, current.destination);
      assert.equal(result.days[day].activities[0].title, title);
      assert.equal(result.days.length, day === 3 ? 4 : 3);
      for (let index = 0; index < current.days.length; index += 1) {
        if (index !== day) assert.deepEqual(result.days[index], current.days[index]);
      }
      assert.deepEqual(current, before, 'do not mutate the submitted plan');
    });
  }
  const invalid = copy(current);
  invalid.days[0].activities[0].title = 'x'.repeat(121);
  await assert.rejects(TW.post('/api/ai/plan-chat', { message: '加一天', itinerary: invalid }), { status: 400, code: 'invalid_request' });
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
