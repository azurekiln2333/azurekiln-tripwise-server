'use strict';

/**
 * 冒烟测试:随机端口拉起服务器,顺序调用全部接口并断言。
 * 运行:npm run smoke
 */

const { spawn } = require('child_process');
const http = require('http');
const path = require('path');
const { makeTempDir, recycleTempDir } = require('../test/helpers/server');
const databases = require('../test/helpers/db');

const PORT = 8899 + Math.floor(Math.random() * 100);
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = makeTempDir('smoke-');
process.env.DATA_DIR = DATA_DIR;
process.env.SETTINGS_ENCRYPTION_KEY = 'cd'.repeat(32);
const secretbox = require('../src/secretbox');
const PROVIDER_KEY = 'smoke-provider-secret-do-not-disclose';
const PROVIDER_MODEL = 'smoke-model';
const UPSTREAM_PRIVATE_MARKER = 'UPSTREAM_PRIVATE_MARKER';
const PROMPT_PRIVATE_MARKER = 'PROMPT_PRIVATE_MARKER';

let passed = 0;
let failed = 0;

function check(name, cond, detail) {
  if (cond) { passed += 1; console.log(`  ok   ${name}`); }
  else { failed += 1; console.error(`  FAIL ${name} ${detail || ''}`); }
}

async function api(method, pathname, body, token, base = BASE) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(base + pathname, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

function fakeItinerary(fixture) {
  const itinerary = {
    destination: 'Shanghai',
    title: 'A Shanghai day',
    overview: 'A model-generated suggestion.',
    days: [{
      dayIndex: 0,
      activities: [{ title: 'Visit the Bund', time: '09:00', type: 'sightseeing', note: 'Suggested stop' }],
    }],
  };
  const invalid = (change) => {
    const copy = JSON.parse(JSON.stringify(itinerary));
    change(copy);
    return copy;
  };

  if (fixture === 'max') {
    itinerary.destination = 'D'.repeat(120);
    itinerary.title = 'T'.repeat(120);
    itinerary.overview = 'O'.repeat(1000);
    itinerary.days = Array.from({ length: 14 }, (_, dayIndex) => ({
      dayIndex,
      activities: Array.from({ length: dayIndex === 13 ? 8 : 4 }, (_, index) => ({
        title: 'A'.repeat(120),
        time: index === 0 ? null : (index === 1 ? '23:59' : '00:00'),
        type: ['sightseeing', 'transport', 'food', 'hotel', 'shopping', 'free'][index % 6],
        note: 'N'.repeat(300),
      })),
    }));
    return itinerary;
  }
  if (fixture === 'min') {
    itinerary.destination = 'D';
    itinerary.title = 'T';
    itinerary.overview = 'O';
    itinerary.days[0].activities[0] = { title: 'A', time: null, type: 'free', note: '' };
    return itinerary;
  }

  const changes = {
    destination_long: (x) => { x.destination = 'D'.repeat(121); },
    destination_empty: (x) => { x.destination = ''; },
    title_long: (x) => { x.title = 'T'.repeat(121); },
    title_empty: (x) => { x.title = ''; },
    overview_long: (x) => { x.overview = 'O'.repeat(1001); },
    overview_empty: (x) => { x.overview = ''; },
    no_days: (x) => { x.days = []; },
    too_many_days: (x) => { x.days = Array.from({ length: 15 }, (_, dayIndex) => ({ dayIndex, activities: x.days[0].activities })); },
    duplicate_day: (x) => { x.days.push({ ...x.days[0] }); },
    nonsequential_day: (x) => { x.days[0].dayIndex = 1; },
    no_activities: (x) => { x.days[0].activities = []; },
    too_many_activities: (x) => { x.days[0].activities = Array.from({ length: 9 }, () => x.days[0].activities[0]); },
    too_many_total: (x) => {
      x.days = Array.from({ length: 8 }, (_, dayIndex) => ({
        dayIndex, activities: Array.from({ length: 8 }, () => x.days[0].activities[0]),
      }));
    },
    activity_title_long: (x) => { x.days[0].activities[0].title = 'A'.repeat(121); },
    activity_title_empty: (x) => { x.days[0].activities[0].title = ''; },
    note_long: (x) => { x.days[0].activities[0].note = 'N'.repeat(301); },
    invalid_time: (x) => { x.days[0].activities[0].time = '24:00'; },
    invalid_time_shape: (x) => { x.days[0].activities[0].time = '9:00'; },
    invalid_type: (x) => { x.days[0].activities[0].type = 'other'; },
    wrong_shape: () => [],
  };
  if (!changes[fixture]) return itinerary;
  return fixture === 'wrong_shape' ? [] : invalid(changes[fixture]);
}

async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return server.address().port;
}

