'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const planning = require('../web/assets/planning');
const hotelsMod = require('../web/assets/hotels');
const tripsRoute = require('../src/routes/trips');
const { loadApi } = require('./helpers/web-sandbox');

function loadWebViews(href = 'https://trip.example.com/') {
  const api = loadApi({ href });
  const hotelsSource = fs.readFileSync(path.resolve(__dirname, '../web/assets/hotels.js'), 'utf8');
  vm.runInContext(hotelsSource, api.context);
  const appSource = fs.readFileSync(path.resolve(__dirname, '../web/assets/app.js'), 'utf8').replace(/\r\n/g, '\n');
  const end = '  boot();\n})();';
  assert.ok(appSource.includes(end), 'app boot marker must stay unique');
  vm.runInContext(
    appSource.replace(
      end,
      '  window.views = { S, NAV, TABS, parseHash, planPanel, checklistPanel, budgetPanel, bookPanel, memoriesPanel, destsHTML, destHTML, hotelsHTML, hotelDetailHTML, profileHTML };\n})();',
    ),
    api.context,
  );
  const v = api.context.views;
  v.S.conn = { mode: 'demo', base: '', sameOrigin: true, explicitBase: false, authMode: 'local' };
  v.S.user = { id: 'u_demo', account: '13800138000', nickname: '林夏', role: 'user' };
  return { ...v, api };
}

// ============================ 1. 12306 Rail Detection & Card ============================

test('isRailActivity detects train numbers, locationTags, and rail keywords while ignoring non-rail', () => {
  assert.equal(planning.isRailActivity({ type: 'transport', title: '城际出行', vehicleNumber: 'G103' }), true);
  assert.equal(planning.isRailActivity({ type: 'transport', title: '出差', vehicleNumber: 'D301' }), true);
  assert.equal(planning.isRailActivity({ type: 'transport', title: '动车', vehicleNumber: 'C2001' }), true);
  assert.equal(planning.isRailActivity({ type: 'transport', title: '普快', vehicleNumber: 'K511' }), true);
  assert.equal(planning.isRailActivity({ type: 'transport', title: '高铁去杭州' }), true);
  assert.equal(planning.isRailActivity({ type: 'transport', title: '12306 购票' }), true);
  assert.equal(planning.isRailActivity({ type: 'transport', title: '前往车站', locationTag: 'highSpeedRail' }), true);
  assert.equal(planning.isRailActivity({ type: 'transport', title: '接驳', locationTag: 'railStation' }), true);

  // Non-rail transport and non-transport items must not match
  assert.equal(planning.isRailActivity({ type: 'transport', title: '直飞航班', vehicleNumber: 'MU5101' }), false);
  assert.equal(planning.isRailActivity({ type: 'transport', title: '地铁 2 号线', vehicleNumber: 'Line 2' }), false);
  assert.equal(planning.isRailActivity({ type: 'transport', title: '机场大巴' }), false);
  assert.equal(planning.isRailActivity({ type: 'sightseeing', title: '高铁博物馆' }), false);
  assert.equal(planning.isRailActivity(null), false);
});

test('railCopyText formats station names, train number, and date cleanly', () => {
  const trip = { startDate: '2026-05-01' };
  const text = planning.railCopyText(trip, {
    type: 'transport',
    title: '高铁',
    fromLocation: '上海虹桥',
    toLocation: '杭州东',
    vehicleNumber: 'G103',
    departureDate: '2026-05-01',
    departureTime: '08:30',
  });
  assert.match(text, /上海虹桥 杭州东/);
  assert.match(text, /G103/);
  assert.match(text, /2026-05-01/);
});

test('planPanel renders 12306 neutral redirect card and permanent disclaimer only on rail items', () => {
  const { S, planPanel } = loadWebViews();
  S.day = 0;
  S.trip = {
    id: 't_rail',
    title: '杭城周末',
    destination: '杭州',
    startDate: '2026-05-01',
    endDate: '2026-05-02',
    members: [],
    activities: [
      {
        id: 'a_rail',
        dayIndex: 0,
        type: 'transport',
        title: '高铁',
        fromLocation: '上海虹桥',
        toLocation: '杭州东',
        vehicleNumber: 'G103',
        departureDate: '2026-05-01',
        departureTime: '08:30',
      },
      {
        id: 'a_flight',
        dayIndex: 0,
        type: 'transport',
        title: '航班',
        fromLocation: '上海浦东',
        toLocation: '大阪关西',
        vehicleNumber: 'MU5101',
        departureDate: '2026-05-01',
        departureTime: '14:00',
      },
    ],
    todos: [],
    packing: [],
    expenses: [],
    bookings: [],
    journal: [],
  };
  const html = planPanel();
  assert.equal((html.match(/class="rail-12306-card"/g) || []).length, 1, 'only rail transport gets 12306 card');
  assert.match(html, /href="https:\/\/www\.12306\.cn\/"/);
  assert.match(html, /target="_blank" rel="noopener noreferrer"/);
  assert.match(html, /复制站名与车次/);
  assert.ok(html.includes(planning.RAIL_DISCLAIMER), 'mandatory permanent 12306 disclaimer must be visible');
});

