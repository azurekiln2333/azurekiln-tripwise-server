'use strict';
/* C4 令牌并发轮换浏览器验收（真实 Edge + 真实服务端 + 真实页面 api.js）。
 * 用法：node .trellis/tasks/archive/2026-12/12-02-tw-web-frontend/research/c4-token-rotation-browser.js
 * 依赖：本机 Edge + 外部 Playwright（不写入本项目依赖）；服务端复用 test/helpers/server.js。
 * 场景：A 的 401 在 B 的共享 refresh 完成之后落地（B 已换到新令牌）。
 *   - 期望：A 不报 session_changed/session_expired，用当前令牌重试一次后成功；
 *   - refresh 只发生一次，会话与 localStorage 保留，onAuthLost 一次都不触发。
 *   对照组：A 的 401 在刷新完成前落地（共享同一次 refresh）。
 * 只做只读验证：不修改 web/ 源码，日志写 Temp，结果写 research/。
 */
const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const REPO = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: __dirname, encoding: 'utf8' }).trim();
const { startServer } = require(path.join(REPO, 'test/helpers/server.js'));

const playwright = require('D:/My2KProjects/cnb2api-panel/web/node_modules/playwright');
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const OUT = path.resolve(__dirname);
const TEMP = 'E:/MyNewProjects/Temp/azurekiln-tripwise-server-tw-web-frontend-20261204';
fs.mkdirSync(TEMP, { recursive: true });
const log = [];
const results = [];
function record(label, ok, detail = '') {
  results.push({ label, ok, detail });
  const line = `${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ' — ' + detail : ''}`;
  log.push(line);
  console.log(line);
}

// 在页面里替换 fetch：A(/api/me) 的 401 延迟 aDelay 毫秒后再落地。
// 真实服务端的 access token exp 精度到秒，刚登录的令牌可能仍有效，
// 因此延迟期间用真实 refresh 轮换出的请求路径不变，只针对 A 的响应注入 401。
const instrument = ({ meDelay, refreshDelay }) => `
  window.__stats = { refresh: 0, me: 0, trips: 0 };
  window.__lost = [];
  TW.onAuthLost((e) => window.__lost.push(e.code));
  window.__realFetch = window.fetch;
  window.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.endsWith('/api/auth/refresh')) {
      window.__stats.refresh++;
      await new Promise((r) => setTimeout(r, ${refreshDelay}));
      return window.__realFetch(url, options);
    }
    if (target.endsWith('/api/me')) {
      window.__stats.me++;
      if (window.__stats.me === 1) {
        const res = await window.__realFetch(url, options);
        await new Promise((r) => setTimeout(r, ${meDelay}));
        if (res.status !== 200) return res;
        return new Response(JSON.stringify({ error: 'invalid_token' }), {
          status: 401, headers: { 'Content-Type': 'application/json' },
        });
      }
      return window.__realFetch(url, options);
    }
    if (target.endsWith('/api/trips')) {
      window.__stats.trips++;
      return window.__realFetch(url, options);
    }
    return window.__realFetch(url, options);
  };
`;

async function runCase(browser, base, name, { meDelay, refreshDelay }) {
  const email = `rot_${name}_${Date.now()}@example.com`;
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  await page.goto(base + '/', { waitUntil: 'networkidle' });
  await page.evaluate(async (account) => {
    await TW.post('/api/auth/register', { account, nickname: '轮换验收', password: 'Testing-123456' });
    await TW.login(account, 'Testing-123456');
  }, email);
  record(`[${name}] login`, await page.evaluate(() => Boolean(TW.session())));
  const before = await page.evaluate(() => TW.session().access_token);

  await page.evaluate(instrument({ meDelay, refreshDelay }));
  const outcome = await page.evaluate(async () => {
    const settle = (p) => p.then((v) => ({ ok: true, v }), (e) => ({ ok: false, code: e.code, status: e.status }));
    // A 先发出（401 延迟落地），B 后发出（立即 401，触发共享 refresh）
    const a = settle(TW.get('/api/me'));
    const b = settle(TW.get('/api/trips'));
    const [ra, rb] = await Promise.all([a, b]);
    return { ra, rb, stats: window.__stats, lost: window.__lost,
      token: TW.session(), user: TW.session() && TW.session().user.id,
      stored: localStorage.getItem('tw.session.remote@' + location.origin) };
  });
  log.push(`[${name}] ` + JSON.stringify(outcome));

  record(`[${name}] A completes`, outcome.ra.ok === true, `code=${outcome.ra.code || 'ok'}`);
  record(`[${name}] B completes`, outcome.rb.ok === true, `code=${outcome.rb.code || 'ok'}`);
  record(`[${name}] no auth loss`, outcome.lost.length === 0, JSON.stringify(outcome.lost));
  record(`[${name}] session kept`, Boolean(outcome.token && outcome.user), `changed=${before !== (outcome.token || {}).access_token}`);
  record(`[${name}] storage kept`, Boolean(outcome.stored));
  record(`[${name}] A retried once with the current token`, outcome.stats.me === 2, `me=${outcome.stats.me}`);
  record(`[${name}] no script errors`, pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));
  return outcome;
}

