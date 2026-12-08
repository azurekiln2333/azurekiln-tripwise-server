'use strict';

const { test, expect } = require('@playwright/test');
const account = require('./account');

async function login(page, demo = false) {
  await page.goto(demo ? '/?demo=1' : '/');
  await page.getByLabel('账号', { exact: true }).fill(demo ? '13800138000' : account.account);
  await page.getByLabel('密码', { exact: true }).fill(demo ? 'tripwise' : account.password);
  await page.locator('[data-act="auth-submit"]').click();
  await expect(page.locator('#app')).toBeVisible();
  // G 线验证 AI 路由；共享创建菜单的滚动/关闭竞态归 E 线，避免它遮住本用例的真实断言。
  await page.goto(demo ? '/?demo=1#/ai' : '/#/ai');
  await expect(page.locator('#chat-msg')).toBeVisible();
}

async function send(page, message) {
  await page.getByLabel('旅行想法或修改要求').fill(message);
  await page.locator('[data-act="chat-send"]').click();
  await expect(page.locator('[data-act="chat-send"]')).toBeEnabled();
}

async function pane(page, which) {
  const toggle = page.locator('[data-act="ai-pane"][data-pane="' + which + '"]');
  if (await toggle.isVisible()) await toggle.click();
}

async function save(page) {
  await pane(page, 'plan');
  await page.locator('[data-act="ai-save"]').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.locator('[data-act="tf-save"]').click();
  await expect(page).toHaveURL(/#\/trip\//);
  await expect(page.locator('#trip-panel')).toBeVisible();
}

for (const demo of [false, true]) {
  test((demo ? 'offline demo' : 'remote') + ' generates, revises twice and saves the current plan', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await login(page, demo);
    await send(page, '京都三天，节奏慢一点');
    await pane(page, 'plan');
    await expect(page.locator('#ai-out .itin-day')).toHaveCount(3);
    await pane(page, 'chat');
    await send(page, '第二天改成去博物馆');
    await pane(page, 'plan');
    await expect(page.locator('#ai-out .itin-day').nth(1)).toContainText('博物馆');
    await pane(page, 'chat');
    await send(page, '第一天改成去咖啡馆');
    await pane(page, 'plan');
    await expect(page.locator('#ai-out .itin-day').nth(0)).toContainText('咖啡馆');
    await expect(page.locator('#ai-out .itin-day').nth(1)).toContainText('博物馆');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await save(page);
    await expect(page.locator('#trip-panel')).toContainText('咖啡馆');
    await page.locator('[data-act="day"][data-day="1"]').click();
    await expect(page.locator('#trip-panel')).toContainText('博物馆');
    expect(errors).toEqual([]);
  });
}