// ============================ 2. AA Split & Backend Optional Expense Fields ============================

test('splitEquallyCents distributes integer cents with zero rounding drift', () => {
  assert.deepEqual(
    planning.splitEquallyCents(100, ['林夏', '阿哲', '小舟']),
    [
      { member: '林夏', amountCents: 3334 },
      { member: '阿哲', amountCents: 3333 },
      { member: '小舟', amountCents: 3333 },
    ],
  );
  assert.deepEqual(
    planning.splitEquallyCents(1, ['A', 'B', 'C']),
    [
      { member: 'A', amountCents: 34 },
      { member: 'B', amountCents: 33 },
      { member: 'C', amountCents: 33 },
    ],
  );
  assert.deepEqual(planning.splitEquallyCents(0, ['A', 'B']), []);
  assert.deepEqual(planning.splitEquallyCents(100, []), []);
});

test('calculateExpenseBalances and calculateSettlements match TripFinanceService integer-cents algorithm', () => {
  const trip = {
    members: ['林夏', '阿哲', '小舟'],
    expenses: [
      { amount: 100, payer: '林夏', participants: ['林夏', '阿哲', '小舟'], currency: 'CNY' },
      { amount: 60, payer: '阿哲', participants: ['林夏', '阿哲'], currency: 'CNY' },
      { amount: 5000, payer: '林夏', participants: ['林夏', '阿哲'], currency: 'JPY' }, // foreign tracked separately
    ],
  };
  const res = planning.calculateExpenseBalances(trip, '林夏');
  assert.equal(res.totalByCurrency.JPY, 500000);
  assert.equal(res.totalByCurrency.CNY, 16000);

  // Expense 1 (10000 cents / 3): 林夏 3334, 阿哲 3333, 小舟 3333; paid 林夏 10000
  // Expense 2 (6000 cents / 2): 林夏 3000, 阿哲 3000; paid 阿哲 6000
  assert.equal(res.paidCny['林夏'], 10000);
  assert.equal(res.owedCny['林夏'], 6334);
  assert.equal(res.balancesCny['林夏'], 3666);

  assert.equal(res.paidCny['阿哲'], 6000);
  assert.equal(res.owedCny['阿哲'], 6333);
  assert.equal(res.balancesCny['阿哲'], -333);

  assert.equal(res.paidCny['小舟'] || 0, 0);
  assert.equal(res.owedCny['小舟'], 3333);
  assert.equal(res.balancesCny['小舟'], -3333);

  // Sum of net balances is strictly 0
  const totalNet = Object.values(res.balancesCny).reduce((acc, v) => acc + v, 0);
  assert.equal(totalNet, 0);

  // Settlements pay back 林夏 exactly 3666 cents
  const settleSum = res.settlements.reduce((acc, s) => acc + s.amountCents, 0);
  assert.equal(settleSum, 3666);
  assert.equal(res.settlements.length, 2);
});

test('normalizeExpenseFields preserves backward compatibility when optional fields are omitted', () => {
  assert.deepEqual(
    tripsRoute.normalizeExpenseFields({ title: '拉面', amount: 88, category: 'food' }),
    { value: { title: '拉面', amount: 88, category: 'food' } },
  );
  assert.deepEqual(
    tripsRoute.normalizeExpenseFields({ title: '晚餐', amount: 120, category: 'food', payer: '林夏', participants: ['林夏', '阿哲', '林夏'], currency: 'usd' }),
    { value: { title: '晚餐', amount: 120, category: 'food', payer: '林夏', participants: ['林夏', '阿哲'], currency: 'USD' } },
  );
  assert.match(tripsRoute.normalizeExpenseFields({ title: '餐费', amount: 50, payer: 'x'.repeat(45) }).error, /付款人/);
  assert.match(tripsRoute.normalizeExpenseFields({ title: '餐费', amount: 50, participants: 'not-array' }).error, /参与分摊/);
  assert.match(tripsRoute.normalizeExpenseFields({ title: '餐费', amount: 50, currency: 'RMB123' }).error, /币种/);
});

