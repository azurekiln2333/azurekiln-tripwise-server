'use strict';
/* C5 管理后台浏览器验收：真实服务 + 真实管理 API，覆盖原管理面板功能清单。
 * 用法：node .trellis/tasks/archive/2026-12/12-02-tw-admin-panel/research/c5-acceptance-20261204.js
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
    const adminToken = await page.evaluate(() => {
      const key = Object.keys(localStorage).find((k) => k.startsWith('tw.session.'));
      return key ? JSON.parse(localStorage.getItem(key)).access_token : '';
    });
    record('gate', '登录后本地持有访问令牌', Boolean(adminToken));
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
    const ownerAccount = `c5-owner-${Date.now()}@example.test`;
    const OWNER_PASSWORD = 'Testing-123456';
    const TARGET_PASSWORD = 'Testing-123456';
    const targetAccount = `c5-target-${Date.now()}@example.test`;
    await page.fill('#edit-nickname', member.nickname);
    await page.fill('#edit-account', member.account);
    await page.fill('#edit-password', member.password);
    await page.selectOption('#edit-role', 'admin');
    await page.click('[data-action="save-user"]');
    await page.waitForFunction(() => !document.getElementById('admin-dialog').open, null, { timeout: 10000 });
    await page.waitForSelector(`text=${member.nickname}`, { timeout: 10000 });
    record('users', '新增用户出现在列表', await page.isVisible(`text=${member.nickname}`));
    const serverAccount = member.account;

    // 搜索
    await page.fill('#admin-search', '成员');
    await page.waitForFunction(() => document.querySelectorAll('#admin-records tbody tr').length === 1, null, { timeout: 10000 });
    record('users', '昵称搜索过滤', true);
    await page.click('[data-action="clear-filters"]');
    await page.waitForSelector('#admin-records tbody tr');

    // 编辑：已有账号改名、改账号（不是创建时填 account）
    const editTrigger = `#admin-records tbody tr:has-text("${member.nickname}") [data-action="edit"]`;
    await page.click(editTrigger);
    await page.waitForSelector('#edit-nickname');
    record('users', '编辑器打开时焦点落在首个输入框', await page.evaluate(() => document.activeElement && document.activeElement.id === 'edit-nickname'),
      `activeElement=${await page.evaluate(() => (document.activeElement || {}).id)}`);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.getElementById('admin-dialog').open, null, { timeout: 10000 });
    const focusBack = await page.evaluate(() => {
      const el = document.activeElement;
      return el ? { action: el.dataset && el.dataset.action, text: (el.textContent || '').trim() } : null;
    });
    record('users', 'Esc 关闭后焦点回到触发按钮', Boolean(focusBack) && focusBack.action === 'edit',
      `activeElement=${JSON.stringify(focusBack)}`);

    await page.click(editTrigger);
    await page.waitForSelector('#edit-nickname');
    await page.fill('#edit-nickname', '成员乙');
    const renamedAccount = `c5-renamed-${Date.now()}@example.test`;
    await page.fill('#edit-account', renamedAccount);
    await page.fill('#edit-password', 'Testing-654321');
    await page.click('[data-action="save-user"]');
    await page.waitForFunction(() => !document.getElementById('admin-dialog').open, null, { timeout: 10000 });
    await page.waitForSelector('text=成员乙', { timeout: 10000 });
    record('users', '已有账号可改名改账号', await page.isVisible('text=成员乙') && await page.isVisible(`text=${renamedAccount}`),
      `${member.account} → ${renamedAccount}`);
    member.account = renamedAccount;
    const renamedLogin = await api(web.base, 'POST', '/api/auth/login', { account: renamedAccount, password: 'Testing-654321' });
    const oldAccountLogin = await api(web.base, 'POST', '/api/auth/login', { account: serverAccount, password: 'Testing-654321' });
    record('users', '改账号后新账号可登录、旧账号失效', renamedLogin.status === 200 && oldAccountLogin.status === 401,
      `new=${renamedLogin.status} old=${oldAccountLogin.status}`);

    // 创建即停用：新建时直接勾选停用，登录应 403。
    const bornDisabled = { account: `c5-born-disabled-${Date.now()}@example.test`, nickname: '生来停用' };
    await page.click('[data-nav="users"]');
    await page.waitForSelector('#admin-records table, #admin-records .admin-empty', { timeout: 10000 });
    await page.click('[data-action="new"][data-kind="users"]');
    await page.waitForSelector('#edit-nickname');
    await page.fill('#edit-nickname', bornDisabled.nickname);
    await page.fill('#edit-account', bornDisabled.account);
    await page.fill('#edit-password', OWNER_PASSWORD);
    await page.check('#edit-disabled');
    await page.click('[data-action="save-user"]');
    await page.waitForFunction(() => !document.getElementById('admin-dialog').open, null, { timeout: 10000 });
    await page.waitForTimeout(600);
    const bornDisabledRow = await api(web.base, 'GET', '/api/admin/users?q=' + encodeURIComponent(bornDisabled.account), undefined, adminToken);
    const bornRow = (bornDisabledRow.data.items || [])[0];
    record('users', '创建时勾选停用即落库 disabled=true', Boolean(bornRow) && bornRow.disabled === true,
      bornRow ? `disabled=${bornRow.disabled}` : 'not found');
    const bornLogin = await api(web.base, 'POST', '/api/auth/login', { account: bornDisabled.account, password: OWNER_PASSWORD });
    record('users', '创建即停用的账号无法登录', bornLogin.status === 403, `status=${bornLogin.status}`);
    await page.click(`#admin-records tbody tr:has-text("${bornDisabled.nickname}") [data-action="remove"]`);
    await page.waitForSelector('#admin-dialog[open]');
    await page.click('[data-action="confirm-remove"]');
    await page.waitForFunction(() => !document.getElementById('admin-dialog').open, null, { timeout: 10000 });
    await page.waitForTimeout(600);

    // 停用 → 重新启用：两条路径都需真实生效。
    await page.click(`#admin-records tbody tr:has-text("成员乙") [data-action="edit"]`);
    await page.waitForSelector('#edit-nickname');
    await page.check('#edit-disabled');
    await page.click('[data-action="save-user"]');
    await page.waitForFunction(() => !document.getElementById('admin-dialog').open, null, { timeout: 10000 });
    await page.waitForTimeout(600);
    const disabledLogin = await api(web.base, 'POST', '/api/auth/login', { account: member.account, password: 'Testing-654321' });
    record('users', '停用账号登录返回 403', disabledLogin.status === 403, `status=${disabledLogin.status}`);

    await page.click(`#admin-records tbody tr:has-text("成员乙") [data-action="edit"]`);
    await page.waitForSelector('#edit-nickname');
    await page.fill('#edit-password', 'Testing-777888');
    await page.uncheck('#edit-disabled');
    await page.click('[data-action="save-user"]');
    await page.waitForFunction(() => !document.getElementById('admin-dialog').open, null, { timeout: 10000 });
    await page.waitForTimeout(800);
    const oldPw = await api(web.base, 'POST', '/api/auth/login', { account: member.account, password: 'Testing-654321' });
    const newPw = await api(web.base, 'POST', '/api/auth/login', { account: member.account, password: 'Testing-777888' });
    record('users', '重置密码后旧密码失效', oldPw.status === 401, `status=${oldPw.status}`);
    record('users', '重新启用后新密码可登录', newPw.status === 200 && newPw.data.user && newPw.data.user.disabled !== true,
      `status=${newPw.status} disabled=${newPw.data && newPw.data.user && newPw.data.user.disabled}`);

    // 详情弹窗
    const memberId = await page.$eval(`#admin-records tbody tr:has-text("成员乙")`, (row) => row.dataset.id || row.getAttribute('data-id') || '');
    await page.click(`#admin-records tbody tr:has-text("成员乙") [data-action="details"]`);
    await page.waitForSelector('#admin-dialog[open]');
    const userDetail = await page.textContent('#admin-dialog');
    record('users', '用户详情显示来源/角色/状态', /来源/.test(userDetail) && /角色/.test(userDetail) && /状态/.test(userDetail), userDetail.replace(/\s+/g, ' ').slice(0, 90));
    await page.click('[data-action="close-dialog"]');
    await page.waitForFunction(() => !document.getElementById('admin-dialog').open, null, { timeout: 10000 });
    await shot('users-1280-light');

    // 本地账号编辑后仍按新密码/昵称生效（上一步已停用，这里只验证数据落库）
    const editedUser = await api(web.base, 'GET', '/api/admin/users?q=' + encodeURIComponent(member.account), undefined, adminToken);
    const editedRow = editedUser.data.items && editedUser.data.items[0];
    record('users', '编辑后昵称/重新启用状态已落库', Boolean(editedRow) && editedRow.nickname === '成员乙' && editedRow.disabled === false,
      editedRow ? `nickname=${editedRow.nickname} disabled=${editedRow.disabled}` : 'not found');

    // ---------- 行程：指定归属新建 + 转移 ----------
    // 先建两个真实本地账号，用于验证归属转移后的数据可见性。
    await page.click('[data-nav="users"]');
    await page.waitForSelector('#admin-records table, #admin-records .admin-empty', { timeout: 10000 });
    for (const person of [{ account: ownerAccount, nickname: '原拥有者' }, { account: targetAccount, nickname: '目标用户' }]) {
      await page.click('[data-action="new"][data-kind="users"]');
      await page.waitForSelector('#edit-nickname');
      await page.fill('#edit-nickname', person.nickname);
      await page.fill('#edit-account', person.account);
      await page.fill('#edit-password', OWNER_PASSWORD);
      await page.click('[data-action="save-user"]');
      await page.waitForFunction(() => !document.getElementById('admin-dialog').open, null, { timeout: 10000 });
      await page.waitForSelector(`text=${person.nickname}`, { timeout: 10000 });
    }
    record('users', '新建两个账号用于归属验证', true, `${ownerAccount} + 目标用户`);

    // 删除用户：单独建一个一次性账号验证删除真实生效。
    const doomed = { account: `c5-doomed-${Date.now()}@example.test`, nickname: '待删除账号' };
    await page.click('[data-action="new"][data-kind="users"]');
    await page.waitForSelector('#edit-nickname');
    await page.fill('#edit-nickname', doomed.nickname);
    await page.fill('#edit-account', doomed.account);
    await page.fill('#edit-password', OWNER_PASSWORD);
    await page.click('[data-action="save-user"]');
    await page.waitForFunction(() => !document.getElementById('admin-dialog').open, null, { timeout: 10000 });
    await page.waitForSelector(`text=${doomed.nickname}`, { timeout: 10000 });
    await page.click(`#admin-records tbody tr:has-text("${doomed.nickname}") [data-action="remove"]`);
    await page.waitForSelector('#admin-dialog[open]');
    await page.click('[data-action="confirm-remove"]');
    await page.waitForFunction(() => !document.getElementById('admin-dialog').open, null, { timeout: 10000 });
    await page.waitForTimeout(800);
    const doomedLookup = await api(web.base, 'GET', '/api/admin/users?q=' + encodeURIComponent(doomed.account), undefined, adminToken);
    record('users', '删除用户后管理列表不再返回该账号',
      doomedLookup.status === 200 && (doomedLookup.data.items || []).every((u) => u.account !== doomed.account),
      `status=${doomedLookup.status} 命中=${(doomedLookup.data.items || []).length}`);
    await page.click('[data-nav="trips"]');
    await page.waitForSelector('#admin-records table, #admin-records .admin-empty', { timeout: 10000 });
    await page.click('[data-action="new"][data-kind="trips"]');
    await page.waitForSelector('#edit-title');
    const tripTitle = `C5 验收行程 ${Date.now()}`;
    await page.fill('#edit-title', tripTitle);
    const ownerOption = await page.$$eval('#edit-user option', (els, want) => {
      const hit = els.find((el) => el.textContent.includes(want));
      return hit ? hit.value : null;
    }, ownerAccount);
    if (ownerOption) await page.selectOption('#edit-user', ownerOption);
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

    // 用原拥有者令牌写入真实每日活动，让后续详情断言有内容可查（管理 API 只建行程骨架）。
    const ownerSeedLogin = await api(web.base, 'POST', '/api/auth/login', { account: ownerAccount, password: OWNER_PASSWORD });
    const ownerSeedToken = ownerSeedLogin.data && ownerSeedLogin.data.access_token;
    const ownerTripsSeed = await api(web.base, 'GET', '/api/trips', undefined, ownerSeedToken);
    const seededTrip = ((ownerTripsSeed.data && ownerTripsSeed.data.trips) || []).find((t) => t.title === tripTitle);
    record('trips', '原拥有者令牌可读到刚建的行程', Boolean(seededTrip), seededTrip ? `id=${seededTrip.id}` : 'not found');
    const activitySpecs = [
      { dayIndex: 0, title: '清水寺参拜', time: '09:30', note: '提前买票，避开人流' },
      { dayIndex: 1, title: '岗山竹林小火车', time: '14:00' },
    ];
    const createdActivities = [];
    for (const spec of activitySpecs) {
      const made = await api(web.base, 'POST', `/api/trips/${seededTrip.id}/activities`, spec, ownerSeedToken);
      createdActivities.push({ spec, status: made.status });
    }
    record('trips', '原拥有者写入两条真实每日活动', createdActivities.every((a) => a.status === 201),
      createdActivities.map((a) => `${a.spec.title}:${a.status}`).join(', '));

    await page.click(`#admin-records tbody tr:has-text("${tripTitle}") [data-action="details"]`);
    await page.waitForSelector('#admin-dialog[open]');
    const tripDetail = await page.textContent('#admin-dialog');
    record('trips', '行程详情显示归属用户', /归属用户/.test(tripDetail) && tripDetail.includes(ownerAccount), `归属=${ownerAccount}`);
    record('trips', '行程详情显示每日安排与备注',
      /每日安排|行程安排/.test(tripDetail) && tripDetail.includes('指定的归属用户应能在前台读到这段行程。'), '含备注原文与每日安排分组');
    record('trips', '行程详情列出真实的每日活动标题与时间',
      tripDetail.includes('清水寺参拜') && tripDetail.includes('岗山竹林小火车') && tripDetail.includes('09:30') && tripDetail.includes('14:00'),
      '两条活动标题与时间均在详情内');
    record('trips', '行程详情显示活动按天分组与活动备注',
      /第 1 天/.test(tripDetail) && /第 2 天/.test(tripDetail) && tripDetail.includes('提前买票，避开人流'),
      '第 1 天 / 第 2 天 分组 + 活动备注原文');
    record('trips', '行程详情不再显示空安排占位', !/尚未添加安排/.test(tripDetail));
    record('trips', '行程详情显示预算与日期区间', /1[,，]?200/.test(tripDetail) && tripDetail.includes(start) && tripDetail.includes(end), `${start}~${end} 预算 ¥1,200`);
    await shot('trip-details-1280-light');
    await page.click('[data-action="close-dialog"]');
    await page.waitForFunction(() => !document.getElementById('admin-dialog').open, null, { timeout: 10000 });

    await page.click(`#admin-records tbody tr:has-text("${tripTitle}") [data-action="edit"]`);
    await page.waitForSelector('#edit-user');
    const otherId = await page.$$eval('#edit-user option', (els, arg) => {
      const hit = els.find((el) => el.value !== arg.current && el.textContent.includes(arg.want));
      return hit ? hit.value : null;
    }, { current: ownerId, want: targetAccount });
    record('trips', '编辑器归属选项包含新建目标用户', Boolean(otherId), targetAccount);
    await page.selectOption('#edit-user', otherId);
    await page.click('[data-action="save-trip"]');
    await page.waitForFunction(() => !document.getElementById('admin-dialog').open, null, { timeout: 10000 });

    // 真实归属转移：目标用户能读，原拥有者读不到（用各自密码登录拿令牌验证）。
    const targetLogin = await api(web.base, 'POST', '/api/auth/login', { account: targetAccount, password: TARGET_PASSWORD });
    const ownerLogin = await api(web.base, 'POST', '/api/auth/login', { account: ownerAccount, password: OWNER_PASSWORD });
    record('trips', '转移后目标用户可登录', targetLogin.status === 200 && ownerLogin.status === 200,
      `target=${targetLogin.status} owner=${ownerLogin.status}`);
    if (targetLogin.status === 200 && ownerLogin.status === 200) {
      const targetToken = targetLogin.data.access_token;
      const ownerToken = ownerLogin.data.access_token;
      const targetTrips = await api(web.base, 'GET', '/api/trips', undefined, targetToken);
      const ownerTrips = await api(web.base, 'GET', '/api/trips', undefined, ownerToken);
      const titlesOf = (r) => {
        const rows = (r.data && (r.data.trips || r.data.items)) || (Array.isArray(r.data) ? r.data : []);
        return rows.map((t) => t.title);
      };
      const targetHas = titlesOf(targetTrips).includes(tripTitle);
      const ownerHas = titlesOf(ownerTrips).includes(tripTitle);
      record('trips', '转移后目标用户在前台能读到该行程', targetHas, `${targetAccount} 行程数=${titlesOf(targetTrips).length}`);
      record('trips', '转移后原拥有者读不到该行程', !ownerHas, `${ownerAccount} 行程数=${titlesOf(ownerTrips).length}`);
      record('trips', '转移后原拥有者列表 200 但不含该行程', ownerTrips.status === 200 && !ownerHas, `status=${ownerTrips.status}`);
    }

    // 用户详情关联行程：用真正持有该行程的目标用户查，断言真实标题/目的地/日期。
    await page.click('[data-nav="users"]');
    await page.waitForSelector('#admin-records table, #admin-records .admin-empty', { timeout: 10000 });
    await page.fill('#admin-search', targetAccount);
    await page.waitForFunction(() => document.querySelectorAll('#admin-records tbody tr').length === 1, null, { timeout: 10000 });
    await page.click('#admin-records tbody tr [data-action="details"]');
    await page.waitForSelector('#admin-dialog[open]');
    const targetDetail = await page.textContent('#admin-dialog');
    record('users', '目标用户详情关联行程显示真实标题', /关联行程/.test(targetDetail) && targetDetail.includes(tripTitle),
      '标题=' + tripTitle);
    record('users', '目标用户详情关联行程显示目的地与起止日期',
      targetDetail.includes('京都') && targetDetail.includes(start) && targetDetail.includes(end),
      '京都 · ' + start + ' 至 ' + end);
    record('users', '目标用户详情不再显示空行程占位', !/该用户还没有行程/.test(targetDetail));
    await shot('user-trip-link-1280-light');
    await page.click('[data-action="close-dialog"]');
    await page.waitForFunction(() => !document.getElementById('admin-dialog').open, null, { timeout: 10000 });
    await page.click('[data-action="clear-filters"]');
    await page.waitForTimeout(600);

    // 反向：原拥有者已无行程，详情应显示空行程占位。
    await page.fill('#admin-search', ownerAccount);
    await page.waitForFunction(() => document.querySelectorAll('#admin-records tbody tr').length === 1, null, { timeout: 10000 });
    await page.click('#admin-records tbody tr [data-action="details"]');
    await page.waitForSelector('#admin-dialog[open]');
    const ownerDetailText = await page.textContent('#admin-dialog');
    record('users', '原拥有者用户详情显示空行程占位', /该用户还没有行程/.test(ownerDetailText) && !ownerDetailText.includes(tripTitle));
    await page.click('[data-action="close-dialog"]');
    await page.waitForFunction(() => !document.getElementById('admin-dialog').open, null, { timeout: 10000 });
    await page.click('[data-action="clear-filters"]');
    await page.waitForTimeout(600);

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

    // 目的地详情：亮点/日程/标签真实落库并展示
    await page.click('[data-nav="destinations"]');
    await page.waitForSelector('#admin-records table, #admin-records .admin-empty', { timeout: 10000 });
    await page.fill('#admin-search', destName);
    await page.waitForFunction(() => document.querySelectorAll('#admin-records tbody tr').length === 1, null, { timeout: 10000 });
    await page.click('#admin-records tbody tr [data-action="details"]');
    await page.waitForSelector('#admin-dialog[open]');
    const destDetail = await page.textContent('#admin-dialog');
    record('destinations', '目的地详情展示亮点与每日日程', /亮点一/.test(destDetail) && /上午/.test(destDetail), '亮点一 + 上午 均在详情内');
    record('destinations', '目的地详情展示标签（。、,，分隔）',
      /验收/.test(destDetail) && /草稿/.test(destDetail) && /测试/.test(destDetail),
      '三个标签全部拆开落库');
    record('destinations', '目的地详情展示已发布状态', /已发布|发布/.test(destDetail), destDetail.replace(/\s+/g, ' ').slice(0, 70));
    await page.click('[data-action="close-dialog"]');
    await page.waitForFunction(() => !document.getElementById('admin-dialog').open, null, { timeout: 10000 });
    await page.click('[data-action="clear-filters"]');
    await page.waitForTimeout(800);
    record('destinations', '清除筛选恢复完整列表', (await page.inputValue('#admin-search')) === '' && (await page.$$('#admin-records tbody tr')).length >= 2,
      `搜索框已清空，行数=${(await page.$$('#admin-records tbody tr')).length}`);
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
    // AI 刷新：必须真实重拉设置接口，而不是只重绘。
    const settingsHits = [];
    page.on('response', (res) => {
      if (/\/api\/admin\/settings$/.test(new URL(res.url()).pathname)) settingsHits.push({ status: res.status(), at: Date.now() });
    });
    const beforeReload = settingsHits.length;
    await page.click('[data-action="reload-settings"]');
    await page.waitForFunction((n) => true, null, { timeout: 1000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const newHits = settingsHits.slice(beforeReload);
    const ocrStatus = await page.evaluate(async () => {
      const s = JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('tw.session.'))) || '{}');
      const res = await fetch('/api/admin/settings', { headers: { Authorization: 'Bearer ' + s.access_token } });
      return { status: res.status, body: await res.json() };
    });
    record('settings', 'AI 刷新真实重拉 /api/admin/settings', newHits.length >= 1 && newHits.every((h) => h.status === 200),
      `新请求 ${newHits.length} 次，状态 ${newHits.map((h) => h.status).join(',') || '无'}`);
    record('settings', '刷新后的 AI 状态与服务端返回一致',
      ocrStatus.status === 200 && Boolean(ocrStatus.body.ai) && (await page.textContent('#admin-main')).includes(ocrStatus.body.ai.configured ? '可用' : '不可用'),
      `服务端 ai.configured=${ocrStatus.body.ai && ocrStatus.body.ai.configured} model=${ocrStatus.body.ai && ocrStatus.body.ai.model}`);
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

    // 三态主题：跟随系统 → 浅色 → 深色，均真实改写 data-theme
    await page.setViewportSize({ width: 1280, height: 900 });
    const themeStates = [];
    for (const mode of ['system', 'light', 'dark']) {
      await page.selectOption('#admin-theme', mode);
      await page.waitForTimeout(400);
      themeStates.push({ mode, stored: await page.evaluate(() => window.TW.store.get('tw.theme')), applied: await page.evaluate(() => document.documentElement.getAttribute('data-theme')) });
    }
    record('layout', '三态主题可切换并持久化',
      themeStates[0].stored === 'system' && themeStates[1].applied === 'light' && themeStates[2].applied === 'dark',
      themeStates.map((s) => `${s.mode}→${s.applied}`).join(', '));

    // hash 直达
    await page.goto(web.base + '/admin#users?q=' + encodeURIComponent('admin') + '&page=1');
    await page.waitForSelector('#admin-shell:not([hidden])', { timeout: 15000 });
    await page.waitForTimeout(800);
    record('layout', 'hash 直达带筛选的用户列表', (await page.inputValue('#admin-search')) === 'admin');
    record('layout', 'hash 直达高亮对应导航项', (await page.getAttribute('[data-nav="users"]', 'aria-current')) === 'page',
      `aria-current=${await page.getAttribute('[data-nav="users"]', 'aria-current')}`);

    // 窄屏：侧栏收起 + 表格转卡片
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(web.base + '/admin#trips');
    await page.waitForSelector('#admin-shell:not([hidden])', { timeout: 15000 });
    await page.waitForTimeout(600);
    const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    record('layout', '窄屏行程列表无横向滚动', mobileOverflow <= 1, `溢出 ${mobileOverflow}px`);
    await page.click('[data-action="toggle-nav"]');
    await page.waitForTimeout(400);
    record('layout', '窄屏菜单按钮展开侧栏', (await page.getAttribute('#admin-sidebar', 'data-open')) === 'true',
      `data-open=${await page.getAttribute('#admin-sidebar', 'data-open')}`);
    await shot('trips-390-light');

    record('console', '无控制台错误', errors.length === 0, errors.slice(0, 3).join(' | '));

    const summary = { at: new Date().toISOString(), base: web.base, total: results.length, passed: results.filter((r) => r.ok).length, results };
    fs.writeFileSync(path.join(OUT, 'c5-acceptance-result.json'), JSON.stringify(summary, null, 2));
    const failed = summary.total - summary.passed;
    console.log(`\n${summary.passed}/${summary.total} 通过${failed ? `，${failed} 项失败` : ''}`);
    // 任一用例失败必须让命令返回非零，否则 CI/脚本链无法拦住回归。
    if (failed > 0) {
      process.exitCode = 1;
      console.error('FAILED: ' + summary.results.filter((r) => !r.ok).map((r) => `[${r.view}] ${r.label}`).join(' | '));
    }
    await ctx.close();
  } finally {
    await browser.close();
    await web.stop();
  }
})().catch((e) => { console.error(e); process.exit(1); });