async function waitForBackend(server) {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server boot timeout')), 8000);
    server.stdout.on('data', (data) => {
      if (String(data).includes('listening')) { clearTimeout(timer); resolve(); }
    });
    server.on('exit', (code) => reject(new Error(`server exited early: ${code}`)));
  });
}

function startBackend(port, dataDir, databaseUrl, llm) {
  // 启动前把假配置直接写进该次运行的独立数据库，不依赖环境播种或管理员初始化流程。
  const ai = llm.apiKey ? {
    baseUrl: llm.baseUrl, apiKeyEnc: secretbox.encrypt(llm.apiKey), model: llm.model, timeoutMs: llm.timeoutMs,
  } : {};
  return spawn(process.execPath, [path.join(__dirname, '..', 'src', 'server.js')], {
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, DATABASE_URL: databaseUrl },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function monitorBackend(server) {
  let stderr = '';
  server.stderr.on('data', (data) => { stderr += String(data); });
  return () => stderr;
}

async function stopBackend(server) {
  if (server.exitCode !== null) return;
  await new Promise((resolve) => {
    const timer = setTimeout(resolve, 2000);
    timer.unref();
    server.once('exit', () => { clearTimeout(timer); resolve(); });
    server.kill();
  });
}

function startFakeProvider(requests) {
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      let body = {};
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (_) {}
      requests.push({ authorization: req.headers.authorization, body });
      const userMessage = Array.isArray(body.messages)
        ? body.messages.find((message) => message && message.role === 'user')?.content || ''
        : '';
      const fixture = /fixture:([a-z_]+)/i.exec(String(userMessage))?.[1]?.toLowerCase() || '';
      const send = (status, payload, contentType = 'application/json') => {
        if (res.writableEnded || res.destroyed) return;
        res.writeHead(status, { 'Content-Type': contentType });
        res.end(typeof payload === 'string' ? payload : JSON.stringify(payload));
      };
      if (fixture === 'timeout') {
        setTimeout(() => send(200, { choices: [{ message: { content: 'late reply' } }] }), 1600);
        return;
      }
      if (fixture === 'upstream_error') {
        send(429, { error: { message: UPSTREAM_PRIVATE_MARKER, key: PROVIDER_KEY } });
        return;
      }
      if (fixture === 'invalid_upstream_json') {
        send(200, `${UPSTREAM_PRIVATE_MARKER} ${PROVIDER_KEY}`, 'text/plain');
        return;
      }

      let content = 'Remote model reply';
      if (fixture === 'chat_min') content = 'R';
      if (fixture === 'chat_max') content = 'R'.repeat(8000);
      else if (fixture === 'chat_too_long') content = 'R'.repeat(8001);
      else if (fixture === 'chat_empty') content = '';
      else if (fixture.startsWith('itinerary_')) {
        const itineraryFixture = fixture.slice('itinerary_'.length);
        if (itineraryFixture === 'invalid_json') content = `${UPSTREAM_PRIVATE_MARKER} not-json`;
        else content = JSON.stringify(fakeItinerary(itineraryFixture));
      } else if (fixture === 'missing_content') {
        send(200, { choices: [] });
        return;
      }
      send(200, { choices: [{ message: { content } }] });
    });
  });
  return server;
}