for (const fixture of [
  { label: 'nine daily activities', name: '九项演示城', dailyPlan: [Array.from({ length: 9 }, (_, index) => '目录景点' + index), ['次日景点']], firstDayCount: 8 },
  { label: 'long catalogue text', name: '长文演示城', summary: '介'.repeat(1001), tags: ['慢'.repeat(120), '游'.repeat(120)],
    bestSeason: '季'.repeat(301), highlights: ['亮'.repeat(121)], dailyPlan: [['景'.repeat(121)]], firstDayCount: 1 },
]) {
  test('offline demo bounds ' + fixture.label + ' before continued chat, manual editing and save', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await login(page, true);
    const catalogue = { id: 'bounded-demo', region: '测试地区', summary: '目录介绍', suggestedDays: 2,
      tags: [], bestSeason: '', highlights: [], published: true, ...fixture };
    delete catalogue.label;
    delete catalogue.firstDayCount;
    const stored = await page.evaluate((destination) => {
      window.TW.demoAdmin.saveDestination(destination);
      return window.TW.demoAdmin.snapshot().destinations.find((entry) => entry.id === destination.id);
    }, catalogue);
    expect(stored.dailyPlan).toEqual(catalogue.dailyPlan);
    expect(stored.summary).toBe(catalogue.summary);
    await send(page, fixture.name);
    await expect(page.locator('#chat-log .chat-assistant')).toHaveCount(1);
    await expect(page.locator('#chat-log .chat-error')).toHaveCount(0);
    await pane(page, 'plan');
    await expect(page.locator('#ai-out .itin-day')).toHaveCount(2);
    await expect(page.locator('#ai-out .itin-day').first().locator('.itin-act')).toHaveCount(fixture.firstDayCount);
    expect((await page.locator('#ai-out .itin-head h2').innerText()).length).toBeLessThanOrEqual(120);
    expect((await page.locator('#ai-out .itin-head p').innerText()).length).toBeLessThanOrEqual(1000);
    for (const text of await page.locator('#ai-out .itin-act b').allTextContents()) expect(text.length).toBeLessThanOrEqual(120);
    for (const text of await page.locator('#ai-out .itin-act p').allTextContents()) expect(text.length).toBeLessThanOrEqual(300);
    await page.locator('[data-act="ai-edit"]').click();
    await page.locator('#ar-0-0-title').fill('手动保留的目录活动');
    await page.locator('[data-act="ai-edit"]').click();
    await pane(page, 'chat');
    await send(page, '第二天改成去博物馆');
    await expect(page.locator('#chat-log .chat-assistant')).toHaveCount(2);
    await expect(page.locator('#chat-log .chat-error')).toHaveCount(0);
    await pane(page, 'plan');
    await expect(page.locator('#ai-out .itin-day').first()).toContainText('手动保留的目录活动');
    await expect(page.locator('#ai-out .itin-day').nth(1)).toContainText('博物馆');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await save(page);
    await expect(page.locator('#trip-panel')).toContainText('手动保留的目录活动');
    await page.locator('[data-act="day"][data-day="1"]').click();
    await expect(page.locator('#trip-panel')).toContainText('博物馆');
    const trip = await page.evaluate(async () => (await window.TW.get('/api/trips/' + location.hash.split('/').at(-1))).trip);
    expect(trip.activities.length).toBeGreaterThanOrEqual(2);
    expect(trip.activities.length).toBeLessThanOrEqual(60);
    for (const activity of trip.activities) {
      expect(activity.title.length).toBeLessThanOrEqual(120);
      if (activity.note !== null) expect(activity.note.length).toBeLessThanOrEqual(300);
    }
    expect(errors).toEqual([]);
  });
}