test('demo api supports optional expense fields (POST/PUT), prep, documents, and hotel booking metadata', async () => {
  const api = loadApi({ href: 'https://trip.example.com/?demo=1' });
  await api.TW.useDemo();
  await api.TW.login(api.TW.DEMO_ACCOUNT.account, api.TW.DEMO_ACCOUNT.password);
  const { trips } = await api.TW.get('/api/trips');
  assert.ok(trips.length > 0);
  const tripId = trips[0].id;

  // POST expense with optional AA fields
  const created = await api.TW.post('/api/trips/' + tripId + '/expenses', {
    title: '怀石料理',
    amount: 300,
    category: 'food',
    payer: '林夏',
    participants: ['林夏', '阿哲'],
    currency: 'CNY',
  });
  assert.equal(created.expense.payer, '林夏');
  assert.deepEqual(Array.from(created.expense.participants), ['林夏', '阿哲']);
  assert.equal(created.expense.currency, 'CNY');

  // PUT expense update
  const updated = await api.TW.put('/api/trips/' + tripId + '/expenses/' + created.expense.id, {
    amount: 360,
    payer: '阿哲',
  });
  assert.equal(updated.expense.amount, 360);
  assert.equal(updated.expense.payer, '阿哲');

  // Prep CRUD
  const prepRes = await api.TW.post('/api/trips/' + tripId + '/prep', { title: '办理签证', dueDate: '2026-04-20' });
  assert.equal(prepRes.item.title, '办理签证');
  assert.equal(prepRes.item.done, false);
  const prepToggle = await api.TW.put('/api/trips/' + tripId + '/prep/' + prepRes.item.id, { done: true });
  assert.equal(prepToggle.item.done, true);

  // Documents CRUD
  const docRes = await api.TW.post('/api/trips/' + tripId + '/documents', { title: '电子签确认函', category: 'visa', docNo: 'JP2026' });
  assert.equal(docRes.document.docNo, 'JP2026');

  // Optional hotel booking metadata
  const bkRes = await api.TW.post('/api/trips/' + tripId + '/bookings', {
    type: 'hotel',
    title: '祇园花见町屋酒店',
    provider: '携程',
    priceCents: 126000,
    currency: 'CNY',
    sourceProvider: 'ctrip',
    hotelId: 'htl_demo_kyoto_gion',
    outboundUrl: 'https://hotels.ctrip.com/',
  });
  assert.equal(bkRes.booking.priceCents, 126000);
  assert.equal(bkRes.booking.sourceProvider, 'ctrip');
});

test('budgetPanel renders AA split balances, settlement suggestions, and expense payer badges', () => {
  const { S, budgetPanel } = loadWebViews();
  S.trip = {
    id: 't_aa',
    title: '京都之行',
    destination: '京都',
    startDate: '2026-05-01',
    endDate: '2026-05-04',
    budget: 5000,
    members: ['林夏', '阿哲'],
    activities: [],
    todos: [],
    packing: [],
    bookings: [],
    journal: [],
    expenses: [
      { id: 'e1', title: '町屋住宿', amount: 1200, category: 'hotel', payer: '林夏', participants: ['林夏', '阿哲'], currency: 'CNY' },
    ],
  };
  const html = budgetPanel();
  assert.match(html, /AA 分账与结算/);
  assert.match(html, /结算建议/);
  assert.match(html, /阿哲/);
  assert.match(html, /林夏/);
  assert.match(html, /id="exp-currency"/);
  assert.match(html, /id="exp-payer"/);
  assert.match(html, /id="exp-participants"/);
});

// ============================ 3. Hotel Search, Detail & Compliance ============================

