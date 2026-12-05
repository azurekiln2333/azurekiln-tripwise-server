import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const out = path.dirname(fileURLToPath(import.meta.url));
const repo = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: out, encoding: 'utf8' }).trim();
const require = createRequire(path.join(repo, 'package.json'));
const { startServer } = require('./test/helpers/server');
const { startMockIdp } = require('./test/helpers/mock-idp');
// 浏览器工具由仓库外提供，保持运行时零依赖。
const { chromium } = require(process.env.TW_PLAYWRIGHT_PATH || 'D:/My2KProjects/cnb2api-panel/web/node_modules/playwright');
const screens = path.join(out, 'screens');
fs.mkdirSync(screens, { recursive: true });
const admin = { account: 'root@corp.test', nickname: '集成管理员', password: 'Regression-123456' };
let idp;
let server;
let browser;
const passed = [];
async function api(method, route, body, token, status = 200) {
  const response = await fetch(server.base + route, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  assert.equal(response.status, status, route);
  return response.json();
}
async function shot(page, label, width, scheme) {
  await page.evaluate(() => document.fonts.ready);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), label + ' overflow');
  const wrongTheme = await page.evaluate(expected => {
    return document.documentElement.dataset.theme && document.documentElement.dataset.theme !== 'auto' && document.documentElement.dataset.theme !== expected;
  }, scheme);
  assert.ok(!wrongTheme, label + ' theme');
  await page.screenshot({ path: path.join(screens, `${label}-${width}-${scheme}.png`), fullPage: true });
  passed.push(`${label} ${width}px ${scheme}`);
  console.log('PASS ' + passed.at(-1));
}
try {
  idp = await startMockIdp({ clientId: 'c7-client', clientSecret: 'mock-c7-secret' });
  server = await startServer({ ADMIN_ACCOUNTS: admin.account, PUBLIC_URL: '', FORCE_PASSWORD_LOGIN: '0', OIDC_ALLOW_INSECURE_HTTP: '1', SSO_ENABLED: '1', OIDC_ISSUER: idp.issuer, OIDC_CLIENT_ID: 'c7-client', OIDC_CLIENT_SECRET: 'mock-c7-secret', OIDC_ADMIN_SUBJECTS: 'mock-subject', HUAWEI_CLIENT_ID: 'mock-huawei-id', HUAWEI_CLIENT_SECRET: 'mock-huawei-secret' });
  await api('POST', '/api/auth/register', admin, undefined, 201);
  const login = await api('POST', '/api/auth/login', admin);
  const enabled = (await api('GET', '/api/auth/config')).methods;
  assert.deepEqual(enabled, { password: true, register: true, huawei: true, sso: true });
  browser = await chromium.launch({ executablePath: process.env.TW_BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
  for (const width of [390, 1280]) for (const scheme of ['light', 'dark']) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error' && /Content Security Policy|Refused to/.test(message.text())) errors.push(message.text()); });
    await page.goto(server.base + '/');
    await page.waitForSelector('#login:not([hidden]) #lf-pw');
    assert.ok(await page.isVisible('[data-act="sso-login"]'));
    assert.ok(await page.isVisible('[data-act="auth-mode"][data-mode="register"]'));
    assert.match(await page.textContent('#login'), /华为/);
    await shot(page, 'front-all-methods', width, scheme);
    await page.goto(server.base + '/admin');
    await page.waitForSelector('#admin-login-submit');
    assert.ok(await page.isVisible('[data-action="login-sso"]'));
    await shot(page, 'admin-login', width, scheme);
    await page.fill('#admin-acc', admin.account);
    await page.fill('#admin-pw', admin.password);
    await page.click('#admin-login-submit');
    await page.waitForSelector('#admin-shell:not([hidden]) .admin-metrics');
    await shot(page, 'admin-overview', width, scheme);
    // Hash 直达保留移动侧栏行为，等待真实设置字段加载。
    await page.goto(server.base + '/admin#settings');
    await page.waitForSelector('#sso-issuer');
    assert.equal(await page.inputValue('#sso-client-secret'), '');
    assert.ok(!(await page.textContent('#admin-main')).includes('mock-c7-secret'));
    await shot(page, 'admin-settings', width, scheme);
    assert.deepEqual(errors, [], 'browser JS/CSP errors');
    await context.close();
  }
  // 实际浏览器 SSO 登录，形成已验证的 SSO 管理员后再关闭其它方式。
  const bootstrap = await browser.newContext();
  const ssoPage = await bootstrap.newPage();
  await ssoPage.goto(server.base + '/admin');
  await ssoPage.click('[data-action="login-sso"]');
  await ssoPage.waitForSelector('#admin-shell:not([hidden]) .admin-metrics');
  assert.ok(!ssoPage.url().includes('sso_code'));
  const sso = await ssoPage.evaluate(() => {
    const key = Object.keys(localStorage).find(value => value.startsWith('tw.session.'));
    return JSON.parse(localStorage.getItem(key));
  });
  assert.equal(sso.user.source, 'sso'); assert.equal(sso.user.role, 'admin');
  await api('PUT', '/api/admin/settings/login-methods', { password: false, register: false, huawei: false }, sso.access_token);
  await bootstrap.close();
  for (const width of [390, 1280]) for (const scheme of ['light', 'dark']) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error' && /Content Security Policy|Refused to/.test(message.text())) errors.push(message.text()); });
    await page.goto(server.base + '/');
    await page.waitForSelector('#login:not([hidden]) [data-act="sso-login"]');
    assert.equal(await page.locator('#login input[type="password"]').count(), 0);
    assert.equal(await page.locator('#login [data-act="auth-mode"]').count(), 0);
    assert.ok(!(await page.textContent('#login')).includes('华为'));
    await shot(page, 'front-sso-only', width, scheme);
    await page.goto(server.base + '/admin');
    await page.waitForSelector('[data-action="login-sso"]');
    assert.equal(await page.locator('#admin-pw').count(), 0);
    await shot(page, 'admin-sso-only', width, scheme);
    await page.click('[data-action="login-sso"]');
    await page.waitForSelector('#admin-shell:not([hidden]) .admin-metrics');
    assert.ok(!page.url().includes('sso_code'));
    assert.deepEqual(errors, [], 'SSO-only browser errors');
    await context.close();
  }
  assert.equal(login.user.role, 'admin');
  const command = `node ${path.relative(repo, fileURLToPath(import.meta.url)).split(path.sep).join('/')}`;
  fs.writeFileSync(path.join(out, 'visual.md'), '# C7 浏览器回归\n\n命令：`' + command + '`。无头 Edge + 仓库外 Playwright；真实后端与本地 mock IdP。\n\n' + passed.map(label => '- PASS ' + label).join('\n') + '\n\n24 张截图；每页断言无横向溢出，检查 JS/CSP 错误；实际浏览器走通 SSO 登录、fragment 清除和 SSO-only 管理员登录，设置页不回显密钥。\n');
} finally {
  if (browser) await browser.close();
  if (server) await server.stop();
  if (idp) await idp.stop();
}
