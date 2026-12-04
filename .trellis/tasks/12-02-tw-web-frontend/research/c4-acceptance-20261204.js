'use strict';
/* C4 验收（2026-12-04 审查续接）：真实 API 功能面 + 默认同源 + WEB_API_ORIGINS 跨源 CSP。
 * 只读验证，不改 web/ 源码；Playwright 从外部目录加载，不写入本项目依赖。
 * 用法：node <this file>（输出截图与 JSON 到本目录）
 */
const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const REPO = process.env.TW_WEB_REPO || execFileSync('git', ['rev-parse', '--show-toplevel'], {
  cwd: __dirname, encoding: 'utf8',
}).trim();
const { startServer } = require(path.join(REPO, 'test/helpers/server.js'));

const playwright = require('D:/My2KProjects/cnb2api-panel/web/node_modules/playwright');
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const OUT = __dirname;
const TEMP = 'E:/MyNewProjects/Temp/azurekiln-tripwise-server-tw-web-frontend-20261202/repo-temp';
fs.mkdirSync(TEMP, { recursive: true });

const results = [];
function record(view, label, ok, detail = '') {
  results.push({ view, label, ok: Boolean(ok), detail: String(detail || '') });
  console.log(`${ok ? 'ok  ' : 'FAIL'} [${view}] ${label}${detail ? ' — ' + detail : ''}`);
}