async function runConfiguredAiChecks(access, providerRequests, base = BASE) {
  console.log('> ai configured contract');
  let r = await api('GET', '/api/ai/status', undefined, undefined, base);
  check('AI status rejects missing auth', r.status === 401);
  r = await api('GET', '/api/ai/status', undefined, 'bad-token', base);
  check('AI status rejects invalid auth', r.status === 401);
  r = await api('GET', '/api/ai/status', undefined, access, base);
  check('AI status exposes configured model only', r.status === 200
    && r.json.configured === true && r.json.model === PROVIDER_MODEL
    && Object.keys(r.json).sort().join(',') === 'configured,model'
    && !JSON.stringify(r.json).includes(PROVIDER_KEY));

  r = await api('POST', '/api/ai/chat', { message: 'fixture:chat', locale: 'en' }, undefined, base);
  check('AI chat rejects missing auth', r.status === 401);
  r = await api('POST', '/api/ai/chat', { message: 'fixture:chat', locale: 'en' }, 'bad-token', base);
  check('AI chat rejects invalid auth', r.status === 401);
  r = await api('POST', '/api/ai/itinerary', { prompt: 'fixture:itinerary_min', locale: 'en' }, undefined, base);
  check('AI itinerary rejects missing auth', r.status === 401);
  r = await api('POST', '/api/ai/itinerary', { prompt: 'fixture:itinerary_min', locale: 'en' }, 'bad-token', base);
  check('AI itinerary rejects invalid auth', r.status === 401);

  const forwardedBefore = providerRequests.length;
  r = await api('POST', '/api/ai/chat', { message: 'fixture:chat', locale: 'en' }, access, base);
  check('AI chat returns parsed provider reply', r.status === 200
    && r.json.reply === 'Remote model reply' && r.json.model === PROVIDER_MODEL);
  r = await api('POST', '/api/ai/itinerary', { prompt: 'fixture:itinerary_min', locale: 'en' }, access, base);
  check('AI itinerary returns parsed provider structure', r.status === 200
    && r.json.model === PROVIDER_MODEL && r.json.itinerary.destination === 'D'
    && r.json.itinerary.days[0].activities[0].time === null);
  check('provider receives configured key and model', providerRequests.slice(forwardedBefore).some((request) =>
    request.authorization === `Bearer ${PROVIDER_KEY}` && request.body.model === PROVIDER_MODEL));
  check('itinerary requests JSON mode', providerRequests.slice(forwardedBefore).some((request) =>
    request.body.response_format && request.body.response_format.type === 'json_object'));

  r = await api('POST', '/api/ai/chat', { message: 'x'.repeat(4000), locale: 'l'.repeat(16) }, access, base);
  check('chat accepts exact message and locale maxima', r.status === 200);
  r = await api('POST', '/api/ai/chat', { message: 'x', locale: 'en' }, access, base);
  check('chat accepts one-character message', r.status === 200);
  r = await api('POST', '/api/ai/chat', { message: 'fixture:chat_min', locale: 'en' }, access, base);
  check('chat accepts one-character model reply', r.status === 200 && r.json.reply === 'R');
  r = await api('POST', '/api/ai/chat', { message: PROMPT_PRIVATE_MARKER, locale: 'en' }, access, base);
  check('chat accepts ordinary user prompt', r.status === 200);
  for (const [name, body] of [
    ['empty object', {}], ['null body', null], ['array body', []],
    ['string body', 'message'], ['number body', 5],
    ['empty message', { message: '', locale: 'en' }],
    ['oversized message', { message: 'x'.repeat(4001), locale: 'en' }],
    ['oversized locale', { message: 'x', locale: 'l'.repeat(17) }],
  ]) {
    r = await api('POST', '/api/ai/chat', body, access, base);
    check(`chat rejects ${name}`, r.status === 400);
  }
  for (const [name, body] of [
    ['empty object', {}], ['null body', null], ['array body', []],
    ['string body', 'prompt'], ['number body', 5],
    ['empty prompt', { prompt: '', locale: 'en' }],
    ['oversized prompt', { prompt: 'x'.repeat(4001), locale: 'en' }],
    ['oversized locale', { prompt: 'x', locale: 'l'.repeat(17) }],
  ]) {
    r = await api('POST', '/api/ai/itinerary', body, access, base);
    check(`itinerary rejects ${name}`, r.status === 400);
  }
  const maxPrompt = 'fixture:itinerary_min' + 'x'.repeat(4000 - 'fixture:itinerary_min'.length);
  r = await api('POST', '/api/ai/itinerary', { prompt: maxPrompt, locale: 'l'.repeat(16) }, access, base);
  check('itinerary accepts exact prompt and locale maxima', r.status === 200);

  r = await api('POST', '/api/ai/chat', { message: 'fixture:chat_max', locale: 'en' }, access, base);
  check('chat accepts 8000-character reply', r.status === 200 && r.json.reply.length === 8000);
  for (const fixture of ['chat_too_long', 'chat_empty']) {
    r = await api('POST', '/api/ai/chat', { message: `fixture:${fixture}`, locale: 'en' }, access, base);
    check(`chat rejects ${fixture} model reply`, r.status === 502);
  }

  r = await api('POST', '/api/ai/itinerary', { prompt: 'fixture:itinerary_max', locale: 'en' }, access, base);
  const activities = r.json.itinerary?.days?.flatMap((day) => day.activities || []) || [];
  check('itinerary accepts exact collection and field maxima', r.status === 200
    && r.json.itinerary.days.length === 14 && activities.length === 60
    && r.json.itinerary.days.every((day, index) => day.dayIndex === index));
  for (const fixture of [
    'destination_long', 'destination_empty', 'title_long', 'title_empty',
    'overview_long', 'overview_empty', 'no_days', 'too_many_days',
    'duplicate_day', 'nonsequential_day', 'no_activities', 'too_many_activities',
    'too_many_total', 'activity_title_long', 'activity_title_empty', 'note_long',
    'invalid_time', 'invalid_time_shape', 'invalid_type', 'wrong_shape', 'invalid_json',
  ]) {
    r = await api('POST', '/api/ai/itinerary', { prompt: `fixture:itinerary_${fixture}`, locale: 'en' }, access, base);
    const responseText = JSON.stringify(r.json);
    check(`itinerary rejects ${fixture}`, r.status === 502
      && !responseText.includes(PROVIDER_KEY) && !responseText.includes(UPSTREAM_PRIVATE_MARKER));
  }

  for (const [fixture, expectedStatus] of [
    ['upstream_error', 502], ['invalid_upstream_json', 502],
    ['missing_content', 502], ['timeout', 504],
  ]) {
    r = await api('POST', '/api/ai/chat', { message: `fixture:${fixture}`, locale: 'en' }, access, base);
    const responseText = JSON.stringify(r.json);
    check(`provider ${fixture} maps to sanitized ${expectedStatus}`, r.status === expectedStatus
      && !responseText.includes(PROVIDER_KEY) && !responseText.includes(UPSTREAM_PRIVATE_MARKER));
  }
}