test('offline demo accepts a published empty day from the normal admin form through chat, edit and save', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/admin?demo=1#destinations');
  await page.getByLabel('账号', { exact: true }).fill('13800138000');
  await page.getByLabel('密码', { exact: true }).fill('tripwise');
  await page.locator('[data-action="login-submit"]').click();
  await expect(page.locator('#admin-shell')).toBeVisible();
  await page.locator('[data-action="new"][data-kind="destinations"]').click();
  await expect(page.locator('#admin-dialog')).toBeVisible();
  await page.locator('#edit-id').fill('empty-day-form');
  await page.locator('#edit-name').fill('空日表单城');
  await page.locator('#edit-region').fill('测试地区');
  await page.locator('#edit-summary').fill('普通表单保存的合法空日目录。');
  await page.locator('#edit-days').fill('2');
  await page.locator('#edit-plan').fill('；\n次日景点');
  await page.locator('#edit-published').check();
  await page.locator('[data-action="save-destination"]').click();
  await expect(page.locator('#admin-dialog')).not.toBeVisible();
  await expect(page.locator('#admin-records')).toContainText('空日表单城');
  const before = await page.evaluate(() => window.TW.demoAdmin.snapshot().destinations.find((entry) => entry.id === 'empty-day-form'));
  expect(before.published).toBe(true);
  expect(before.dailyPlan).toEqual([[], ['次日景点']]);

  await page.goto('/?demo=1#/ai');
  await expect(page.locator('#chat-msg')).toBeVisible();
  const legacy = await page.evaluate(async () => (await window.TW.post('/api/ai/itinerary', { prompt: '空日表单城', locale: 'zh-CN' })).itinerary);
  expect(legacy.days.map((day) => day.dayIndex)).toEqual([0, 1]);
  expect(legacy.days[0].activities).toEqual([]);
  expect(legacy.days[1].activities.map((activity) => activity.title)).toEqual(['次日景点']);
  await send(page, '空日表单城');
  await expect(page.locator('#chat-log .chat-assistant')).toHaveCount(1);
  await expect(page.locator('#chat-log .chat-error')).toHaveCount(0);
  await pane(page, 'plan');
  await expect(page.locator('#ai-out .itin-day')).toHaveCount(2);
  await expect(page.locator('#ai-out .itin-day').first().locator('.itin-act')).toHaveCount(1);
  await expect(page.locator('#ai-out .itin-day').first()).toContainText('自由活动');
  await expect(page.locator('#ai-out .itin-day').nth(1)).toContainText('次日景点');
  await page.locator('[data-act="ai-edit"]').click();
  await page.locator('#ar-1-0-title').fill('手动保留的次日景点');
  await page.locator('[data-act="ai-edit"]').click();
  await pane(page, 'chat');
  await send(page, '第一天改成去咖啡馆');
  await expect(page.locator('#chat-log .chat-assistant')).toHaveCount(2);
  await expect(page.locator('#chat-log .chat-error')).toHaveCount(0);
  await pane(page, 'plan');
  await expect(page.locator('#ai-out .itin-day').first()).toContainText('咖啡馆');
  await expect(page.locator('#ai-out .itin-day').nth(1)).toContainText('手动保留的次日景点');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await save(page);
  await expect(page.locator('#trip-panel')).toContainText('咖啡馆');
  await page.locator('[data-act="day"][data-day="1"]').click();
  await expect(page.locator('#trip-panel')).toContainText('手动保留的次日景点');
  const saved = await page.evaluate(async () => ({
    trip: (await window.TW.get('/api/trips/' + location.hash.split('/').at(-1))).trip,
    catalogue: window.TW.demoAdmin.snapshot().destinations.find((entry) => entry.id === 'empty-day-form'),
    legacy: (await window.TW.post('/api/ai/itinerary', { prompt: '空日表单城', locale: 'zh-CN' })).itinerary,
  }));
  expect(saved.trip.activities.map((activity) => activity.dayIndex)).toEqual([0, 1]);
  expect(saved.trip.activities[0].title).toContain('咖啡馆');
  expect(saved.trip.activities[1].title).toBe('手动保留的次日景点');
  expect(saved.catalogue).toEqual(before);
  expect(saved.legacy).toEqual(legacy);
  expect(errors).toEqual([]);
});

test('upstream errors and malformed plans keep the last valid plan and allow retry', async ({ page }) => {
  await login(page);
  await send(page, '京都三天');
  await pane(page, 'plan');
  const before = await page.locator('#ai-out .itin-days').innerText();
  for (const message of ['模拟上游错误', '模拟无效方案']) {
    await pane(page, 'chat');
    await send(page, message);
    await expect(page.locator('#chat-log .chat-error').last()).toContainText('AI');
    await pane(page, 'plan');
    await expect(page.locator('#ai-out .itin-days')).toHaveText(before, { useInnerText: true });
  }
  await pane(page, 'chat');
  await send(page, '第二天改成去博物馆');
  await pane(page, 'plan');
  await expect(page.locator('#ai-out .itin-day').nth(1)).toContainText('博物馆');
});