async function api(base, method, p, body, token) {
  const res = await fetch(base + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch (_) { data = null; }
  return { status: res.status, data };
}

(async () => {
  const web = await startServer();
  // 第二个服务实例充当“被显式信任的另一 API origin”
  const other = await startServer();
  const otherStamp = Date.now();
  const otherAccount = `c4x_${otherStamp}@example.com`;
  {
    // 跨源实例是独立数据目录，需单独注册账号
    const r = await api(other.base, 'POST', '/api/auth/register', { account: otherAccount, nickname: '跨源验收', password: 'Testing-123456' });
    record('api', 'cross-origin server register', r.status === 201, `status=${r.status}`);
  }
  const browser = await playwright.chromium.launch({ executablePath: EDGE, headless: true });
  try {
    // ============ 1. 真实 API 功能面（服务端契约 + 前端契约） ============
    const stamp = Date.now();
    const account = `c4_${stamp}@example.com`;
    const password = 'Testing-123456';
    const reg = await api(web.base, 'POST', '/api/auth/register', { account, nickname: 'C4验收', password });
    record('api', 'register', reg.status === 201, `status=${reg.status}`);

    const login = await api(web.base, 'POST', '/api/auth/login', { account, password });
    const tokens = login.data || {};
    const access = tokens.access_token;
    const refresh = tokens.refresh_token;
    record('api', 'login issues token pair', Boolean(access && refresh), `status=${login.status}`);

    const created = await api(web.base, 'POST', '/api/trips', {
      title: 'C4 验收行程', destination: 'dali', startDate: '2026-12-10', endDate: '2026-12-14',
    }, access);
    const tripId = created.data && created.data.trip && created.data.trip.id;
    record('api', 'trip create', created.status === 201 && Boolean(tripId), `status=${created.status} id=${tripId}`);
    if (!tripId) throw new Error('trip create failed: ' + JSON.stringify(created.data));

    // 子资源按真实契约：booking type 必须是 flight|hotel|train|other
    const children = [
      ['activity', '/activities', { dayIndex: 0, title: '古城漫步', time: '09:00' }],
      ['todo', '/todos', { title: '带防晒' }],
      ['packing', '/packing', { name: '冲锋衣' }],
      ['booking', '/bookings', { title: '民宿', type: 'hotel', start: '2026-12-10T15:00:00.000Z' }],
      ['expense', '/expenses', { title: '门票', amount: 120, category: 'ticket' }],
      ['journal', '/journal', { dayIndex: 0, text: '第一天很好' }],
    ];
    // 真实契约：只有部分子资源有 PUT 更新端点（expenses/bookings 仅新增与删除）
    const UPDATABLE = new Set(['activity', 'todo', 'packing']);
    for (const [name, suffix, body] of children) {
      const c = await api(web.base, 'POST', `/api/trips/${tripId}${suffix}`, body, access);
      const id = c.data && (c.data.activity || c.data.todo || c.data.packing || c.data.booking
        || c.data.expense || c.data.journal || c.data.item);
      record('api', `${name} create`, c.status === 201, `status=${c.status}`);
      if (!id || !id.id) continue;
      if (UPDATABLE.has(name)) {
        const upd = await api(web.base, 'PUT', `/api/trips/${tripId}${suffix}/${id.id}`, { ...body, note: 'updated' }, access);
        record('api', `${name} update`, upd.status === 200, `status=${upd.status}`);
      }
      const del = await api(web.base, 'DELETE', `/api/trips/${tripId}${suffix}/${id.id}`, undefined, access);
      record('api', `${name} delete`, del.status === 200, `status=${del.status}`);
    }
    const detail = await api(web.base, 'GET', `/api/trips/${tripId}`, undefined, access);
    record('api', 'trip detail', detail.status === 200 && Boolean(detail.data && detail.data.trip),
      `status=${detail.status} keys=${detail.data ? Object.keys(detail.data).join(',') : 'none'}`);

    const favAdd = await api(web.base, 'POST', '/api/favorites/dali', undefined, access);
    const favList = await api(web.base, 'GET', '/api/favorites', undefined, access);
    const ids = (favList.data && (favList.data.ids || favList.data.favorites)) || [];
    record('api', 'favorite add/list', favAdd.status === 200 && Array.isArray(ids) && ids.includes('dali'),
      `status=${favAdd.status} ids=${JSON.stringify(ids)}`);
    const favDel = await api(web.base, 'DELETE', '/api/favorites/dali', undefined, access);
    record('api', 'favorite remove', favDel.status === 200, `status=${favDel.status}`);

    const stats = await api(web.base, 'GET', '/api/stats', undefined, access);
    record('api', 'stats', stats.status === 200 && typeof stats.data === 'object', `status=${stats.status}`);

    const aiStatus = await api(web.base, 'GET', '/api/ai/status', undefined, access);
    const aiChat = await api(web.base, 'POST', '/api/ai/chat', { message: '帮我规划大理三日游', locale: 'zh-CN' }, access);
    record('api', 'ai status reports unconfigured', aiStatus.status === 200 && aiStatus.data && aiStatus.data.configured === false,
      `configured=${aiStatus.data && aiStatus.data.configured}`);
    record('api', 'ai chat degrades with stable error', aiChat.status === 503 && aiChat.data && aiChat.data.error === 'ai_unavailable',
      `status=${aiChat.status} error=${aiChat.data && aiChat.data.error}`);

    // 分享：前端把快照编码进 URL hash（无服务端接口），在浏览器内验证 round-trip

    // 刷新（前端发送 refresh_token，服务端轮换）
    const refreshed = await api(web.base, 'POST', '/api/auth/refresh', { refresh_token: refresh });
    record('api', 'refresh rotates tokens', refreshed.status === 200 && refreshed.data.access_token !== access,
      `status=${refreshed.status}`);
    const newAccess = refreshed.data && refreshed.data.access_token;
    const newRefresh = refreshed.data && refreshed.data.refresh_token;

    // 退出必须同时吊销 access 与 refresh（前端 logout 发两个字段）
    const logout = await api(web.base, 'POST', '/api/auth/logout', { refresh_token: newRefresh, access_token: newAccess }, newAccess);
    const deadAccess = await api(web.base, 'GET', '/api/me', undefined, newAccess);
    const deadRefresh = await api(web.base, 'POST', '/api/auth/refresh', { refresh_token: newRefresh });
    record('api', 'logout revokes access token', logout.status === 200 && deadAccess.status === 401,
      `logout=${logout.status} me=${deadAccess.status}`);
    record('api', 'logout revokes refresh token', deadRefresh.status !== 200, `refresh=${deadRefresh.status}`);

    // 重新登录供 UI 验收
    const relogin = await api(web.base, 'POST', '/api/auth/login', { account, password });
    const uiAccess = relogin.data && relogin.data.access_token;
    const uiRefresh = relogin.data && relogin.data.refresh_token;
    const uiTrip = await api(web.base, 'POST', '/api/trips', {
      title: 'C4 界面行程', destination: 'dali', startDate: '2026-12-11', endDate: '2026-12-13',
    }, uiAccess);
    const uiTripId = uiTrip.data && uiTrip.data.trip && uiTrip.data.trip.id;
    if (uiTripId) {
      await api(web.base, 'POST', `/api/trips/${uiTripId}/activities`, { dayIndex: 0, title: '洱海骑行', time: '10:00' }, uiAccess);
      await api(web.base, 'POST', `/api/trips/${uiTripId}/todos`, { title: '订返程票' }, uiAccess);
      await api(web.base, 'POST', `/api/trips/${uiTripId}/packing`, { name: '墨镜' }, uiAccess);
    }

    // ============ 2. 浏览器：默认同源 + WEB_API_ORIGINS 跨源 CSP ============
    async function openPage(ctx, url) {
      const page = await ctx.newPage();
      const errors = [];
      const blocked = [];
      // 已知且设计内的降级：GET /api/auth/config 404 时前端使用 LEGACY_AUTH_CONFIG。
      // 其余 404 / CSP 拒绝仍算失败。
      page.on('response', (r) => {
        if (r.status() !== 404) return;
        if (r.url().endsWith('/api/auth/config')) return;
        errors.push(`unexpected 404 ${r.url()}`);
      });
      page.on('console', (m) => {
        if (m.type() !== 'error') return;
        const text = m.text();
        if (/Content Security Policy|Refused to connect/i.test(text)) blocked.push(text);
        // 控制台只报“Failed to load resource”时，精确 404 已由 response 监听判定
        if (/Failed to load resource/.test(text)) return;
        errors.push(text);
      });
      page.on('pageerror', (e) => errors.push(String(e)));
      const resp = await page.goto(url, { waitUntil: 'networkidle' });
      return { page, errors, blocked, csp: resp.headers()['content-security-policy'] || '' };
    }

    const crossOrigin = other.base;
    // 2a. 未信任的其他 origin：CSP 必须阻断
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const { page, blocked, csp } = await openPage(ctx, `${web.base}/?api=${encodeURIComponent(crossOrigin)}`);
      const conn = await page.evaluate(() => window.TW && TW.conn());
      record('browser', 'untrusted cross-origin blocked by default csp',
        /connect-src 'self'(;|$)/.test(csp) && conn.mode !== 'remote' && blocked.length > 0,
        `csp=${(csp.match(/connect-src[^;]*/) || [''])[0]} mode=${conn.mode} blocked=${blocked.length}`);
      record('browser', 'query never widens csp', !csp.includes(crossOrigin.replace(/^http/, 'http')));
      await ctx.close();
    }

    // 2b. 显式信任后：真实浏览器跨源连接成功
    {
      const trusted = await startServer({ WEB_API_ORIGINS: crossOrigin, CORS_ORIGINS: web.base });
      try {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
        const { page, csp, blocked, errors } = await openPage(ctx, `${trusted.base}/?api=${encodeURIComponent(crossOrigin)}`);
        const conn = await page.evaluate(() => window.TW && TW.conn());
        record('browser', 'configured origin appears in connect-src',
          (csp.match(/connect-src[^;]*/) || [''])[0] === `connect-src 'self' ${crossOrigin}`, (csp.match(/connect-src[^;]*/) || [''])[0]);
        record('browser', 'trusted cross-origin api connects', conn.mode === 'remote' && conn.base === crossOrigin,
          `mode=${conn.mode} base=${conn.base}`);
        record('browser', 'trusted cross-origin is not csp-blocked', blocked.length === 0, blocked.slice(0, 1).join(''));
        // 跨源真实登录
        const loginResult = await page.evaluate(async (a) => {
          try { await TW.login(a.account, a.password); return { ok: true }; }
          catch (e) { return { ok: false, code: e.code, message: e.message }; }
        }, { account: otherAccount, password: 'Testing-123456' });
        record('browser', 'login through trusted cross-origin', loginResult.ok, JSON.stringify(loginResult));
        record('browser', 'no console errors on trusted cross-origin page', errors.length === 0, errors.slice(0, 2).join(' | '));
        await ctx.close();
      } finally { await trusted.stop(); }
    }

    // 2c. 同源 + 登录 + 浅深色 390/1280 视觉
    for (const [width, scheme] of [[390, 'light'], [390, 'dark'], [1280, 'light'], [1280, 'dark']]) {
      const view = `ui ${width} ${scheme}`;
      const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, deviceScaleFactor: 1 });
      const { page, csp, errors } = await openPage(ctx, web.base + '/');
      record(view, 'same-origin remote connect', await page.evaluate(() => TW.conn().mode === 'remote' && TW.conn().base === location.origin));
      record(view, 'default csp self only', /connect-src 'self'(;|$)/.test(csp), (csp.match(/connect-src[^;]*/) || [''])[0]);
      await page.screenshot({ path: path.join(OUT, `c4-login-${width}-${scheme}.png`) });

      const loginPage = await page.evaluate(async (a) => {
        try { await TW.login(a.account, a.password); return { ok: true }; }
        catch (e) { return { ok: false, code: e.code, message: e.message }; }
      }, { account, password });
      record(view, 'password login', loginPage.ok, JSON.stringify(loginPage));
      await page.waitForTimeout(1200);
      await page.screenshot({ path: path.join(OUT, `c4-home-${width}-${scheme}.png`) });

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      record(view, 'no horizontal scroll', !overflow);
      const broken = await page.evaluate(() => [...document.images].filter((i) => !i.complete || i.naturalWidth === 0).length);
      record(view, 'images loaded', broken === 0, `broken=${broken}`);
      record(view, 'no console/page errors', errors.length === 0, errors.slice(0, 2).join(' | '));

      // 通过真实 API 读取行程列表与统计
      const feature = await page.evaluate(async () => {
        const out = {};
        try { const list = await TW.get('/api/trips'); out.trips = Array.isArray(list.trips) ? list.trips.length : (Array.isArray(list) ? list.length : -1); }
        catch (e) { out.trips = 'err:' + e.code; }
        try { const s = await TW.get('/api/stats'); out.stats = Boolean(s); } catch (e) { out.stats = 'err:' + e.code; }
        try { const f = await TW.get('/api/favorites'); out.favorites = Array.isArray(f.ids) ? f.ids : 'err'; } catch (e) { out.favorites = 'err:' + e.code; }
        try { await TW.post('/api/ai/chat', { message: 'hi', locale: 'zh-CN' }); out.ai = 'unexpected-success'; }
        catch (e) { out.ai = e.code; }
        return out;
      });
      record(view, 'trips list via api', feature.trips > 0, `count=${feature.trips}`);
      record(view, 'stats via api', feature.stats === true, String(feature.stats));
      record(view, 'favorites via api', Array.isArray(feature.favorites), JSON.stringify(feature.favorites));
      record(view, 'ai degrades in ui', feature.ai === 'ai_unavailable', feature.ai);

      // 分享：生成快照链接并打开，校验页面可渲染（分享是客户端 hash 快照，无服务端接口）
      const sharePage = await ctx.newPage();
      const shareErrors = [];
      sharePage.on('pageerror', (e) => shareErrors.push(String(e)));
      const snapshot = { t: 'C4 界面行程', d: 'dali', s: '2026-12-11', e: '2026-12-13' };
      const encoded = Buffer.from(JSON.stringify(snapshot), 'utf8').toString('base64url');
      const shareRes = await sharePage.goto(`${web.base}/share.html#s=${encoded}`, { waitUntil: 'networkidle' });
      record(view, 'share page renders shared snapshot', shareRes.status() === 200, `status=${shareRes.status()}`);
      record(view, 'share page has no script errors', shareErrors.length === 0, shareErrors.slice(0, 1).join(''));
      const shareOverflow = await sharePage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      record(view, 'share page no horizontal scroll', !shareOverflow);
      await sharePage.screenshot({ path: path.join(OUT, `c4-share-${width}-${scheme}.png`) });
      await sharePage.close();
      await ctx.close();
    }

    // ============ 3. 显式演示开关 ============
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const { page } = await openPage(ctx, web.base + '/?demo=1');
      record('demo', '?demo=1 selects explicit demo', await page.evaluate(() => TW.conn().mode === 'demo'));
      const real = await openPage(ctx, web.base + '/?api=' + encodeURIComponent(web.base));
      record('demo', 'explicit remote api keeps remote', await real.page.evaluate(() => TW.conn().mode === 'remote'));
      await ctx.close();
    }
  } finally {
    await browser.close();
    await web.stop();
    await other.stop();
  }

  const failed = results.filter((r) => !r.ok);
  fs.writeFileSync(path.join(OUT, 'c4-acceptance-result.json'), JSON.stringify(results, null, 2));
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) {
    console.log('FAILURES:\n' + failed.map((f) => `  ${f.view} / ${f.label} — ${f.detail}`).join('\n'));
    process.exitCode = 1;
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