/** `npm test` 包含冒烟测试；没有 TEST_DATABASE_URL 时跳过冒烟并大声提示（CI 始终提供）。 */
async function main() {
  if (!(process.env.TEST_DATABASE_URL || '').trim()) {
    if (process.env.CI === 'true' || process.env.CI === '1') {
      console.error('CI 必须提供 TEST_DATABASE_URL，冒烟测试不允许跳过');
      process.exit(1);
    }
    console.error(`${'!'.repeat(8)} 跳过冒烟测试：未设置 TEST_DATABASE_URL ${'!'.repeat(8)}`);
    recycleTempDir(DATA_DIR);
    process.exit(0);
  }
  // 冒烟测试也要真数据库：用 TEST_DATABASE_URL 建两个独立库（AI 开 / AI 关）。
  const primary = await databases.createDatabase();
  const secondary = await databases.createDatabase();
  const providerRequests = [];
  const fakeProvider = startFakeProvider(providerRequests);
  const providerPort = await listen(fakeProvider);
  const providerBase = `http://127.0.0.1:${providerPort}/v1`;
  await databases.seedDatabase(primary.url, {
    settings: {
      ai: {
        baseUrl: providerBase, apiKeyEnc: secretbox.encrypt(PROVIDER_KEY), model: PROVIDER_MODEL, timeoutMs: 1000,
      },
    },
  });
  const server = startBackend(PORT, DATA_DIR, primary.url, {
    baseUrl: providerBase, apiKey: PROVIDER_KEY, model: PROVIDER_MODEL, timeoutMs: 1000,
  });
  const backendStderr = monitorBackend(server);
  let unavailableServer = null;
  let unavailableStderr = () => '';
  const unavailableDataDir = makeTempDir('smoke-ai-off-');

  try {
    await waitForBackend(server);

    console.log('> health');
    let r = await api('GET', '/api/health');
    check('health 200', r.status === 200 && r.json.status === 'ok');
    check('authMode=local', r.json.authMode === 'local');

    console.log('> auth');
    r = await api('POST', '/api/auth/register',
      { account: '13800138000', nickname: '小游', password: '123456' });
    check('register 201', r.status === 201, JSON.stringify(r.json));
    check('register returns user', r.json.user && r.json.user.nickname === '小游');

    r = await api('POST', '/api/auth/register',
      { account: '13800138000', nickname: '重复', password: '123456' });
    check('duplicate register 409', r.status === 409);

    r = await api('POST', '/api/auth/register',
      { account: 'bad', nickname: 'x', password: '123456' });
    check('bad account 400', r.status === 400);

    r = await api('POST', '/api/auth/huawei', { authorizationCode: 'not-real' });
    check('unconfigured huawei 403', r.status === 403 && r.json.error === 'login_method_disabled');

    r = await api('POST', '/api/auth/login', { account: '13800138000', password: '000000' });
    check('wrong password 401', r.status === 401 && r.json.error === 'invalid_grant');

    r = await api('POST', '/api/auth/login', { account: '13800138000', password: '123456' });
    check('login 200', r.status === 200, JSON.stringify(r.json));
    check('token_type Bearer', r.json.token_type === 'Bearer');
    const access = r.json.access_token;
    const refresh = r.json.refresh_token;
    const userId = r.json.user.id;

    r = await api('GET', '/api/me', undefined, 'bad-token');
    check('me with bad token 401', r.status === 401);
    r = await api('GET', '/api/me', undefined, access);
    check('me 200', r.status === 200 && r.json.user.id === userId);

    console.log('> introspect');
    r = await api('POST', '/api/introspect', { token: access });
    check('introspect active', r.status === 200 && r.json.active === true);
    r = await api('POST', '/api/introspect', { token: 'garbage' });
    check('introspect inactive', r.json.active === false);

    await runConfiguredAiChecks(access, providerRequests);

    console.log('> trips');
    r = await api('POST', '/api/trips', {
      title: '大理慢游', destination: '大理',
      startDate: '2026-10-01', endDate: '2026-10-03', budget: 500, note: '环海骑行',
    }, access);
    check('create trip 201', r.status === 201, JSON.stringify(r.json));
    const tripId = r.json.trip.id;
    check('trip fields', r.json.trip.dayCount === undefined && r.json.trip.budget === 500);

    r = await api('POST', '/api/trips', {
      title: 'x', destination: 'y', startDate: '2026-10-05', endDate: '2026-10-01',
    }, access);
    check('end before start 400', r.status === 400);

    r = await api('GET', '/api/trips', undefined, access);
    check('list trips 1', r.status === 200 && r.json.trips.length === 1);

    r = await api('PUT', `/api/trips/${tripId}`, { title: '大理环海慢游' }, access);
    check('update trip', r.status === 200 && r.json.trip.title === '大理环海慢游');

    console.log('> nested');
    r = await api('POST', `/api/trips/${tripId}/activities`,
      { dayIndex: 0, title: '洱海门', time: '上午' }, access);
    check('add activity', r.status === 201);
    const activityId = r.json.activity.id;
    r = await api('PUT', `/api/trips/${tripId}/activities/${activityId}`, { done: true }, access);
    check('toggle activity', r.status === 200 && r.json.activity.done === true);

    r = await api('POST', `/api/trips/${tripId}/todos`, { title: '订机票' }, access);
    const todoId = r.json.todo.id;
    check('add todo', r.status === 201);
    r = await api('PUT', `/api/trips/${tripId}/todos/${todoId}`, { done: true }, access);
    check('toggle todo', r.json.todo.done === true);

    r = await api('POST', `/api/trips/${tripId}/packing/template`, {}, access);
    check('packing template fills 10', r.json.trip.packing.length === 10,
      `got ${r.json.trip.packing.length}`);
    r = await api('POST', `/api/trips/${tripId}/packing`, { name: '泳衣' }, access);
    check('add packing', r.status === 201);
    const itemId = r.json.item.id;

    r = await api('POST', `/api/trips/${tripId}/expenses`,
      { title: '客栈', amount: 200.5, category: 'hotel' }, access);
    check('add expense', r.status === 201);
    const expenseId = r.json.expense.id;
    r = await api('POST', `/api/trips/${tripId}/expenses`,
      { title: 'x', amount: -5, category: 'food' }, access);
    check('bad expense 400', r.status === 400);
    r = await api('PUT', `/api/trips/${tripId}/budget`, { budget: 300 }, access);
    check('set budget', r.status === 200 && r.json.trip.budget === 300);

    console.log('> bookings / journal / members');
    r = await api('POST', `/api/trips/${tripId}/bookings`, {
      type: 'flight', title: 'MU5137 浦东-大阪',
      provider: '东航', confirmationNo: 'PNR123',
      start: '2026-10-01T08:00:00Z', note: 'T1 值机',
    }, access);
    check('add booking', r.status === 201, JSON.stringify(r.json));
    const bookingId = r.json.booking.id;
    r = await api('POST', `/api/trips/${tripId}/bookings`, { title: 'x', type: 'bad' }, access);
    check('bad booking type 400', r.status === 400);
    r = await api('POST', `/api/trips/${tripId}/journal`,
      { dayIndex: 0, text: '到大阪了,风很舒服', mood: 'happy', title: '落地' }, access);
    check('add journal', r.status === 201);
    const entryId = r.json.entry.id;
    r = await api('POST', `/api/trips/${tripId}/journal`, { dayIndex: 0, text: '' }, access);
    check('empty journal 400', r.status === 400);
    r = await api('PUT', `/api/trips/${tripId}/members`,
      { members: ['妈妈', '老王', ' '] }, access);
    check('set members', r.status === 200 && r.json.trip.members.join(',') === '妈妈,老王');

    console.log('> favorites & stats & destinations');
    r = await api('POST', '/api/favorites/dali', undefined, access);
    check('favorite dali', r.status === 200 && r.json.ids.includes('dali'));
    r = await api('POST', '/api/favorites/nope', undefined, access);
    check('favorite unknown 404', r.status === 404);
    r = await api('GET', '/api/favorites', undefined, access);
    check('list favorites', r.json.ids.length === 1);

    r = await api('GET', '/api/destinations');
    check('destinations 6', r.status === 200 && r.json.destinations.length === 6);
    r = await api('GET', '/api/destinations/kyoto');
    check('destination detail', r.status === 200 && r.json.destination.name === '京都');

    r = await api('GET', '/api/stats', undefined, access);
    check('stats', r.status === 200 && r.json.stats.trips === 1
      && r.json.stats.favorites === 1 && r.json.stats.totalSpent === 200.5,
      JSON.stringify(r.json));

    console.log('> refresh & logout');
    r = await api('POST', '/api/auth/refresh', { refresh_token: refresh });
    check('refresh rotates', r.status === 200 && r.json.access_token !== access);
    const newAccess = r.json.access_token;
    r = await api('POST', '/api/auth/refresh', { refresh_token: refresh });
    check('old refresh revoked', r.status === 401);

    r = await api('DELETE', `/api/trips/${tripId}/expenses/${expenseId}`, undefined, newAccess);
    check('delete expense', r.status === 200);
    r = await api('DELETE', `/api/trips/${tripId}/bookings/${bookingId}`, undefined, newAccess);
    check('delete booking', r.status === 200);
    r = await api('DELETE', `/api/trips/${tripId}/journal/${entryId}`, undefined, newAccess);
    check('delete journal', r.status === 200);
    r = await api('DELETE', `/api/trips/${tripId}/packing/${itemId}`, undefined, newAccess);
    check('delete packing', r.status === 200);
    r = await api('DELETE', `/api/trips/${tripId}/todos/${todoId}`, undefined, newAccess);
    check('delete todo', r.status === 200);
    r = await api('DELETE', `/api/trips/${tripId}/activities/${activityId}`, undefined, newAccess);
    check('delete activity', r.status === 200);
    r = await api('DELETE', `/api/trips/${tripId}`, undefined, newAccess);
    check('delete trip', r.status === 200);
    r = await api('GET', '/api/trips', undefined, newAccess);
    check('trips empty', r.json.trips.length === 0);

    r = await api('POST', '/api/auth/logout',
      { refresh_token: r.json && undefined, access_token: newAccess });
    check('logout', r.status === 200 && r.json.revoked === true);
    r = await api('GET', '/api/me', undefined, newAccess);
    check('token dead after logout', r.status === 401);

    r = await api('GET', '/api/nope');
    check('unknown route 404', r.status === 404);

    await stopBackend(server);
    unavailableServer = startBackend(PORT + 1000, unavailableDataDir, secondary.url, {});
    unavailableStderr = monitorBackend(unavailableServer);
    await waitForBackend(unavailableServer);
    const unavailableBase = `http://127.0.0.1:${PORT + 1000}`;
    r = await api('POST', '/api/auth/register',
      { account: '13900139000', nickname: 'AI off', password: '123456' }, undefined, unavailableBase);
    check('AI-off server still registers users', r.status === 201);
    r = await api('POST', '/api/auth/login',
      { account: '13900139000', password: '123456' }, undefined, unavailableBase);
    const unavailableAccess = r.json.access_token;
    check('AI-off server still authenticates', r.status === 200 && Boolean(unavailableAccess));
    r = await api('GET', '/api/ai/status', undefined, unavailableAccess, unavailableBase);
    check('unset provider reports unavailable without a key', r.status === 200
      && r.json.configured === false && r.json.model === null
      && !JSON.stringify(r.json).includes(PROVIDER_KEY));
    r = await api('GET', '/api/health', undefined, undefined, unavailableBase);
    check('AI-off server keeps health API available', r.status === 200 && r.json.status === 'ok');
    r = await api('POST', '/api/ai/chat', { message: 'hello', locale: 'en' }, unavailableAccess, unavailableBase);
    check('unconfigured chat has stable unavailable response', r.status === 503);
    r = await api('POST', '/api/ai/itinerary', { prompt: 'plan', locale: 'en' }, unavailableAccess, unavailableBase);
    check('unconfigured itinerary has stable unavailable response', r.status === 503);

    const allLogs = backendStderr() + unavailableStderr();
    check('prompts, provider key, and upstream details stay out of backend logs',
      !allLogs.includes(PROMPT_PRIVATE_MARKER) && !allLogs.includes(PROVIDER_KEY)
        && !allLogs.includes(UPSTREAM_PRIVATE_MARKER));
  } finally {
    await stopBackend(server);
    if (unavailableServer) await stopBackend(unavailableServer);
    fakeProvider.closeAllConnections?.();
    await new Promise((resolve) => fakeProvider.close(resolve));
    recycleTempDir(unavailableDataDir);
    await primary.drop().catch(() => {});
    await secondary.drop().catch(() => {});
  }

  console.log(`\nsmoke result: ${passed} passed, ${failed} failed`);
  recycleTempDir(DATA_DIR);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('smoke crashed:', err);
  process.exit(1);
});