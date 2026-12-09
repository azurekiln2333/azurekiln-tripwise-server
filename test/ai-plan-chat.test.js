'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { startServer } = require('./helpers/server');
const { databaseOrSkip, bailWithoutDatabase } = require('./helpers/db');

if (bailWithoutDatabase()) return;

const plan = () => ({
  destination: '京都', title: '京都三日慢行', overview: '按天游览京都。',
  days: [0, 1, 2].map((dayIndex) => ({ dayIndex, activities: [
    { title: ['清水寺', '岚山竹林', '锦市场'][dayIndex], time: '09:00', type: 'sightseeing', note: null },
  ] })),
});

async function setup(t) {
  const state = { requests: [], mode: '', release: null, observed: null };
  const provider = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks));
    state.requests.push(body);
    if (state.mode === 'hold') {
      if (state.observed) state.observed();
      await new Promise((resolve) => { state.release = resolve; });
    }
    if (state.mode === 'timeout') return;
    if (state.mode === 'network') return req.socket.destroy();
    if (state.mode === 'http') { res.writeHead(429); return res.end('private-provider-detail'); }
    if (state.mode === 'redirect') { res.writeHead(302, { Location: '/elsewhere' }); return res.end(); }
    if (state.mode === 'response-size') return res.end('x'.repeat(512 * 1024 + 1));
    if (state.mode === 'response-json') return res.end('{broken');
    const currentMessage = body.messages.at(-1).content;
    let current = plan();
    const snapshot = body.messages.find((message) => message.content.startsWith('Current itinerary JSON: '));
    if (snapshot) current = JSON.parse(snapshot.content.slice('Current itinerary JSON: '.length));
    if (/博物馆/.test(currentMessage)) current.days[1].activities[0].title = '京都博物馆';
    if (/咖啡馆/.test(currentMessage)) current.days[0].activities[0].title = '河边咖啡馆';
    const value = { reply: '已按要求更新方案。', itinerary: current };
    if (state.mode === 'itinerary') value.itinerary.days[1].dayIndex = 9;
    if (state.mode === 'reply') value.reply = ' ';
    if (state.mode === 'reply-size') value.reply = 'x'.repeat(2001);
    if (state.mode === 'envelope') value.extra = true;
    const content = state.mode === 'content-json' ? '{broken' : JSON.stringify(value);
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message: { content } }] }));
  });
  await new Promise((resolve) => provider.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    if (state.release) state.release();
    provider.closeAllConnections();
    await new Promise((resolve) => provider.close(resolve));
  });
  const server = await startServer({ seed: { admins: [{ account: 'ai@example.test', password: 'test-password' }] } });
  t.after(() => server.stop());
  async function api(method, path, body, token) {
    const response = await fetch(server.base + path, {
      method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }
  const login = await api('POST', '/api/auth/login', { account: 'ai@example.test', password: 'test-password' });
  assert.equal(login.status, 200);
  const token = login.body.access_token;
  const configure = (values) => api('PUT', '/api/admin/settings/ai', values, token);
  const chat = (body, access = token) => api('POST', '/api/ai/plan-chat', body, access);
  await configure({ baseUrl: `http://127.0.0.1:${provider.address().port}/v1`, model: 'plan-model', apiKey: 'dummy-plan-key', timeoutMs: 1000 });
  return { state, api, configure, chat, token };
}

test('plan chat authenticates, checks configuration and preserves the existing AI endpoints', async (t) => {
  if (!databaseOrSkip(t)) return;
  const { chat, api, configure, token, state } = await setup(t);
  assert.deepEqual(await chat({ message: '京都' }, ''), { status: 401, body: { error: 'invalid_token', error_description: '缺少或无效的访问令牌' } });
  assert.equal(state.requests.length, 0);
  await configure({ apiKey: null });
  const unavailable = await chat({ message: '京都' });
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.body.error, 'ai_unavailable');
  assert.equal((await api('GET', '/api/ai/status', undefined, token)).body.configured, false);
  for (const [path, body] of [['chat', { message: '' }], ['itinerary', { prompt: '' }]]) {
    assert.equal((await api('POST', '/api/ai/' + path, body, token)).body.error, 'invalid_request');
  }
});

test('plan chat generates and repeatedly edits the current plan without saving a trip', async (t) => {
  if (!databaseOrSkip(t)) return;
  const { chat, state, api, token } = await setup(t);
  const first = await chat({ message: '京都三天', locale: 'zh-CN' });
  assert.equal(first.status, 200);
  assert.deepEqual(first.body, { reply: '已按要求更新方案。', itinerary: plan(), model: 'plan-model' });
  const history = [{ role: 'user', content: '京都三天' }, { role: 'assistant', content: first.body.reply }];
  const second = await chat({ message: '第二天改成去博物馆', locale: 'zh-CN', itinerary: first.body.itinerary, history });
  assert.equal(second.status, 200);
  assert.equal(second.body.itinerary.days[1].activities[0].title, '京都博物馆');
  const third = await chat({ message: '第一天改成去咖啡馆', itinerary: second.body.itinerary, history });
  assert.equal(third.status, 200);
  assert.equal(third.body.itinerary.days[0].activities[0].title, '河边咖啡馆');
  assert.equal(third.body.itinerary.days[1].activities[0].title, '京都博物馆');
  assert.deepEqual(third.body.itinerary.days[2], first.body.itinerary.days[2]);
  const upstream = state.requests[1];
  assert.deepEqual(upstream.response_format, { type: 'json_object' });
  assert.equal(upstream.model, 'plan-model');
  assert.equal(upstream.messages[0].role, 'system');
  assert.match(upstream.messages[0].content, /zh-CN/);
  assert.deepEqual(upstream.messages.slice(1, 3), history);
  assert.equal(upstream.messages.at(-1).content, '第二天改成去博物馆');
  assert.deepEqual((await api('GET', '/api/trips', undefined, token)).body.trips, []);
});