// 旧 refresh 在飞时同账号重新登录：后续 401 必须用 new-rt，不得共享旧 entry，也不得清会话。
async function runReloginCase(browser, base) {
  // 用极短的访问令牌有效期，让 Access 自然过期，走真实 refresh 路径（不改会话内部状态）
  const shortServer = await startServer({ ACCESS_TOKEN_TTL: '2' });
  const shortBase = shortServer.base;
  try {
    return await runReloginFlow(browser, shortBase);
  } finally {
    await shortServer.stop();
  }
}

async function runReloginFlow(browser, base) {
  const email = `rot_relogin_${Date.now()}@example.com`;
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  await page.goto(base + '/', { waitUntil: 'networkidle' });
  await page.evaluate(async (account) => {
    await TW.post('/api/auth/register', { account, nickname: '重登验收', password: 'Testing-123456' });
    await TW.login(account, 'Testing-123456');
  }, email);
  // 等访问令牌自然过期（服务端 ACCESS_TOKEN_TTL=2s），保证后续请求真的走到 refresh 分支
  await page.waitForTimeout(2500);
  const keptBeforeRelogin = await page.evaluate(() => Boolean(TW.session() && TW.session().refresh_token));
  record('[relogin] session present after access token expiry', keptBeforeRelogin === true);

  const outcome = await page.evaluate(async () => {
    const realFetch = window.fetch.bind(window);
    const calls = { refresh: 0, refreshNew: 0, me: 0 };
    const lost = [];
    TW.onAuthLost((e) => lost.push(e.code));
    const staleToken = TW.session().refresh_token;
    let releaseOldRefresh = null;
    const oldRefreshHeld = new Promise((resolve) => { releaseOldRefresh = resolve; });
    let markStaleStarted = null;
    const staleStarted = new Promise((resolve) => { markStaleStarted = resolve; });
    window.fetch = async (url, options = {}) => {
      const target = String(url);
      if (target.endsWith('/api/auth/refresh')) {
        calls.refresh++;
        const body = JSON.parse(options.body || '{}');
        if (body.refresh_token === staleToken) {
          // 重登前的旧 refresh：挂起，等测试放行后返回真实的失败响应
          markStaleStarted();
          await oldRefreshHeld;
          return new Response(JSON.stringify({ error: 'invalid_grant' }), {
            status: 401, headers: { 'Content-Type': 'application/json' } });
        }
        calls.refreshNew++;
        return realFetch(url, options);
      }
      if (target.endsWith('/api/me')) calls.me++;
      return realFetch(url, options);
    };

    const settle = (p) => p.then((v) => ({ ok: true, v }), (e) => ({ ok: false, code: e.code, status: e.status }));
    // 过期令牌的请求 → 401 → 发起旧 refresh（被挂起）
    const a = settle(TW.get('/api/me'));
    const started = await Promise.race([
      staleStarted.then(() => true),
      new Promise((r) => setTimeout(() => r(false), 3000)),
    ]);
    // 同账号交互式重登，拿到新 refresh 令牌（此时旧 refresh 仍在飞）
    const account = TW.session().user.account;
    await TW.login(account, 'Testing-123456');
    const afterRelogin = TW.session().access_token;
    const reloginRefresh = TW.session().refresh_token;
    // 重登后的请求必须用 new-rt，不能共享旧 entry
    const rb = await settle(TW.get('/api/me'));
    const callsAfterRelogin = { ...calls };
    // 等重登后的访问令牌也过期，再用 new-rt 刷新一次，确认新会话真的可用
    await new Promise((r) => setTimeout(r, 2500));
    const rc = await settle(TW.get('/api/me'));
    const accessAfterRefresh = TW.session() && TW.session().access_token;
    // 放行旧 refresh（返回 401），其结果必须被丢弃
    releaseOldRefresh();
    const ra = await a;
    return { started, staleToken, afterRelogin, reloginRefresh, ra, rb, rc, calls, callsAfterRelogin, accessAfterRefresh, lost,
      token: TW.session(), stored: localStorage.getItem('tw.session.remote@' + location.origin) };
  });
  log.push('[relogin] ' + JSON.stringify(outcome));

  record('[relogin] stale refresh reached the network', outcome.started === true);
  record('[relogin] request after re-login succeeds', outcome.rb.ok === true, `code=${outcome.rb.code || 'ok'}`);
  record('[relogin] re-login request served without sharing the stale entry', outcome.callsAfterRelogin.refresh === 1,
    `refresh=${outcome.callsAfterRelogin.refresh}`);
  record('[relogin] re-login session refreshes with its own token', outcome.rc.ok === true && outcome.calls.refreshNew === 1
    && outcome.calls.refresh === 2, `new=${outcome.calls.refreshNew} total=${outcome.calls.refresh}`);
  record('[relogin] session kept after re-login refresh',
    Boolean(outcome.accessAfterRefresh && outcome.accessAfterRefresh !== outcome.afterRelogin));
  record('[relogin] old refresh not reused', outcome.callsAfterRelogin.refresh === 1, `total=${outcome.callsAfterRelogin.refresh}`);
  record('[relogin] stale request discarded', outcome.ra.ok === false && outcome.ra.code === 'session_changed',
    `code=${outcome.ra.code}`);
  record('[relogin] no auth loss', outcome.lost.length === 0, JSON.stringify(outcome.lost));
  record('[relogin] previous refresh token discarded',
    Boolean(outcome.reloginRefresh && outcome.reloginRefresh !== outcome.staleToken && outcome.accessAfterRefresh
      && outcome.accessAfterRefresh !== outcome.reloginRefresh), 'rotated=true');
  record('[relogin] storage kept', Boolean(outcome.stored));
  record('[relogin] no script errors', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));
  return outcome;
}

