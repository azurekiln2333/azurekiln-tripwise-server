'use strict';
/* C5 SSO 真实验收：mock IdP + 真实服务 + 浏览器。
 * 覆盖：/admin 设置页保存 SSO、测试连接、SSO 管理员登录、仅 SSO 登录方式展示、回调地址复制。
 * 用法：node .trellis/tasks/archive/2026-12/12-02-tw-admin-panel/research/c5-sso-acceptance-20261204.js
 */
const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const REPO = process.env.TW_WEB_REPO || execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: __dirname, encoding: 'utf8' }).trim();
const { startServer } = require(path.join(REPO, 'test/helpers/server.js'));
const { startMockIdp } = require(path.join(REPO, 'test/helpers/mock-idp.js'));
const playwright = require('D:/My2KProjects/cnb2api-panel/web/node_modules/playwright');
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const OUT = __dirname;

const CLIENT_ID = 'tripwise-test-client';
const CLIENT_SECRET = 'mock-provider-secret';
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
  const idp = await startMockIdp({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, claims: { sub: 'sso-admin-subject', name: 'SSO 管理员' } });
  // 初始未配置 SSO：让面板把 SSO 关闭，确保流程从零开始。
  const web = await startServer({ ADMIN_ACCOUNTS: 'admin-c5@example.test', OIDC_ALLOW_INSECURE_HTTP: '1' });
  const admin = { account: 'admin-c5@example.test', password: 'Testing-123456' };
  const seeded = await api(web.base, 'POST', '/api/auth/register', { account: admin.account, nickname: '管理员', password: admin.password });
  record('setup', '注册管理员账号（ADMIN_ACCOUNTS 提权）', seeded.status === 201, `status=${seeded.status} role=${seeded.data && seeded.data.user && seeded.data.user.role}`);

  const consoleErrors = [];
  let clipboard = '';
  let capturedCallback = '';
  const browser = await playwright.chromium.launch({ executablePath: EDGE, headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const page = await context.newPage();
    page.on('console', (msg) => {
      const text = msg.text();
      // 负向用例会主动触发 409，这类网络日志不算前端错误。
      if (msg.type() !== 'error') return;
      if (/favicon|status of 404|status of 409/i.test(text)) return;
      consoleErrors.push(text);
    });
    page.on('pageerror', (err) => consoleErrors.push(String(err && err.message)));

    const shot = async (name) => {
      await page.screenshot({ path: path.join(OUT, `c5-sso-${name}.png`), fullPage: true });
    };

    // ---------- 管理员密码登录，进入设置页 ----------
    await page.goto(web.base + '/admin');
    await page.waitForSelector('#admin-login-submit', { timeout: 20000 });
    await page.fill('#admin-acc', admin.account);
    await page.fill('#admin-pw', admin.password);
    await page.click('#admin-login-submit');
    await page.waitForSelector('#admin-shell:not([hidden])', { timeout: 20000 });
    record('sso', '管理员密码登录进入后台', true);

    await page.click('[data-nav="settings"]');
    await page.waitForSelector('#sso-issuer', { timeout: 20000 });

    // ---------- 回调地址复制 ----------
    const shownCallback = await page.inputValue('#sso-callback');
    const expectedCallback = web.base + '/api/auth/oidc/callback';
    record('sso', '设置页回调地址与部署地址一致', shownCallback === expectedCallback, shownCallback);
    await page.click('[data-action="copy-callback"]');
    await page.waitForTimeout(600);
    clipboard = await page.evaluate(() => navigator.clipboard.readText().catch(() => ''));
    capturedCallback = clipboard;
    record('sso', '复制按钮写入剪贴板的正是回调地址', clipboard === expectedCallback, `clipboard=${clipboard}`);

    // ---------- 保存 SSO 设置 ----------
    await page.fill('#sso-name', '统一身份认证');
    await page.fill('#sso-issuer', idp.issuer);
    await page.fill('#sso-client-id', CLIENT_ID);
    await page.fill('#sso-client-secret', CLIENT_SECRET);
    await page.fill('#sso-scope', 'openid profile email');
    await page.check('#sso-auto-create');
    await page.fill('#sso-admin-subjects', 'sso-admin-subject');
    await shot('form-1280-light');
    await page.click('[data-action="save-sso"]');
    await page.waitForTimeout(1500);
    const saved = await api(web.base, 'GET', '/api/admin/settings', undefined, await tokenFromPage(page));
    record('sso', '保存 SSO 设置成功', saved.status === 200 && Boolean(saved.data.sso && saved.data.sso.configured),
      saved.status === 200 ? `configured=${saved.data.sso && saved.data.sso.configured} provider=${saved.data.sso && saved.data.sso.providerName}` : `status=${saved.status}`);
    record('sso', '设置响应标记已保存密钥且不回传密钥',
      saved.data.sso.hasClientSecret === true && !JSON.stringify(saved.data).includes(CLIENT_SECRET),
      `hasClientSecret=${saved.data.sso && saved.data.sso.hasClientSecret} 响应含密钥=${JSON.stringify(saved.data).includes(CLIENT_SECRET)}`);
    await page.waitForTimeout(800);
    const secretInput = await page.inputValue('#sso-client-secret');
    const placeholder = await page.getAttribute('#sso-client-secret', 'placeholder');
    record('sso', '保存后密钥输入框为空且提示已保存',
      secretInput === '' && /已保存/.test(placeholder || ''),
      `input.value=${JSON.stringify(secretInput)} placeholder=${placeholder}`);
    record('sso', '页面文本不含测试密钥', !(await page.textContent('#admin-main')).includes(CLIENT_SECRET));

    // ---------- 测试连接 ----------
    await page.click('[data-action="test-sso"]');
    await page.waitForTimeout(2500);
    const testText = await page.textContent('#admin-main');
    record('sso', '测试连接命中 IdP 发现文档', /连接成功/.test(testText) && testText.includes(idp.issuer), testText.match(/连接(成功|失败)[^<]{0,120}/) ? testText.match(/连接(成功|失败)[^<]{0,120}/)[0] : '');
    await shot('test-1280-light');

    // ---------- 开启 SSO 登录 ----------
    await page.check('#sso-enabled');
    await page.click('[data-action="save-sso"]');
    await page.waitForTimeout(1500);
    const status = await api(web.base, 'GET', '/api/auth/config');
    record('sso', '开启后登录页暴露 SSO 方式', status.status === 200 && Boolean(status.data.methods && status.data.methods.sso), JSON.stringify(status.data.methods || {}));

    // ---------- 退出后用 SSO 登录 ----------
    await page.click('#admin-sign-out');
    await page.waitForSelector('#admin-login-submit', { timeout: 20000 });
    const ssoButton = await page.$('[data-action="login-sso"]');
    record('sso', '未登录页出现 SSO 登录入口', Boolean(ssoButton));
    await shot('login-1280-light');
    await Promise.all([
      page.waitForURL(/\/admin(#.*)?$/, { timeout: 30000 }),
      page.click('[data-action="login-sso"]'),
    ]);
    await page.waitForSelector('#admin-shell:not([hidden])', { timeout: 30000 });
    const me = await api(web.base, 'GET', '/api/admin/overview', undefined, await tokenFromPage(page));
    record('sso', 'SSO 管理员登录后可读管理概览', me.status === 200, `status=${me.status}`);
    const ssoUser = await page.evaluate(() => {
      const key = Object.keys(localStorage).find((k) => k.startsWith('tw.session.'));
      return key ? JSON.parse(localStorage.getItem(key)).user : null;
    });
    record('sso', 'SSO 账号来源标记为 sso 且角色为 admin', Boolean(ssoUser) && ssoUser.source === 'sso' && ssoUser.role === 'admin',
      ssoUser ? `source=${ssoUser.source} role=${ssoUser.role} account=${ssoUser.account}` : 'no session');
    const authorize = idp.lastAuthorization || {};
    record('sso', '回调地址作为 redirect_uri 传给了 IdP', authorize.redirect_uri === expectedCallback, `redirect_uri=${authorize.redirect_uri}`);
    record('sso', '授权请求使用 PKCE 与 state',
      authorize.code_challenge_method === 'S256' && Boolean(authorize.nonce) && Boolean(authorize.state),
      `method=${authorize.code_challenge_method} nonce=${Boolean(authorize.nonce)} state=${Boolean(authorize.state)}`);
    await shot('sso-admin-1280-light');

    // ---------- 仅 SSO 登录：password / register / huawei 三项全关 ----------
    await page.click('[data-nav="settings"]');
    await page.waitForSelector('#login-password', { timeout: 20000 });
    await page.uncheck('#login-password');
    if (await page.isChecked('#login-register')) await page.uncheck('#login-register');
    if (await page.isChecked('#login-huawei')) await page.uncheck('#login-huawei');
    await page.click('[data-action="save-login-methods"]');
    await page.waitForTimeout(2000);
    const afterOff = await api(web.base, 'GET', '/api/auth/config');
    const persisted = await api(web.base, 'GET', '/api/admin/settings', undefined, await tokenFromPage(page));
    const persistedMethods = (persisted.data && persisted.data.loginMethods) || {};
    const effectiveMethods = (persisted.data && persisted.data.effectiveMethods) || {};
    record('sso', '持久设置三项均为 false',
      persistedMethods.password === false && persistedMethods.register === false && persistedMethods.huawei === false,
      JSON.stringify(persistedMethods));
    record('sso', 'effective methods 只剩 sso',
      effectiveMethods.sso === true && effectiveMethods.password === false && effectiveMethods.register === false && effectiveMethods.huawei === false,
      JSON.stringify(effectiveMethods));
    record('sso', '登录配置只暴露 sso',
      afterOff.data.methods.sso === true && afterOff.data.methods.password === false
      && afterOff.data.methods.register === false && afterOff.data.methods.huawei === false,
      JSON.stringify(afterOff.data.methods || {}));
    const passwordLogin = await api(web.base, 'POST', '/api/auth/login', { account: admin.account, password: admin.password });
    record('sso', '关闭后密码登录返回 403 login_method_disabled',
      passwordLogin.status === 403 && passwordLogin.data && passwordLogin.data.error === 'login_method_disabled',
      `status=${passwordLogin.status} error=${passwordLogin.data && passwordLogin.data.error}`);
    const settingsText = await page.textContent('#admin-main');
    await page.waitForTimeout(800);
    const doneSteps = (await page.$$('.admin-steps li.is-done')).length;
    record('sso', '三项全关后四步清单全部完成', doneSteps === 4, `done=${doneSteps}/4`);
    record('sso', '设置页提示仅保留 SSO 登录', /只保留 SSO 登录/.test(settingsText));
    await shot('sso-only-1280-light');

    // ---------- 锁死防护：密码已关时再关 SSO → 409 lockout_risk（不可接受 400/200） ----------
    const lockout = await page.evaluate(async () => {
      const s = JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('tw.session.'))) || '{}');
      const res = await fetch('/api/admin/settings/sso', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.access_token },
        body: JSON.stringify({ enabled: false }),
      });
      return { status: res.status, body: await res.json() };
    });
    record('sso', '密码已关时关闭 SSO 返回 409 lockout_risk',
      lockout.status === 409 && lockout.body.error === 'lockout_risk', `status=${lockout.status} error=${lockout.body.error}`);
    const stillSso = await api(web.base, 'GET', '/api/auth/config');
    record('sso', '409 拒绝后 SSO 仍可用、系统仍可登录',
      stillSso.data.methods.sso === true && stillSso.data.methods.password === false,
      JSON.stringify(stillSso.data.methods || {}));

    // ---------- /admin 与前台 / 的登录页都只剩 SSO ----------
    await page.click('#admin-sign-out');
    await page.waitForSelector('[data-action="login-sso"]', { timeout: 20000 });
    await page.waitForTimeout(600);
    const hasPasswordField = await page.isVisible('#admin-pw');
    const hasSsoButton = await page.isVisible('[data-action="login-sso"]');
    const loginText = await page.textContent('#admin-auth');
    record('sso', '/admin 登录页隐藏账号密码表单', !hasPasswordField && hasSsoButton, `passwordField=${hasPasswordField} ssoButton=${hasSsoButton}`);
    record('sso', '/admin 登录页说明文字', /统一身份认证|使用.*登录/.test(loginText), loginText.trim().slice(0, 80));
    await shot('login-sso-only-1280-light');

    await page.goto(web.base + '/');
    await page.waitForTimeout(1500);
    const frontHasPassword = await page.$('#login input[type="password"], #lf-pw');
    const frontSso = await page.$('#login [data-act="sso-login"]');
    const frontText = await page.textContent('body');
    record('sso', '前台 / 登录入口同样只剩 SSO', Boolean(frontSso) && !frontHasPassword,
      `sso入口=${Boolean(frontSso)} 密码输入=${Boolean(frontHasPassword)}`);
    record('sso', '前台说明文字提到统一身份认证', /统一身份认证|使用.*登录/.test(frontText), frontText.replace(/\s+/g, ' ').slice(0, 80));
    await shot('front-sso-only-1280-light');

    // ---------- 390 宽窄屏 ----------
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    record('layout', 'SSO 登录页 390 宽无横向滚动', overflow <= 1, `溢出 ${overflow}px`);
    await shot('login-sso-only-390-light');
  } finally {
    await browser.close();
    await web.stop();
    await idp.stop();
  }

  record('console', '无控制台错误', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
  const passed = results.filter((item) => item.ok).length;
  fs.writeFileSync(path.join(OUT, 'c5-sso-acceptance-result.json'), JSON.stringify({
    at: new Date().toISOString(),
    issuer: idp.issuer,
    callback: capturedCallback,
    total: results.length,
    passed,
    results,
  }, null, 2) + '\n');
  console.log(`\n${passed}/${results.length} 通过`);
  if (passed !== results.length) {
    process.exitCode = 1;
    console.error('FAILED: ' + results.filter((item) => !item.ok).map((item) => `[${item.view}] ${item.label}`).join(' | '));
  }
  process.exit(passed === results.length ? 0 : 1);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});

async function tokenFromPage(page) {
  return page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('tw.session.'));
    if (!key) return '';
    try { return JSON.parse(localStorage.getItem(key)).access_token || ''; } catch (_) { return ''; }
  });
}