test('generated plans still support manual editing and saving', async ({ page }) => {
  await login(page);
  await send(page, '京都三天');
  await pane(page, 'plan');
  await page.locator('[data-act="ai-edit"]').click();
  await page.getByLabel('行程介绍', { exact: true }).fill('');
  await page.locator('[data-act="ai-edit"]').click();
  await expect(page.getByLabel('行程介绍', { exact: true })).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('行程介绍', { exact: true }).fill('手动修改的合法介绍');
  await page.locator('#ar-0-0-title').fill('手动修改后的活动');
  await page.locator('[data-act="ai-edit"]').click();
  await expect(page.locator('#ai-out')).toContainText('手动修改后的活动');
  await save(page);
  await expect(page.locator('#trip-panel')).toContainText('手动修改后的活动');
});

test('Enter keeps the composer focused for the next turn without replaying old bubble animations', async ({ page }) => {
  await login(page);
  const input = page.getByLabel('旅行想法或修改要求');
  await input.fill('京都三天');
  await input.press('Enter');
  await expect(page.locator('#chat-log .chat-assistant')).toHaveCount(1);
  await expect(input).toBeFocused();
  // 第二轮只用键盘，不通过 fill() 重新获取焦点。
  await page.keyboard.type('第二天改成去博物馆');
  await page.keyboard.press('Enter');
  await expect(page.locator('#chat-log .chat-assistant')).toHaveCount(2);
  await expect(input).toBeFocused();
  await expect(page.locator('#chat-log .chat-fresh')).toHaveCount(0);
  await pane(page, 'plan');
  await expect(page.locator('#ai-out .itin-day').nth(1)).toContainText('博物馆');
  await pane(page, 'chat');
  await expect(page.locator('#chat-log .chat-fresh')).toHaveCount(0);
});

test('re-login to the same account clears an abandoned editor and late network failure', async ({ page }) => {
  await login(page);
  await send(page, '京都三天');
  await pane(page, 'plan');
  await page.locator('[data-act="ai-edit"]').click();
  await page.evaluate(() => document.querySelector('#me-btn').click());
  await page.locator('[data-act="logout"]').click();
  await page.getByLabel('账号', { exact: true }).fill(account.account);
  await page.getByLabel('密码', { exact: true }).fill(account.password);
  await page.locator('[data-act="auth-submit"]').click();
  await expect(page.locator('#chat-msg')).toBeEnabled();
  await expect(page.locator('#ai-out .itin-day')).toHaveCount(0);

  let release;
  let observed;
  const started = new Promise((resolve) => { observed = resolve; });
  const gate = new Promise((resolve) => { release = resolve; });
  await page.route('**/api/ai/plan-chat', async (route) => { observed(); await gate; await route.abort('failed'); });
  await page.locator('#chat-msg').fill('旧会话的请求');
  await page.locator('[data-act="chat-send"]').click();
  await started;
  await page.evaluate(() => document.querySelector('#me-btn').click());
  await page.locator('[data-act="logout"]').click();
  await page.getByLabel('账号', { exact: true }).fill(account.account);
  await page.getByLabel('密码', { exact: true }).fill(account.password);
  await page.locator('[data-act="auth-submit"]').click();
  await expect(page.locator('#chat-msg')).toBeEnabled();
  release();
  await expect(page.locator('#chat-log .chat-error')).toHaveCount(0);
  await expect(page.locator('#chat-log')).not.toContainText('旧会话');
});

test('legacy AI generation and text chat APIs keep their response shapes', async ({ page }) => {
  await login(page);
  const result = await page.evaluate(async () => ({
    plan: await window.TW.post('/api/ai/itinerary', { prompt: '京都三天', locale: 'zh-CN' }),
    chat: await window.TW.post('/api/ai/chat', { message: '旅行建议', locale: 'zh-CN' }),
  }));
  expect(result.plan.itinerary.days).toHaveLength(3);
  expect(result.plan.model).toBe('e2e-model');
  expect(result.chat.reply).toBeTruthy();
  expect(Object.keys(result.chat).sort()).toEqual(['model', 'reply']);
});
