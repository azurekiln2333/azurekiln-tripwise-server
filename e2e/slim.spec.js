'use strict';

const { test, expect } = require('@playwright/test');
const account = require('./account');

const clutter = /已连接服务|本地 JWT|运行正常|服务连接正常|已切换到离线演示|已切换数据来源|已恢复登录/;

async function leanPage(page) {
  await expect(page.locator('body')).not.toContainText(clutter);
  await expect(page.locator('#conn-chip, .conn-chip, #conn-card .dot, #me-menu .dot')).toHaveCount(0);
  const viewportWidth = page.viewportSize().width;
  const overflow = await page.evaluate((width) => ({
    width: document.documentElement.scrollWidth,
    elements: [...document.querySelectorAll('body *')].map((element) => {
      const bounds = element.getBoundingClientRect();
      return { tag: element.tagName, id: element.id, cls: element.className, right: bounds.right, width: bounds.width };
    }).filter((bounds) => bounds.right > width + 1 && bounds.width > 0).slice(0, 12),
  }), viewportWidth);
  expect(overflow.width, JSON.stringify(overflow)).toBeLessThanOrEqual(viewportWidth);
}

async function signIn(page, demo = false) {
  await page.goto(demo ? '/?demo=1' : '/');
  await expect(page.getByRole('heading', { name: '欢迎回来' })).toBeVisible();
  await leanPage(page);
  if (!demo) await expect(page.locator('#conn-card')).toHaveCount(0);
  await page.getByLabel('账号', { exact: true }).fill(demo ? '13800138000' : account.account);
  await page.getByLabel('密码', { exact: true }).fill(demo ? 'tripwise' : account.password);
  await page.locator('[data-act="auth-submit"]').click();
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('#main h1')).toContainText(demo ? '林夏' : account.nickname);
  await leanPage(page);
}

for (const demo of [false, true]) {
  test('core pages stay usable without passive status clutter (' + (demo ? 'demo' : 'remote') + ')', async ({ page }, testInfo) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const introspections = [];
    page.on('request', (request) => { if (new URL(request.url()).pathname === '/api/introspect') introspections.push(request.url()); });
    await signIn(page, demo);

    await page.locator('#me-btn').click();
    await expect(page.locator('#me-menu')).toBeVisible();
    await leanPage(page);
    // 等旧按钮被 renderChrome 替换，保证检查的是整个重连动作完成后的 UI。
    const reconnectButton = await page.locator('#me-menu [data-act="reconnect"]').elementHandle();
    await page.locator('#me-menu [data-act="reconnect"]').click();
    await page.waitForFunction((button) => !button.isConnected, reconnectButton);
    await expect(page.locator('#me-menu [data-act="reconnect"]')).toBeEnabled();
    await expect(page.locator('#app')).toBeVisible();
    await leanPage(page);
    await page.locator('#me-menu [data-act="account"]').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.locator('#acct-body')).toContainText(demo ? '13800138000' : account.account);
    await expect(page.locator('#acct-body')).not.toContainText(/认证模式|访问令牌|到期会自动续期/);
    await leanPage(page);
    expect(introspections).toEqual([]);
    await page.locator('#dlg .dlg-foot [data-act="dlg-close"]').click();

    // 手动创建走真实 UI，确保删状态时没有误删功能入口或对话框交互。
    const title = '精简验收 ' + testInfo.project.name + (demo ? ' demo' : ' remote');
    await page.locator('#main .page-head [data-act="new-trip"]').click();
    await page.getByRole('menuitem', { name: /手动创建/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByLabel('行程名称', { exact: true }).fill(title);
    await page.getByLabel('目的地', { exact: true }).fill('京都');
    await page.getByLabel('出发日期', { exact: true }).fill('2035-10-01');
    await page.getByLabel('返回日期', { exact: true }).fill('2035-10-03');
    await page.locator('[data-act="tf-save"]').click();
    await expect(page.locator('#main h1')).toHaveText(title);
    await expect(page.getByRole('tab', { name: '安排', exact: true })).toBeVisible();
    await leanPage(page);
    const tripUrl = page.url();
    await page.locator('.hero-top [data-go="trips"]').click();
    await expect(page.locator('#main h1')).toHaveText('我的行程');
    await expect(page.locator('.trip-card .title').filter({ hasText: title })).toBeVisible();
    await leanPage(page);
    await page.locator('.trip-card').filter({ hasText: title }).click();
    await expect(page).toHaveURL(tripUrl);
    await expect(page.locator('#main h1')).toHaveText(title);
    await leanPage(page);

    await page.goto((demo ? '/?demo=1' : '/') + '#/ai');
    await expect(page.locator('#main h1')).toBeVisible();
    await expect(page.locator('#ai-prompt')).toBeVisible();
    await leanPage(page);

    await page.goto((demo ? '/admin?demo=1' : '/admin') + '#overview');
    await expect(page.locator('#admin-shell')).toBeVisible();
    await expect(page.getByRole('heading', { name: '工作概览', exact: true })).toBeVisible();
    await expect(page.locator('#admin-mode-badge, #admin-side-note, #admin-me .badge')).toHaveCount(0);
    await leanPage(page);
    await page.goto((demo ? '/admin?demo=1' : '/admin') + '#settings');
    await expect(page.getByRole('heading', { name: '接入设置', exact: true })).toBeVisible();
    if (demo) {
      await expect(page.getByRole('heading', { name: '离线演示不支持接入设置' })).toBeVisible();
    } else {
      await expect(page.locator('#settings-login')).toBeVisible();
      await expect(page.locator('#login-password')).toBeChecked();
      await expect(page.locator('#sso-enabled')).not.toBeChecked();
      await expect(page.locator('.admin-settings .badge, .admin-steps .is-done')).toHaveCount(0);
      await expect(page.locator('.admin-settings')).not.toContainText(/配置完成|实际生效|当前不生效/);
      await expect(page.locator('#ai-api-key')).toHaveValue('');
      await expect(page.locator('#ai-api-key')).toHaveAttribute('placeholder', '已保存，留空不修改');
      await page.locator('[data-action="test-ai"]').click();
      await expect(page.locator('#ai-test-result')).toContainText('连接成功');
    }
    await leanPage(page);
    expect(errors).toEqual([]);
  });
}

