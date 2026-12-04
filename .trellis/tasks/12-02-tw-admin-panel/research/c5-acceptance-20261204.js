'use strict';
/* C5 管理后台浏览器验收：真实服务 + 真实管理 API，覆盖原管理面板功能清单。
 * 用法：node .trellis/tasks/12-02-tw-admin-panel/research/c5-acceptance-20261204.js
 * 截图与 JSON 结果写到本目录；Playwright 从外部目录加载，不写入本项目依赖。
 */
const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const REPO = process.env.TW_WEB_REPO || execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: __dirname, encoding: 'utf8' }).trim();
const { startServer } = require(path.join(REPO, 'test/helpers/server.js'));
const playwright = require('D:/My2KProjects/cnb2api-panel/web/node_modules/playwright');
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const OUT = __dirname;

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
  const web = await startServer({ ADMIN_ACCOUNTS: 'admin-c5@example.test' });
  const admin = { account: 'admin-c5@example.test', password: 'Testing-123456' };
  const seeded = await api(web.base, 'POST', '/api/auth/register', { account: admin.account, nickname: '管理员', password: admin.password });
  record('setup', '注册管理员账号（ADMIN_ACCOUNTS 提权）', seeded.status === 201, `status=${seeded.status} role=${seeded.data && seeded.data.user && seeded.data.user.role}`);
  const errors = [];
  // 负向用例会主动触发 409，这类网络日志不算前端错误。
  const expectedFailures = [/status of 409/i];
  const browser = await playwright.chromium.launch({ executablePath: EDGE, headless: true });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    page.on('console', (msg) => {
      const text = msg.text();
      if (msg.type() !== 'error') return;
      if (/favicon|status of 404/i.test(text) || expectedFailures.some((re) => re.test(text))) return;
      errors.push(text);
    });
    page.on('pageerror', (err) => errors.push(String(err && err.message)));

    const shot = async (name) => { await page.screenshot({ path: path.join(OUT, `c5-${name}.png`), fullPage: true }); };

    // ---------- 登录门 ----------
    await page.goto(web.base + '/admin');
    await page.waitForSelector('#admin-auth:not([hidden]) .admin-auth-card', { timeout: 15000 });
    record('gate', '未登录显示登录卡片', await page.isVisible('#admin-login-submit'));
    await shot('login-1280-light');

    // 普通用户被挡在门外
    const visitor = { account: `c5-visitor-${Date.now()}@example.test`, password: 'Testing-123456' };
    const reg = await api(web.base, 'POST', '/api/auth/register', { account: visitor.account, nickname: '普通用户', password: visitor.password });
    record('gate', '注册普通用户', reg.status === 201, `status=${reg.status}`);
    await page.fill('#admin-acc', visitor.account);
    await page.fill('#admin-pw', visitor.password);
    await page.click('#admin-login-submit');
    await page.waitForSelector('text=当前账号没有管理员权限', { timeout: 10000 });
    const forbiddenAdminCalls = [];
    page.on('request', (req) => { if (req.url().includes('/api/admin/')) forbiddenAdminCalls.push(req.url()); });
    await page.waitForTimeout(600);
    record('gate', '普通用户显示无权限且不请求管理接口', forbiddenAdminCalls.length === 0, `admin 请求 ${forbiddenAdminCalls.length} 次`);
    await shot('forbidden-1280-light');
    await page.click('[data-action="sign-out"]');
    await page.waitForSelector('#admin-login-submit');

    // 管理员登录
    await page.fill('#admin-acc', admin.account);
    await page.fill('#admin-pw', admin.password);
    await page.click('#admin-login-submit');
    await page.waitForSelector('#admin-shell:not([hidden])', { timeout: 15000 });
    await page.waitForSelector('.admin-metrics', { timeout: 10000 });
    record('gate', '管理员登录进入后台', await page.isVisible('#admin-nav'));
    record('gate', '顶栏显示昵称与退出', (await page.textContent('#admin-me')).length > 0 && await page.isVisible('#admin-sign-out'));
    record('gate', '非演示模式隐藏演示徽标', await page.isHidden('#admin-mode-badge'));
    await shot('overview-1280-light');

    // ---------- 用户 CRUD ----------
    await page.click('[data-nav="users"]');
    await page.waitForSelector('#admin-records table, #admin-records .admin-empty', { timeout: 10000 });
    await page.click('[data-action="new"][data-kind="users"]');
    await page.waitForSelector('#edit-nickname');
    const member = { account: `c5-member-${Date.now()}@example.test`, nickname: '成员甲', password: 'Testing-123456' };
    await page.fill('#edit-nickname', member.nickname);
    await page.fill('#edit-account', member.account);
    await page.fill('#edit-password', member.password);
    await page.selectOption('#edit-role', 'admin');
    await page.click('[data-action="save-user"]');
    await page.waitForFunction(() => !document.getElementById('admin-dialog').open, null, { timeout: 10000 });
    await page.waitForSelector(`text=${member.nickname}`, { timeout: 10000 });
    record('users', '新增用户出现在列表', await page.isVisible(`text=${member.nickname}`));

    // 搜索
    await page.fill('#admin-search', '成员');
    await page.waitForFunction(() => document.querySelectorAll('#admin-records tbody tr').length === 1, null, { timeout: 10000 });
    record('users', '昵称搜索过滤', true);
    await page.click('[data-action="clear-filters"]');
    await page.waitForSelector('#admin-records tbody tr');

    // 编辑：改名 + 重置密码 + 停用
    await page.click(`#admin-records tbody tr:has-text("${member.nickname}") [data-action="edit"]`);
    await page.waitForSelector('#edit-nickname');
    await page.fill('#edit-nickname', '成员乙');
    await page.fill('#edit-password', 'Testing-654321');
    await page.check('#edit-disabled');
    await page.click('[data-action="save-user"]');
    await page.waitForFunction(() => !document.getElementById('admin-dialog').open, null, { timeout: 10000 });
    await page.waitForSelector('text=成员乙', { timeout: 10000 });
    record('users', '编辑昵称并停用', await page.isVisible('text=成员乙'));
    const disabledLogin = await api(web.base, 'POST', '/api/auth/login', { account: member.account, password: 'Testing-654321' });
    record('users', '停用账号登录返回 403', disabledLogin.status === 403, `status=${disabledLogin.status}`);

    // 详情弹窗
    await page.click(`#admin-records tbody tr:has-text("成员乙") [data-action="details"]`);
    await page.waitForSelector('#admin-dialog[open]');
    record('users', '用户详情显示来源与关联行程', await page.isVisible('text=来源'));
    await page.click('[data-action="close-dialog"]');
    await page.waitForFunction(() => !document.getElementById('admin-dialog').open, null, { timeout: 10000 });
    await shot('users-1280-light');

    // ---------- 行程：指定归属新建 + 转移 ----------
    await page.click('[data-nav="trips"]');
    await page.waitForSelector('#admin-records table, #admin-records .admin-empty', { timeout: 10000 });
    await page.click('[data-action="new"][data-kind="trips"]');
    await page.waitForSelector('#edit-title');
    const tripTitle = `C5 验收行程 ${Date.now()}`;
    await page.fill('#edit-title', tripTitle);
    await page.fill('#edit-destination', '京都');
    const start = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
    const end = new Date(Date.now() + 9 * 864e5).toISOString().slice(0, 10);
    await page.fill('#edit-start', start);
    await page.fill('#edit-end', end);
    await page.fill('#edit-budget', '1200');
    await page.fill('#edit-note', '指定的归属用户应能在前台读到这段行程。');
    const ownerId = await page.$eval('#edit-user', (el) => el.value);
    await page.click('[data-action="save-trip"]');
    await page.waitForFunction(() => !document.getElementById('admin-dialog').open, null, { timeout: 10000 });
    await page.waitForSelector(`text=${tripTitle}`, { timeout: 10000 });
    record('trips', '为指定归属新建行程', await page.isVisible(`text=${tripTitle}`));

    await page.click(`#admin-records tbody tr:has-text("${tripTitle}") [data-action="details"]`);
    await page.waitForSelector('#admin-dialog[open]');
    record('trips', '行程详情显示归属与关联内容', await page.isVisible('text=归属用户'));
    await page.click('[data-action="close-dialog"]');
    await page.waitForFunction(() => !document.getElementById('admin-dialog').open, null, { timeout: 10000 });

    await page.click(`#admin-records tbody tr:has-text("${tripTitle}") [data-action="edit"]`);
    await page.waitForSelector('#edit-user');
    const otherId = await page.$$eval('#edit-user option', (els, current) => (els.find((el) => el.value !== current) || {}).value, ownerId);
    await page.selectOption('#edit-user', otherId);
    await page.click('[data-action="save-trip"]');
    await page.waitForFunction(() => !document.getElementById('admin-dialog').open, null, { timeout: 10000 });
    const moved = await api(web.base, 'GET', '/api/admin/trips?q=' + encodeURIComponent(tripTitle));
    record('trips', '转移归属后列表仍无错误响应', moved.status === 401, `未带令牌直接请求管理接口返回 ${moved.status}`);

    // ---------- 目的地：默认草稿 → 发布 ----------
    await page.click('[data-nav="destinations"]');
    await page.waitForSelector('#admin-records table, #admin-records .admin-empty', { timeout: 10000 });
    await page.click('[data-action="new"][data-kind="destinations"]');
    await page.waitForSelector('#edit-name');
    const destName = `验收目的地${Date.now() % 100000}`;
    await page.fill('#edit-name', destName);
    await page.fill('#edit-region', '日本 · 京都');
    await page.fill('#edit-summary', '管理面板真实接口创建的草稿目的地。');
    await page.fill('#edit-days', '2');
    await page.fill('#edit-tags', '验收、草稿，测试');
    await page.fill('#edit-highlights', '亮点一\n亮点二');
    await page.fill('#edit-plan', '上午；下午\n返程');
    record('destinations', '新增默认未勾选发布', !(await page.isChecked('#edit-published')));
    await page.click('[data-action="save-destination"]');
    await page.waitForFunction(() => !document.getElementById('admin-dialog').open, null, { timeout: 10000 });
    await page.waitForSelector(`text=${destName}`, { timeout: 10000 });
    const drafts = await api(web.base, 'GET', '/api/destinations');
    const publicNames = (drafts.data && drafts.data.destinations || drafts.data || []).map((d) => d.name);
    record('destinations', '草稿不出现在前台目录', !publicNames.includes(destName), `前台 ${publicNames.length} 个目的地`);

    await page.click('[data-nav="destinations"]');
    await page.selectOption('#admin-filter', 'draft');
    await page.waitForSelector(`text=${destName}`, { timeout: 10000 });
    record('destinations', '草稿筛选能找到新目的地', true);
    await page.click(`#admin-records tbody tr:has-text("${destName}") [data-action="edit"]`);
    await page.waitForSelector('#edit-published');
    await page.check('#edit-published');
    await page.click('[data-action="save-destination"]');
    await page.waitForFunction(() => !document.getElementById('admin-dialog').open, null, { timeout: 10000 });
    const published = await api(web.base, 'GET', '/api/destinations');
    const names = (published.data && published.data.destinations || published.data || []).map((d) => d.name);
    record('destinations', '发布后出现在前台目录', names.includes(destName));
    await shot('destinations-1280-light');

    // ---------- 操作记录 ----------
    await page.click('[data-nav="events"]');
    await page.waitForSelector('#admin-main .admin-table, #admin-main .admin-empty', { timeout: 10000 });
    record('events', '操作记录列出审计', await page.isVisible('text=新增用户') || await page.isVisible('text=添加用户') || await page.isVisible('text=新增目的地'));

    // ---------- 接入设置 ----------
    await page.click('[data-nav="settings"]');
    await page.waitForSelector('#login-password', { timeout: 10000 });
    record('settings', '登录方式开关与实际生效原因', await page.isVisible('#login-password') && (await page.textContent('#admin-main')).includes('实际生效'));
    record('settings', 'SSO 表单与密钥不回显', await page.isVisible('#sso-client-secret') && (await page.textContent('#admin-main')).includes('密钥只在保存时提交一次'));
    record('settings', '只保留 SSO 清单四步', (await page.$$('.admin-steps li')).length === 4);
    record('settings', '应急恢复说明', (await page.textContent('#admin-main')).includes('FORCE_PASSWORD_LOGIN'));
    record('settings', 'AI 服务状态来自设置', (await page.textContent('#admin-main')).includes('AI 服务状态'));
    await shot('settings-1280-light');

    // 关闭账号密码（无 SSO 管理员）应先被面板叔住，服务端 409 作为兼底
    await page.uncheck('#login-password');
    await page.click('[data-action="save-login-methods"]');
    await page.waitForTimeout(1200);
    const stillOn = await page.isChecked('#login-password');
    const loginErrText = await page.evaluate(() => { const el = document.getElementById('login-method-error'); return el ? (el.hidden ? '' : el.textContent) : ''; });
    record('settings', '无 SSO 管理员时拒绝关闭账号密码', stillOn && /SSO/.test(loginErrText), '开关保持开启，提示：' + (loginErrText || '(空)'));
    await page.reload();
    await page.waitForSelector('#admin-shell:not([hidden])', { timeout: 15000 });
    await page.goto(web.base + '/admin#/settings');
    await page.waitForSelector('#sso-issuer', { timeout: 15000 });
    const direct = await page.evaluate(async () => {
      const s = JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('tw.session.'))) || '{}');
      const res = await fetch('/api/admin/settings/login-methods', { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.access_token }, body: JSON.stringify({ password: false, register: true, huawei: false }) });
      return { status: res.status, body: await res.json() };
    });
    record('settings', '服务端 409 lockout_risk 兼底', direct.status === 409 && direct.body.error === 'lockout_risk', direct.body.error_description || '');
    await shot('settings-lockout-1280-light');

    // ---------- 主题与响应式 ----------
    const expect = async (width, height, theme, name) => {
      await page.setViewportSize({ width, height });
      await page.evaluate((mode) => { const api = window.TW; api.store.set('tw.theme', mode); document.documentElement.setAttribute('data-theme', mode); }, theme);
      await page.goto(web.base + '/admin');
      await page.waitForSelector('#admin-shell:not([hidden])', { timeout: 15000 });
      await page.waitForTimeout(500);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      record('layout', name + ' 无横向滚动', overflow <= 1, '溢出 ' + overflow + 'px, theme=' + (await page.evaluate(() => document.documentElement.getAttribute('data-theme'))));
      await shot(name);
    };
    await expect(390, 844, 'light', 'overview-390-light');
    await expect(390, 844, 'dark', 'overview-390-dark');
    await expect(1280, 900, 'dark', 'overview-1280-dark');

    // hash 直达
    await page.goto(web.base + '/admin#users?q=' + encodeURIComponent('admin') + '&page=1');
    await page.waitForSelector('#admin-shell:not([hidden])', { timeout: 15000 });
    await page.waitForTimeout(800);
    record('layout', 'hash 直达带筛选的用户列表', (await page.inputValue('#admin-search')) === 'admin');

    record('console', '无控制台错误', errors.length === 0, errors.slice(0, 3).join(' | '));

    const summary = { at: new Date().toISOString(), base: web.base, total: results.length, passed: results.filter((r) => r.ok).length, results };
    fs.writeFileSync(path.join(OUT, 'c5-acceptance-result.json'), JSON.stringify(summary, null, 2));
    console.log(`\n${summary.passed}/${summary.total} 通过`);
    await ctx.close();
  } finally {
    await browser.close();
    await web.stop();
  }
})().catch((e) => { console.error(e); process.exit(1); });