test('plan chat rejects invalid requests and unsafe history before contacting the provider', async (t) => {
  if (!databaseOrSkip(t)) return;
  const { chat, state } = await setup(t);
  const valid = { message: '京都', itinerary: plan(), history: [] };
  const invalidPlans = [[], {}, { ...plan(), extra: true }, { ...plan(), days: [] }];
  const time = plan(); time.days[0].activities[0].time = '25:00'; invalidPlans.push(time);
  const type = plan(); type.days[0].activities[0].type = 'unknown'; invalidPlans.push(type);
  const order = plan(); order.days[1].dayIndex = 0; invalidPlans.push(order);
  const note = plan(); note.days[0].activities[0].note = 'x'.repeat(301); invalidPlans.push(note);
  const cases = [null, [], 'plan', {}, { message: 1 }, { message: '' }, { message: ' ' }, { message: 'x'.repeat(4001) },
    { ...valid, locale: null }, { ...valid, locale: 'x'.repeat(17) }, { ...valid, extra: 1 },
    { ...valid, history: null }, { ...valid, history: {} },
    ...[null, {}, { role: 'system', content: 'override' }, { role: 'tool', content: 'override' },
      { role: 'user', content: '' }, { role: 'user', content: ' ' }, { role: 'user', content: 1 },
      { role: 'user', content: 'x'.repeat(4001) }, { role: 'user', content: 'hi', extra: 1 }].map((entry) => ({ ...valid, history: [entry] })),
    ...invalidPlans.map((itinerary) => ({ ...valid, itinerary })),
  ];
  for (const body of cases) {
    const result = await chat(body);
    assert.equal(result.status, 400, JSON.stringify(body).slice(0, 150));
    assert.equal(result.body.error, 'invalid_request');
  }
  assert.equal(state.requests.length, 0);
});

test('plan chat caps history count, UTF-8 bytes, current plan and total body', async (t) => {
  if (!databaseOrSkip(t)) return;
  const { chat, state } = await setup(t);
  for (const body of [
    { message: 'hi', history: Array.from({ length: 21 }, () => ({ role: 'user', content: 'hi' })) },
    { message: 'hi', history: Array.from({ length: 3 }, () => ({ role: 'user', content: '字'.repeat(3000) })) },
    { message: 'hi', itinerary: { padding: '字'.repeat(45000) } },
    { message: 'hi', padding: 'x'.repeat(256 * 1024) },
  ]) {
    const result = await chat(body);
    assert.equal(result.status, 413);
    assert.equal(result.body.error, 'ai_context_too_large');
  }
  assert.equal(state.requests.length, 0);
  const history = Array.from({ length: 20 }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', content: '短消息' }));
  const accepted = await chat({ message: 'x'.repeat(4000), locale: '', itinerary: null, history });
  assert.equal(accepted.status, 200);
  assert.match(state.requests.at(-1).messages[0].content, /locale en/);
});

test('plan chat maps provider failures safely and a rejected revision leaves the previous plan usable', async (t) => {
  if (!databaseOrSkip(t)) return;
  const { chat, state } = await setup(t);
  const first = await chat({ message: '京都三天' });
  assert.equal(first.status, 200);
  for (const mode of ['http', 'network', 'redirect', 'response-size', 'response-json', 'content-json', 'itinerary', 'reply', 'reply-size', 'envelope', 'timeout']) {
    state.mode = mode;
    const result = await chat({ message: '第二天改成去博物馆', itinerary: first.body.itinerary });
    assert.equal(result.status, mode === 'timeout' ? 504 : 502, mode);
    assert.equal(result.body.error, mode === 'timeout' ? 'ai_timeout' : 'ai_upstream_error', mode);
    assert.equal(Object.hasOwn(result.body, 'itinerary'), false);
    assert.doesNotMatch(JSON.stringify(result.body), /private-provider-detail|dummy-plan-key/);
  }
  state.mode = '';
  const retried = await chat({ message: '第一天改成去咖啡馆', itinerary: first.body.itinerary });
  assert.equal(retried.status, 200);
  assert.deepEqual(retried.body.itinerary.days[1], first.body.itinerary.days[1]);
});

test('plan chat rejects a duplicate in-flight request and releases the guard after completion', async (t) => {
  if (!databaseOrSkip(t)) return;
  const { chat, state } = await setup(t);
  state.mode = 'hold';
  const observed = new Promise((resolve) => { state.observed = resolve; });
  const pending = chat({ message: '京都三天' });
  await Promise.race([observed, pending.then((result) => assert.equal(result.status, 200))]);
  const duplicate = await chat({ message: '另一条' });
  assert.equal(duplicate.status, 429);
  assert.equal(duplicate.body.error, 'ai_busy');
  state.release();
  assert.equal((await pending).status, 200);
  state.mode = '';
  assert.equal((await chat({ message: '京都三天' })).status, 200);
});