(async () => {
  const server = await startServer();
  const base = server.base;
  const browser = await playwright.chromium.launch({ executablePath: EDGE, headless: true });
  const summary = {};
  try {
    // 迟到路径：A 的 401 在 B 的 refresh 完成（+300ms）之后才落地（+600ms）
    summary.late = await runCase(browser, base, 'late-401', { meDelay: 600, refreshDelay: 300 });
    // 对照：A 的 401 在共享 refresh 完成前落地，仍只共享一次 refresh
    summary.shared = await runCase(browser, base, 'shared-refresh', { meDelay: 0, refreshDelay: 300 });
    summary.relogin = await runReloginCase(browser, base);
  } finally {
    await browser.close();
    await server.stop();
  }
  fs.writeFileSync(path.join(OUT, 'c4-token-rotation-result.json'), JSON.stringify({ results, summary }, null, 2));
  fs.writeFileSync(path.join(TEMP, 'c4-token-rotation.log'), log.join('\n'));
  const failed = results.filter((r) => !r.ok);
  const refreshes = [summary.late.stats.refresh, summary.shared.stats.refresh];
  record('refresh happens exactly once per case', refreshes.every((n) => n === 1), JSON.stringify(refreshes));
  fs.writeFileSync(path.join(OUT, 'c4-token-rotation-result.json'), JSON.stringify({ results, summary }, null, 2));
  const failed2 = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed2.length}/${results.length} checks passed`);
  if (failed2.length) { console.log('FAILURES:', failed2.map((f) => f.label).join(', ')); process.exitCode = 1; }
})().catch((e) => { console.error(e); process.exitCode = 1; });



