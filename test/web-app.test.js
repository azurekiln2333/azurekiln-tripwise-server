'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { openViews } = require('./helpers/web-views');

test('login artwork resolves relative to its stylesheet', async () => {
  const stylesheet = path.resolve(__dirname, '../web/assets/style.css');
  const css = fs.readFileSync(stylesheet, 'utf8');
  const artwork = css.match(/url\("([^"]*login\.jpg)"\)/);
  assert.ok(artwork, 'login artwork must be declared');
  assert.ok(fs.existsSync(path.resolve(path.dirname(stylesheet), artwork[1])), 'login artwork must exist at the CSS-relative path');
});

const ENTRY = `
  export { S } from './store.js';
  export { parseMembers } from './format.js';
  export { savedPlaces } from './planning.js';
  export { useActivityForm } from './trip/activity-form.js';
  export { default as AccountMenu } from './components/AccountMenu.vue';
  export { default as ActivityFields } from './trip/ActivityFields.vue';
  export { default as ConnCard } from './components/ConnCard.vue';
  export { default as LoginView } from './views/LoginView.vue';
  export { default as PlanPanel } from './trip/PlanPanel.vue';
  export { default as TripFormDialog } from './dialogs/TripFormDialog.vue';
`;

async function views(options) {
  const v = await openViews('app', ENTRY, { href: 'https://trip.example.com/', ...options });
  v.S.conn = { mode: 'remote', base: 'https://trip.example.com', sameOrigin: true, explicitBase: false, authMode: 'local' };
  return {
    ...v,
    loginHTML: () => v.html(v.LoginView),
    connCardHTML: () => v.html(v.ConnCard),
    menuHTML: () => v.html(v.AccountMenu),
    planPanel: () => v.html(v.PlanPanel),
    activityFieldsHTML: (prefix, type, day, activity) => v.html(v.ActivityFields, { type, form: v.useActivityForm(prefix, day, activity || undefined) }),
  };
}

