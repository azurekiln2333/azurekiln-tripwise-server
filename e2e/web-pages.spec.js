'use strict';

const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { test, expect } = require('@playwright/test');
const account = require('./account');

// 三个页面里其他用例没走到的功能，全部用真实浏览器操作；演示数据只存在各自的浏览器上下文里。
const failures = new WeakMap();
test.beforeEach(({ page }) => {
  const list = [];
  failures.set(page, list);
  page.on('pageerror', (error) => list.push(error.message));
  // 控制台报错包含被 CSP 拦下的脚本、样式和 Vue 的运行时错误。
  page.on('console', (message) => { if (message.type() === 'error') list.push(message.text()); });
});
test.afterEach(async ({ page }) => {
  expect(failures.get(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no horizontal overflow').toBe(true);
});

async function signInDemo(page, url = '/?demo=1') {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.getByLabel('账号', { exact: true }).fill('13800138000');
  await page.getByLabel('密码', { exact: true }).fill('tripwise');
  await page.locator('[data-act="auth-submit"]').click();
  await expect(page.locator('#main .h1')).toBeVisible();
}
async function openTrip(page) {
  await signInDemo(page, '/?demo=1#/trips');
  await page.locator('.trip-card').first().click();
  await expect(page.locator('#trip-panel .timeline')).toBeVisible();
}
/** 删除类按钮要点两次。 */
async function remove(button) {
  await button.click();
  await expect(button).toContainText('确认');
  await button.click();
}

test('trip checklist, budget, booking, journal and member tabs add, tick, delete and survive a reload', async ({ page }) => {
  await openTrip(page);
  const panel = page.locator('#trip-panel');
  const tab = async (name) => {
    await page.locator('#tab-' + name).click();
    await expect(page.locator('#tab-' + name)).toHaveAttribute('aria-selected', 'true');
  };

  await tab('todo');
  await page.locator('[data-act="add-todo"]').click();
  await expect(page.locator('#td-title')).toHaveAttribute('aria-invalid', 'true');
  await page.locator('#td-title').fill('买船票');
  await page.locator('#td-title').press('Enter');
  await expect(panel).toContainText('买船票');
  await expect(page.locator('#td-title')).toHaveValue('');
  const todo = page.getByRole('checkbox', { name: '完成:买船票' });
  await todo.click();
  await expect(todo).toHaveAttribute('aria-checked', 'true');

  await tab('pack');
  await page.locator('#pk-name').fill('折叠伞');
  await page.locator('[data-act="add-pack"]').click();
  await expect(panel).toContainText('折叠伞');

  await tab('budget');
  await page.locator('#exp-title').fill('缆车');
  await page.locator('#exp-amount').fill('88.5');
  await page.locator('[data-act="add-expense"]').click();
  await expect(panel).toContainText('缆车');
  await expect(panel).toContainText('¥88.5');

  await tab('book');
  await page.locator('[data-act="bk-type"][data-type="hotel"]').click();
  await page.locator('#bk-title').fill('湖边民宿');
  await page.locator('#bk-start').fill('2030-01-02T15:00');
  await page.locator('#bk-end').fill('2030-01-01T11:00');
  await page.locator('[data-act="add-booking"]').click();
  await expect(page.locator('#bk-end')).toHaveAttribute('aria-invalid', 'true');
  await page.locator('#bk-end').fill('2030-01-03T11:00');
  await page.locator('[data-act="add-booking"]').click();
  await expect(panel).toContainText('湖边民宿');

  await tab('journal');
  await page.locator('#jn-text').fill('第一天很顺利');
  await page.locator('[data-act="add-journal"]').click();
  await expect(panel).toContainText('第一天很顺利');

  await tab('members');
  await page.locator('#mb-name').fill('小周');
  await page.locator('[data-act="add-member"]').click();
  await expect(panel.locator('.member', { hasText: '小周' })).toBeVisible();

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#trip-panel .timeline')).toBeVisible();
  await tab('todo');
  await expect(page.getByRole('checkbox', { name: '完成:买船票' })).toHaveAttribute('aria-checked', 'true');
  await remove(panel.locator('.li', { hasText: '买船票' }).locator('[data-act="del-todo"]'));
  await expect(panel).not.toContainText('买船票');
  await tab('budget');
  await expect(panel).toContainText('缆车');
});

test('sharing exposes only the chosen content and the share page renders the same snapshot', async ({ page, context }) => {
  await openTrip(page);
  const title = await page.locator('#trip-hero-meta h1').innerText();
  await page.locator('[data-act="share-trip"]').click();
  const dialog = page.locator('#share-dialog');
  await expect(dialog).toBeVisible();
  await expect(page.locator('#share-dates')).toBeFocused();
  await page.locator('#share-preview-toggle').click();
  await expect(page.locator('#share-preview .share-day').first()).toBeVisible();
  const withPlan = await page.locator('#share-link').inputValue();
  await page.locator('#share-plan').click();
  await expect(page.locator('#share-preview')).toContainText('每日安排未公开');
  await page.locator('#share-plan').click();
  await expect(page.locator('#share-link')).toHaveValue(withPlan);
  await page.locator('#share-base').evaluate((input) => { input.closest('details').open = true; });
  await page.locator('#share-base').fill('ftp://invalid');
  await expect(page.locator('#share-message')).toContainText('请填写完整的网页首页地址');
  await expect(page.locator('#share-copy')).toBeDisabled();

  const shared = await context.newPage();
  await shared.goto(withPlan);
  await expect(shared.getByRole('heading', { level: 1, name: title })).toBeVisible();
  await expect(shared.locator('.share-day').first()).toBeVisible();
  await expect(shared.locator('#shared-tools')).toBeVisible();
  await shared.locator('[data-share-day]').last().click();
  await expect(shared.locator('.share-day h2').last()).toBeFocused();
  await shared.evaluate(() => { location.hash = 's=broken'; });
  await expect(shared.getByRole('heading', { name: '分享链接无法打开' })).toBeVisible();
  await expect(shared.locator('#shared-tools')).toBeHidden();
  await shared.close();

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.locator('[data-act="share-trip"]')).toBeFocused();
});

test('destinations can be searched, filtered, favourited and handed to the planner', async ({ page }) => {
  await signInDemo(page, '/?demo=1#/dests');
  const cards = page.locator('.dest-card');
  const total = await cards.count();
  expect(total).toBeGreaterThan(3);
  await page.locator('#dest-q').fill('红叶');
  await expect(cards).not.toHaveCount(total);
  await expect(page.locator('#dest-q')).toBeFocused();
  await page.locator('#dest-q').fill('没有这个地方');
  await page.locator('[data-act="reset-filters"]').click();
  await expect(cards).toHaveCount(total);
  await expect(page.locator('#dest-q')).toHaveValue('');

  await page.locator('[data-act="fav-only"]').click();
  const before = await cards.count();
  await page.locator('[data-act="fav-only"]').click();
  const add = page.locator('.fav-btn[aria-pressed="false"]').first();
  const name = await add.getAttribute('aria-label');
  await add.click();
  await expect(page.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-act="fav-only"]').click();
  await expect(cards).toHaveCount(before + 1);
  await remove(page.locator('[data-act="clear-favs"]'));
  await expect(page.locator('#dest-results')).toContainText('收藏夹还是空的');
  await page.locator('[data-act="reset-filters"]').click();

  await cards.first().locator('.open').click();
  await expect(page.locator('.dest-hero h1')).toBeVisible();
  const place = await page.locator('.dest-hero h1').innerText();
  await page.locator('[data-act="ai-from-dest"]').click();
  await expect(page.locator('#chat-msg')).toBeFocused();
  await expect(page.locator('#chat-msg')).toHaveValue(new RegExp('^' + place));
  await page.goBack();
  await expect(page.locator('.dest-hero h1')).toHaveText(place);
});

test('admin lists keep their filters in the address and create, edit and delete a destination', async ({ page }) => {
  await page.goto('/admin?demo=1');
  await page.locator('#admin-acc').fill('13800138000');
  await page.locator('#admin-pw').fill('tripwise');
  await page.locator('#admin-pw').press('Enter');
  await expect(page.locator('#admin-shell')).toBeVisible();
  const go = async (view) => {
    const link = page.locator(`#admin-nav [data-nav="${view}"]`);
    if (!await link.isVisible()) await page.locator('#admin-menu-toggle').click();
    await link.click();
    await expect(link).toHaveAttribute('aria-current', 'page');
  };
  await go('users');
  await go('destinations');
  await page.locator('[data-action="new"]').click();
  await page.locator('[data-action="save-destination"]').click();
  await expect(page.locator('#admin-form-error')).toContainText('请填写目的地名称');
  await expect(page.locator('#edit-name')).toBeFocused();
  await page.locator('#edit-id').fill('e2e-xiamen');
  await page.locator('#edit-name').fill('端到端厦门');
  await page.locator('#edit-region').fill('福建');
  await page.locator('#edit-summary').fill('海边慢行');
  await page.locator('#edit-plan').fill('鼓浪屿；环岛路');
  await page.locator('[data-action="save-destination"]').click();
  await expect(page.locator('#admin-dialog')).toBeHidden();
  await expect(page.locator('#admin-toast')).toContainText('已保存为草稿');

  await page.locator('#admin-search').fill('端到端');
  const row = page.locator('#admin-records tbody tr');
  await expect(row).toHaveCount(1);
  await expect(page.locator('#admin-search')).toBeFocused();
  await page.locator('#admin-filter').selectOption('draft');
  await expect(page).toHaveURL(/#destinations\?q=.*&filter=draft$/);
  await page.reload();
  await expect(page.locator('#admin-search')).toHaveValue('端到端');
  await expect(row).toHaveCount(1);

  await row.locator('[data-action="details"]').first().click();
  await expect(page.locator('#admin-dialog')).toContainText('鼓浪屿；环岛路');
  await page.locator('#admin-dialog [data-action="edit"]').click();
  await page.locator('#edit-published').check();
  await page.locator('[data-action="save-destination"]').click();
  await expect(page.locator('#admin-records')).toContainText('没有匹配的记录');
  await page.locator('#admin-filter').selectOption('published');
  await row.locator('[data-action="remove"]').click();
  await page.locator('[data-action="confirm-remove"]').click();
  await expect(page.locator('#admin-records')).toContainText('没有匹配的记录');
  await page.goBack();
  await expect(page.locator('#admin-crumb')).toHaveText('用户管理');
});

test('admin settings on the real server test the saved AI provider without touching unsaved inputs', async ({ page }) => {
  await page.goto('/admin#settings');
  await page.locator('#admin-acc').fill(account.account);
  await page.locator('#admin-pw').fill(account.password);
  await page.locator('#admin-login-submit').click();
  await expect(page.locator('#settings-ai')).toBeVisible();
  await page.locator('#sso-issuer').fill('https://unsaved.example.test');
  await page.locator('[data-action="test-ai"]').click();
  await expect(page.locator('#ai-test-result')).toContainText('连接成功');
  await expect(page.locator('#sso-issuer')).toHaveValue('https://unsaved.example.test');
  await page.locator('#ai-timeout').fill('5');
  await page.locator('#ai-timeout').press('Enter');
  await expect(page.locator('#ai-timeout-error')).toContainText('1000–120000');
  await expect(page.locator('#ai-timeout')).toBeFocused();
  await page.locator('#settings-sso [data-action="undo-settings"]').click();
  await expect(page.locator('#sso-issuer')).toHaveValue('');
});

test('the built pages open straight from disk as an offline demo', async ({ page }) => {
  // 本机恰好有服务时 file:// 会连上它，这里显式进入离线演示。
  const file = (name) => pathToFileURL(path.resolve(__dirname, '../web/dist', name)).href + '?demo=1';
  await signInDemo(page, file('index.html'));
  await page.locator('[data-go="trips"]:visible').first().click();
  await expect(page.locator('.trip-card').first()).toBeVisible();
  await page.goto(file('admin.html'));
  // 同一浏览器里的 file:// 页面共用演示会话，这个演示账号是管理员，直接进入后台。
  await expect(page.locator('#admin-shell .admin-metrics')).toBeVisible();
  await page.goto(file('share.html'));
  await expect(page.getByRole('heading', { name: '从一段行程开始分享' })).toBeVisible();
});