test('hotels module filters, sorts, and renders compliant search and detail views without checkout UI', async () => {
  const searchData = await hotelsMod.searchHotels({ city: '京都', checkIn: '2026-05-01', checkOut: '2026-05-03' }, { conn: () => ({ mode: 'demo' }) });
  assert.ok(searchData.hotels.length >= 2);

  const only5Star = hotelsMod.filterAndSortHotels(searchData.hotels, { star: '5', sort: 'price_asc' });
  assert.ok(only5Star.every((h) => h.starRating >= 5));

  const searchHtml = hotelsMod.renderHotelSearchHTML({
    city: '京都',
    checkIn: '2026-05-01',
    checkOut: '2026-05-03',
    guests: 2,
    results: searchData.hotels,
    meta: searchData.meta,
  });
  assert.match(searchHtml, /由携程\/飞猪提供预订与履约服务/);
  assert.match(searchHtml, /参考价以跳转后官方页面实时展示为准/);
  assert.doesNotMatch(searchHtml, /立即支付|去结算|购物车/);

  const detailData = await hotelsMod.getHotelDetail(searchData.hotels[0].hotelId, { checkIn: '2026-05-01', checkOut: '2026-05-03' }, { conn: () => ({ mode: 'demo' }) });
  const detailHtml = hotelsMod.renderHotelDetailHTML(detailData.hotel, { city: '京都' }, 0);
  assert.match(detailHtml, /由携程提供预订与履约服务/);
  assert.match(detailHtml, /由飞猪提供预订与履约服务/);
  assert.match(detailHtml, /参考价以跳转后官方页面实时展示为准/);
  assert.match(detailHtml, /target="_blank" rel="noopener noreferrer"/);
  assert.match(detailHtml, /data-ota-click="1"/);
  assert.match(detailHtml, /data-act="hotel-add-to-trip"/);
  assert.doesNotMatch(detailHtml, /立即支付|去结算|购物车/);
});

test('recordOutboundClick posts non-blocking web click attribution payload', () => {
  const calls = [];
  const fakeTW = {
    conn: () => ({ mode: 'remote', base: '' }),
    post: (pathUrl, body) => { calls.push({ pathUrl, body }); return Promise.resolve({ ok: true }); },
  };
  hotelsMod.recordOutboundClick({
    channel: 'ctrip',
    hotelId: 'htl_demo_kyoto_gion',
    referencePrice: 1260,
    currency: 'cny',
    city: '京都',
  }, fakeTW);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].pathUrl, '/api/ota/clicks');
  assert.equal(calls[0].body.clientType, 'web');
  assert.equal(calls[0].body.channel, 'ctrip');
  assert.equal(calls[0].body.hotelId, 'htl_demo_kyoto_gion');
  assert.equal(calls[0].body.referencePrice, 1260);
  assert.equal(calls[0].body.currency, 'CNY');
  assert.ok(calls[0].body.sessionId);
});

// ============================ 4. Unified 4-Tab Nav & 6 Core Trip Modules ============================

test('unified 4-tab nav, 6 core trip tabs, sub-segments, hash routes, and profile view', () => {
  const { S, NAV, TABS, parseHash, checklistPanel, memoriesPanel, destsHTML, bookPanel, profileHTML } = loadWebViews('https://trip.example.com/#/hotels?city=%E6%88%90%E9%83%BD');

  assert.deepEqual(JSON.parse(JSON.stringify(NAV.map((n) => [n.id, n.label]))), [
    ['home', '首页'],
    ['trips', '行程'],
    ['dests', '探索'],
    ['profile', '我的'],
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(TABS.map((t) => [t.id, t.label]))), [
    ['plan', '安排'],
    ['book', '预订'],
    ['checklist', '清单'],
    ['budget', '预算'],
    ['memories', '回忆'],
    ['members', '同行'],
  ]);

  const parsed = parseHash();
  assert.equal(parsed.view, 'hotels');
  assert.equal(parsed.params.city, '成都');

  S.trip = {
    id: 't_mod',
    title: '大理漫游',
    destination: '大理',
    startDate: '2026-06-01',
    endDate: '2026-06-03',
    members: ['林夏'],
    activities: [],
    todos: [{ id: 'td1', title: '查天气', done: false }],
    packing: [{ id: 'pk1', name: '防晒霜', done: false }],
    prep: [{ id: 'pr1', title: '买旅游保险', done: false }],
    documents: [{ id: 'd1', title: '机票行程单', category: 'ticket', refNo: 'CA1234' }],
    expenses: [],
    bookings: [],
    journal: [{ id: 'j1', dayIndex: 0, title: '洱海日落', text: '很美', mood: 'happy' }],
  };

  S.checklistSub = 'prep';
  const clHtml = checklistPanel();
  assert.match(clHtml, /data-sub="todo"/);
  assert.match(clHtml, /data-sub="pack"/);
  assert.match(clHtml, /data-sub="prep"/);
  assert.match(clHtml, /data-sub="docs"/);
  assert.match(clHtml, /买旅游保险/);

  S.memoriesSub = 'cards';
  const memHtml = memoriesPanel();
  assert.match(memHtml, /data-sub="journal"/);
  assert.match(memHtml, /data-sub="cards"/);
  assert.match(memHtml, /洱海日落/);

  assert.match(destsHTML(), /data-go="hotels"/);
  assert.match(bookPanel(), /data-act="hotels-from-trip"/);
  assert.match(profileHTML(), /外观与偏好/);
  assert.match(profileHTML(), /林夏/);
});