test('SSO-only login has one primary method, no credentials, register, separator or Huawei', async () => {
  const { S, loginHTML } = await views();
  S.auth = { methods: { password: false, register: false, huawei: false, sso: true }, sso: { providerName: '组织认证' } };
  const html = loginHTML();
  assert.match(html, /使用 组织认证 登录/);
  assert.match(html, /btn-primary btn-block" data-act="sso-login"/);
  for (const absent of ['id="lf-acc"', 'id="lf-pw"', 'data-mode="register"', 'class="or"', 'data-act="huawei"', '连接其他地址', '演示账号']) assert.ok(!html.includes(absent), absent);
  assert.equal((html.match(/data-act="sso-login"/g) || []).length, 1);
});

test('login methods exactly follow server flags and provider names are escaped', async () => {
  const { S, loginHTML } = await views();
  S.auth = { methods: { password: true, register: false, huawei: false, sso: true }, sso: { providerName: '<img src=x>' } };
  const html = loginHTML();
  assert.match(html, /id="lf-acc"/);
  assert.doesNotMatch(html, /data-mode="register"|data-act="huawei"|<img src=x>/);
  assert.match(html, /&lt;img src=x&gt;/);
  assert.match(html, /class="or"/);
  S.auth.methods = { password: false, register: true, huawei: false, sso: false };
  assert.match(loginHTML(), /当前没有可用的登录方式/);
  assert.doesNotMatch(loginHTML(), /id="lf-acc"|data-mode="register"/);
});

test('offline card offers retry and explicit demo without demo credentials or login methods', async () => {
  const { S, loginHTML } = await views();
  S.conn.mode = 'offline';
  S.auth = null;
  const html = loginHTML();
  assert.match(html, /未连接服务/);
  assert.match(html, /data-act="reconnect-login"/);
  assert.match(html, /data-act="use-demo"/);
  assert.doesNotMatch(html, /演示账号|13800138000|data-act="auth-submit"/);
});

test('demo credentials and address overrides only appear in the intended modes', async () => {
  const { S, loginHTML, connCardHTML } = await views();
  S.conn.mode = 'demo';
  S.auth = { methods: { password: true, register: true, huawei: false, sso: false } };
  assert.match(loginHTML(), /演示账号/);
  assert.match(connCardHTML(), /连接真实服务/);
  S.conn.mode = 'remote';
  S.conn.explicitBase = true;
  S.connOpen = true;
  assert.match(connCardHTML(), /id="api-base"/);
});

test('only administrators see the same-origin admin entry', async () => {
  const { S, menuHTML } = await views();
  S.user = { nickname: '旅人', account: 'user@example.com', role: 'user' };
  assert.doesNotMatch(menuHTML(), /管理后台/);
  S.user.role = 'admin';
  assert.match(menuHTML(), /href="\/admin"/);
  assert.match(menuHTML(), /管理后台/);
});

function tripFixture(overrides = {}) {
  return {
    id: 'trip-1', title: '杭州周末', destination: '杭州',
    startDate: '2035-10-01', endDate: '2035-10-03',
    note: '', budget: null, activities: [], todos: [], packing: [], expenses: [], bookings: [], journal: [], members: ['林夏'],
    ...overrides,
  };
}

async function planViews(trip, day = 0) {
  const v = await views();
  v.S.trip = trip;
  v.S.tab = 'plan';
  v.S.day = day;
  v.S.user = { nickname: '林夏' };
  return v;
}

test('plan panel renders the location type with its tag, address and description', async () => {
  const v = await planViews(tripFixture({ activities: [
    { id: 'a1', dayIndex: 0, title: '杭州东站', time: '09:00', type: 'location', note: '南广场集合', locationTag: 'highSpeedRail', address: '浙江省杭州市上城区全福桥路 2 号', description: '高铁出站后往南广场走', done: false },
  ] }));
  const html = v.planPanel();
  assert.match(html, /data-act="act-type" data-type="location"/);
  assert.match(html, /杭州东站/);
  assert.match(html, /高铁站/);
  assert.match(html, /全福桥路/);
  assert.match(html, /高铁出站后往南广场走/);
  assert.match(html, /南广场集合/);
  assert.match(html, /--dot: var\(--t-location\)/);
  assert.match(html, /id="dl-trip-places"/);
  assert.match(html, /<option value="杭州"><\/option>/);
});

test('transport cards show both endpoints, vehicle, timing and a jump back to the departure day', async () => {
  const v = await planViews(tripFixture({ activities: [
    { id: 'a1', dayIndex: 0, title: '高铁去杭州', time: '08:00', type: 'transport', fromLocation: '上海虹桥', toLocation: '杭州东',
      vehicleNumber: 'G7501', departureDate: '2035-10-01', departureTime: '08:00', arrivalDate: '2035-10-02', arrivalTime: '01:30', done: false },
  ] }), 1);
  const html = v.planPanel();
  assert.match(html, /上海虹桥/);
  assert.match(html, /杭州东/);
  assert.match(html, /G7501/);
  assert.match(html, /08:00/);
  assert.match(html, /is-linked/);
  assert.match(html, /来自第 1 天/);
  assert.match(html, /data-act="day" data-day="0"/);
  // 跨天联动的交通不能再被误删
  assert.doesNotMatch(html, /data-act="del-activity" data-id="a1"/);
});

test('hotel and sightseeing cards expose stay times and collapsible ticket details', async () => {
  const v = await planViews(tripFixture({ activities: [
    { id: 'h1', dayIndex: 0, title: '湖畔民宿', time: null, type: 'hotel', address: '西湖区北山街 1 号', checkInTime: '15:00', checkOutTime: '11:00', description: '含早餐', done: false },
    { id: 's1', dayIndex: 0, title: '灵隐寺', time: '10:00', type: 'sightseeing', address: '西湖区灵隐路 1 号', description: '早去人少',
      ticketInfo: { price: 45, currency: 'CNY', validFrom: '2035-10-01', validUntil: '2035-10-03', reservationRequired: true, reservationAdvanceDays: 7 }, done: false },
  ] }));
  const html = v.planPanel();
  assert.match(html, /北山街 1 号/);
  assert.match(html, /入住 15:00/);
  assert.match(html, /退房 11:00/);
  assert.match(html, /<details class="ticket-box">/);
  assert.match(html, /CNY 45/);
  assert.match(html, /需提前 7 天预约/);
  assert.match(html, /灵隐路 1 号/);
});

test('overlapping start times raise a non-blocking conflict banner', async () => {
  const v = await planViews(tripFixture({ activities: [
    { id: 'a1', dayIndex: 0, title: '早饭', time: '09:00', type: 'food', done: false },
    { id: 'a2', dayIndex: 0, title: '博物馆', time: '09:30', type: 'sightseeing', done: false },
  ] }));
  const html = v.planPanel();
  assert.match(html, /class="conflict-banner"/);
  assert.match(html, /时间重叠/);
  assert.match(html, /data-act="add-activity"/, 'the banner must not replace the add form');
});

test('a clean day has no conflict banner and a single-day trip has no swap control', async () => {
  const clean = await planViews(tripFixture({ activities: [{ id: 'a1', dayIndex: 0, title: '灵隐寺', time: '09:00', type: 'sightseeing', done: false }] }));
  assert.doesNotMatch(clean.planPanel(), /conflict-banner/);
  const single = await planViews(tripFixture({ endDate: '2035-10-01' }));
  assert.doesNotMatch(single.planPanel(), /data-act="swap-day"/);
  const multi = await planViews(tripFixture());
  assert.match(multi.planPanel(), /data-act="swap-day" data-day="0"/);
});

test('own activities get accessible move buttons that stop at the ends', async () => {
  const v = await planViews(tripFixture({ activities: [
    { id: 'a1', dayIndex: 0, title: '第一站', time: '09:00', type: 'sightseeing', done: false },
    { id: 'a2', dayIndex: 0, title: '第二站', time: '10:30', type: 'food', done: false },
  ] }));
  const html = v.planPanel();
  assert.match(html, /data-act="move-act-down" data-id="a1"/);
  assert.match(html, /data-act="move-act-up" data-id="a2"/);
  const root = v.mount(v.PlanPanel);
  const disabled = (act, id) => root.querySelector(`[data-act="${act}"][data-id="${id}"]`).disabled;
  assert.equal(disabled('move-act-up', 'a1'), true);
  assert.equal(disabled('move-act-down', 'a2'), true);
  assert.equal(disabled('move-act-down', 'a1'), false);
  assert.match(html, /aria-label="上移:第一站"/);
});

test('the add form switches field sets per node type and keeps the shared field ids', async () => {
  const v = await views();
  const { activityFieldsHTML } = v;
  // 没有行程时表单也不能崩，日期回退到今天；有行程时按所选天默认。
  const d = new Date();
  const today = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  assert.equal(activityFieldsHTML('act', 'transport', 1, null).match(/id="act-dep-date"[^>]*value="(\d{4}-\d{2}-\d{2})"/)[1], today);
  v.S.trip = tripFixture();
  for (const [type, expected] of [
    ['location', ['act-loc-tag', 'act-address', 'act-time', 'act-desc']],
    ['transport', ['act-from', 'act-to', 'act-vehicle', 'act-dep-date', 'act-dep-time', 'act-arr-date', 'act-arr-time', 'act-desc']],
    ['hotel', ['act-address', 'act-checkin', 'act-checkout', 'act-desc']],
    ['sightseeing', ['act-address', 'act-time', 'act-tk-price', 'act-tk-currency', 'act-tk-from', 'act-tk-until', 'act-tk-req', 'act-tk-days']],
    ['food', ['act-address', 'act-time', 'act-desc']],
    ['shopping', ['act-address', 'act-time', 'act-desc']],
    ['free', ['act-time', 'act-desc']],
  ]) {
    const html = activityFieldsHTML('act', type, 0, null);
    assert.match(html, /id="act-title"/, type);
    assert.match(html, /id="act-note"/, type);
    for (const id of expected) assert.match(html, new RegExp('id="' + id + '"'), type + ' needs ' + id);
    if (type !== 'transport') assert.doesNotMatch(html, /id="act-from"/, type);
    if (type === 'sightseeing') assert.match(html, /id="act-tk-currency"[^>]*value="CNY"/);
  }
  const transport = activityFieldsHTML('act', 'transport', 1, null);
  assert.match(transport, /id="act-dep-date"[^>]*value="2035-10-02"/, 'defaults to the selected day');
  assert.match(transport, /id="act-arr-date"[^>]*value="2035-10-02"/);
  assert.match(transport, /list="dl-trip-places"/);
  assert.doesNotMatch(activityFieldsHTML('act', 'free', 0, null), /act-address/);
});

test('saved place names feed the transport datalist without duplicates', async () => {
  const { savedPlaces } = await views();
  const names = Array.from(savedPlaces(tripFixture({ activities: [
    { id: 'a1', dayIndex: 0, title: '杭州东站', type: 'location' },
    { id: 'a2', dayIndex: 0, title: '西湖', type: 'sightseeing' },
    { id: 'a3', dayIndex: 0, title: '去西湖', type: 'transport', fromLocation: '杭州东站', toLocation: '西湖' },
  ] })));
  assert.equal(names.join('|'), ['杭州', '杭州东站', '西湖'].sort().join('|'));
});

test('member input splits on Chinese enumeration and commas and de-duplicates', async () => {
  const { parseMembers } = await views();
  assert.equal(parseMembers('林夏、阿哲').join('|'), '林夏|阿哲');
  assert.equal(parseMembers('林夏，阿哲, 小周、林夏').join('|'), '林夏|阿哲|小周');
  assert.equal(parseMembers('   ').length, 0);
});

test('trip form carries the optional members field for both create and edit', async () => {
  const sent = [];
  const reply = (method) => async (url, body) => { sent.push([method, url, JSON.parse(JSON.stringify(body))]); return { trip: tripFixture({ members: body.members }) }; };
  const open = async (props) => {
    const v = await views();
    v.S.catalog = [];
    v.S.trip = tripFixture();
    v.TW.post = reply('POST');
    v.TW.put = reply('PUT');
    v.mount(v.TripFormDialog, props);
    assert.match(v.document.querySelector('label[for="tf-members"]').textContent, /同行人/);
    return v;
  };
  const create = await open({ mode: 'new' });
  await create.type('#tf-title', '新行程');
  await create.type('#tf-dest', '杭州');
  await create.click('[data-act="tf-save"]');
  assert.equal('members' in sent.at(-1)[2], false, 'an empty list is not submitted');
  await create.type('#tf-members', '林夏、阿哲');
  await create.click('[data-act="tf-save"]');
  assert.deepEqual(sent.at(-1).slice(0, 2), ['POST', '/api/trips']);
  assert.deepEqual(sent.at(-1)[2].members, ['林夏', '阿哲']);

  const edit = await open({ mode: 'edit', trip: tripFixture() });
  assert.equal(edit.$('#tf-members').value, '林夏');
  await edit.type('#tf-members', '林夏，小周');
  await edit.click('[data-act="tf-save"]');
  assert.deepEqual(sent.at(-1), ['PUT', '/api/trips/trip-1/members', { members: ['林夏', '小周'] }]);
});

test('new planning styles define the location token in all three themes', () => {
  const css = fs.readFileSync(path.resolve(__dirname, '../web/assets/style.css'), 'utf8');
  assert.equal((css.match(/--t-location: #0D7A8A;/g) || []).length, 1, 'light token once');
  assert.equal((css.match(/--t-location: #4CC3D9;/g) || []).length, 2, 'dark token in media and attribute selectors');
  for (const cls of ['.node-types', '.tl-meta', '.tl-route', '.tl-sub-tags', '.tl-item.is-linked', '.conflict-banner', '.tl-card-actions', 'details.ticket-box', '.day-swap']) {
    assert.ok(css.includes(cls), 'missing styles for ' + cls);
  }
});