test('dialog content scrolls without covering the header or footer', async ({ page }) => {
  await signIn(page, true);
  const { width } = page.viewportSize();
  await page.setViewportSize({ width, height: 360 });
  await page.locator('#me-btn').click();
  await page.locator('#me-menu [data-act="account"]').click();
  await expect(page.locator('#acct-body')).toContainText('离线演示（本浏览器）');
  await leanPage(page);
  const dialog = page.locator('#dlg');
  const bounds = () => dialog.evaluate((element) => {
    const head = element.querySelector('.dlg-head').getBoundingClientRect();
    const body = element.querySelector('.dlg-body').getBoundingClientRect();
    const foot = element.querySelector('.dlg-foot').getBoundingClientRect();
    const action = element.querySelector('.dlg-foot button');
    const button = action.getBoundingClientRect();
    const hit = document.elementFromPoint(button.left + button.width / 2, button.top + button.height / 2);
    return {
      separated: head.bottom <= body.top + 1 && body.bottom <= foot.top + 1,
      buttonVisible: button.height >= 44 && button.top >= foot.top && button.bottom <= window.innerHeight,
      receivesEvents: action === hit || action.contains(hit),
      geometry: { head: head.toJSON(), body: body.toJSON(), foot: foot.toJSON(), button: button.toJSON() },
      hit: hit && hit.outerHTML.slice(0, 400),
      viewport: { width: innerWidth, height: innerHeight, scale: visualViewport.scale, offsetTop: visualViewport.offsetTop, scrollY },
    };
  });
  await expect.poll(bounds).toMatchObject({ separated: true, buttonVisible: true, receivesEvents: true });
  const body = dialog.locator('.dlg-body');
  expect(await body.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  await body.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  expect(await body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await expect.poll(bounds).toMatchObject({ separated: true, buttonVisible: true, receivesEvents: true });
  try {
    await dialog.getByRole('button', { name: '好的', exact: true }).click({ timeout: 10000 });
  } catch (error) {
    throw new Error(error.message + '\nDialog hit-test evidence: ' + JSON.stringify(await bounds()));
  }
  await expect(dialog).not.toBeVisible();
});

test('connection failure keeps actionable retry and demo controls', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/api/health', (route) => route.abort('failed'));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '欢迎回来' })).toBeVisible();
  await expect(page.locator('#conn-card')).toContainText('未连接服务');
  await expect(page.locator('[data-act="reconnect-login"]')).toBeVisible();
  await expect(page.locator('[data-act="use-demo"]')).toBeVisible();
  await page.locator('[data-act="reconnect-login"]').click();
  await expect(page.locator('#toast')).toContainText('未连接服务，请稍后重试');
  await leanPage(page);
  await page.locator('[data-act="use-demo"]').click();
  await expect(page.locator('[data-act="leave-demo"]')).toBeVisible();
  await expect(page.locator('#login')).toContainText('演示账号');
  await leanPage(page);
  expect(errors).toEqual([]);
});
