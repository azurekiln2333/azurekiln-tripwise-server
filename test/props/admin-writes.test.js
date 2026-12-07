'use strict';

/**
 * 厉史修复的属性测试 · 管理端（真实服务端与浏览器演示端）
 *
 * 映射的 fix 提交（见 bug-map.md）：
 *   945342e demo 管理写入必须与真实服务端一致（默认角色、会话失效、默认未发布/已发布）
 *   5ff923f demo 目的地筛选与局部更新（published 的真假两种写法、未传字段保持）
 *   60dfb85 目的地 id 必须先校验类型再跑正则（否则数字 id 会 201 建出来却永远路由不到）
 *
 * 两套断言：真实服务端走 test/helpers/server.js，demo 走 test/helpers/web-sandbox.js 的 vm 上下文。
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { check, gen } = require('../helpers/prop');
const { bailWithoutDatabase } = require('../helpers/db');
const { startServer } = require('../helpers/server');
const { response } = require('../helpers/web-sandbox');
const { browser, mutate } = require('./browser');
const { replay, routes, call } = require('./helpers');
const { rejectMutant } = require('./mutants');

const admin = { id: 'u-admin', account: 'admin@example.com', nickname: '管理员', source: 'local', role: 'admin' };
const tokens = { access_token: 'admin-access', refresh_token: 'admin-refresh', expires_in: 120, user: admin };
const adminSource = fs.readFileSync(path.resolve(__dirname, '../../web/assets/admin-api.js'), 'utf8');

async function demoAdmin(href = 'https://trip.example.com/admin?demo=1', changes = {}) {
  const api = browser({ href, fetchImpl: (url) => (String(url).endsWith('/api/health')
    ? response(200, { status: 'ok', service: 'tripwise', authMode: 'local' })
    : response(200, {})) }, changes.api);
  vm.runInContext(mutate(adminSource, changes.admin), api.context, { filename: 'admin-api.js' });
  await api.TW.connect();
  await api.TW.login('13800138000', 'tripwise');
  return api;
}

test('property: a destination id is accepted only when it is a short lowercase slug', async (t) => {
  if (bailWithoutDatabase()) return;
  const server = await startServer({ seed: { admins: [{ account: 'root@prop.test', password: 'root-pass-1' }] } });
  t.after(() => server.stop());
  const login = await (await fetch(server.base + '/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ account: 'root@prop.test', password: 'root-pass-1' }),
  })).json();
  const ids = gen.frequency(
    [3, gen.string('abcdefghijklmnopqrstuvwxyz0123456789-', 12, 2)], // 绝大多数是合法 slug
    [1, gen.int(-5, 1e6)], // 数字与负数曾经被 /^[a-z0-9-]{2,40}$/.test 隐式转成字符串放过
    [1, gen.string('ABCDEFGHIJ _/!', 8, 1)],
    [1, gen.json(1)],
  );
  await check('destination id validation', ids, async (id) => {
    const body = { id, name: '属性目的地 ' + JSON.stringify(id).slice(0, 12), region: '中国 · 测试', summary: '简介', suggestedDays: 2 };
    const created = await fetch(server.base + '/api/admin/destinations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + login.access_token },
      body: JSON.stringify(body),
    });
    const payload = await created.json();
    const valid = typeof id === 'string' && /^[a-z0-9-]{2,40}$/.test(id);
    if (!valid) {
      assert.equal(created.status, 400, `invalid id ${JSON.stringify(id)} was accepted (${created.status})`);
      assert.match(payload.error_description, /目的地 id/);
      return;
    }
    assert.ok([201, 409].includes(created.status), `valid id ${id} must be created or refused as duplicate`);
    if (created.status !== 201) return;
    // 201 之后必须能在列表里按同一 id 找回：这正是数字 id 曾破坏的性质（建得出来却永远路由不到）。
    const listed = await (await fetch(`${server.base}/api/admin/destinations?pageSize=100`, {
      headers: { Authorization: 'Bearer ' + login.access_token },
    })).json();
    assert.ok(listed.items.some((item) => item.id === id), `created destination ${JSON.stringify(id)} must be listed`);
  }, { runs: 40 });
});

test('property: demo user writes match the server contract for roles and sessions', async () => {
  async function rule(changes) {
    const api = await demoAdmin(undefined, changes);
    for (const role of [undefined, 'user', 'admin']) {
      const body = { account: `prop-${String(role)}@example.com`, nickname: '属性用户', password: 'secret1' };
      if (role !== undefined) body.role = role;
      const created = await api.TW.admin.users.create(body);
      assert.equal(created.user.role, role === undefined ? 'user' : role);
      const list = await api.TW.admin.users.list({ pageSize: 100 });
      assert.equal(list.items.find((item) => item.id === created.user.id).role, created.user.role);
    }
  }
  await rule();
  await rejectMutant('945342e-role', () => rule({ admin: {
    id: '945342e-role', before: "role: body.role === undefined ? 'user' : body.role", after: "role: body.role === undefined ? 'admin' : body.role",
  } }));
});

test('property: demo user changes invalidate sessions exactly like the server does', async () => {
  const changes = gen.frequency([2, 'disable'], [2, 'password'], [1, 'nickname']);
  await check('demo session invalidation', changes, async (change) => {
    const api = await demoAdmin();
    const created = await api.TW.admin.users.create({ account: 'session@example.com', nickname: '会话', password: 'secret1' });
    await api.TW.login('session@example.com', 'secret1');
    assert.ok(api.TW.session(), 'the demo login must establish a session');
    const count = () => Object.values(JSON.parse(api.localStorage.getItem('tw.demo.db.v1')).tokens || {})
      .filter((value) => value.sub === created.user.id).length;
    const before = count();
    assert.ok(before > 0, 'the subject has a live session before the admin change');
    await api.TW.login('13800138000', 'tripwise');
    const body = change === 'disable' ? { disabled: true }
      : change === 'password' ? { password: 'secret2' } : { nickname: '改名' };
    await api.TW.admin.users.update(created.user.id, body);
    if (change === 'nickname') assert.equal(count(), before, 'nickname changes keep every session');
    else assert.equal(count(), 0, `${change} must drop the user's demo sessions`);
  }, { runs: 6 });
});

test('property: demo destination filters honour published as boolean or string, like the server', async () => {
  async function rule(changes) {
    const api = await demoAdmin(undefined, changes);
    const first = (await api.TW.admin.destinations.list({ pageSize: 100 })).items[0];
    await api.TW.admin.destinations.update(first.id, { published: false });
    for (const published of [false, true, 'false', 'true']) {
      const items = (await api.TW.admin.destinations.list({ published, pageSize: 100 })).items;
      const want = published === true || published === 'true';
      assert.equal(items.some((item) => item.id === first.id), !want, `published=${JSON.stringify(published)}`);
      for (const item of items) assert.equal(item.published !== false, want);
    }
  }
  await rule();
  await rejectMutant('5ff923f-filter', () => rule({ admin: {
    id: '5ff923f-filter', before: "q.published === false || q.published === 'false' ? false : null", after: "q.published === 'false' ? false : null",
  } }));
});

test('property: a partial demo destination update never drops untouched fields', async () => {
  const patch = gen.oneOf({ published: true }, { published: false }, { name: '改名目的地' }, { suggestedDays: 3 });
  await check('demo partial destination update', patch, async (changes) => {
    const api = await demoAdmin();
    const created = await api.TW.admin.destinations.create({
      id: 'prop-place', name: '属性目的地', region: '中国 · 测试', summary: '简介', suggestedDays: 2,
      tags: ['标签'], highlights: ['亮点'], dailyPlan: [['上午', '下午']],
    });
    assert.equal(created.destination.published, false, 'implicit create is a draft');
    const before = created.destination;
    const after = (await api.TW.admin.destinations.update('prop-place', changes)).destination;
    for (const key of ['id', 'region', 'summary', 'highlights', 'dailyPlan']) {
      assert.deepEqual(JSON.parse(JSON.stringify(after[key])), JSON.parse(JSON.stringify(before[key])), `${key} must survive ${JSON.stringify(changes)}`);
    }
    for (const [key, value] of Object.entries(changes)) assert.deepEqual(JSON.parse(JSON.stringify(after[key])), value);
  }, { runs: 8 });
});

test('property: numeric destination ids never enter the routable catalog', async () => {
  if (bailWithoutDatabase()) return;
  const owner = { id: 'prop-admin', account: 'root@prop.test', role: 'admin' };
  async function rule(w) {
    for (const id of [12, 123, 123456]) {
      const result = await call(w, routes(w, 'admin'), 'POST /api/admin/destinations', {
        actor: w.db.findUserById(owner.id), body: { id, name: `城市-${id}`, region: '测试', summary: '测试', suggestedDays: 1 },
      });
      assert.equal(result.status, 400);
    }
  }
  await replay({ users: [owner] }, rule);
  await rejectMutant('60dfb85-slug', () => replay({ users: [owner] }, rule, { mutant: {
    id: '60dfb85-slug', file: 'src/routes/admin.js', before: "typeof out.id !== 'string' || !/^[a-z0-9-]{2,40}$/.test(out.id)",
    after: '!/^[a-z0-9-]{2,40}$/.test(out.id)',
  } }));
});
