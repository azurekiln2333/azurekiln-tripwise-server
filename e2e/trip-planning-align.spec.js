'use strict';

const { test, expect } = require('@playwright/test');
const account = require('./account');

async function login(page, demo) {
  await page.goto(demo ? '/?demo=1' : '/');
  await page.getByLabel('账号', { exact: true }).fill(demo ? '13800138000' : account.account);
  await page.getByLabel('密码', { exact: true }).fill(demo ? 'tripwise' : account.password);
  await page.locator('[data-act="auth-submit"]').click();
  await expect(page.locator('#app')).toBeVisible();
}

async function assertNoHorizontalOverflow(page) {
  const viewport = page.viewportSize();
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(viewport.width);
}

const cases = [
  { label: 'remote', demo: false },
  { label: 'offline demo', demo: true },
];

for (const { label, demo } of cases) {
  test(`${label} trip planning aligns with app node types, cross-day transport, reorder, edit, swap and conflict hints`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await login(page, demo);
    await expect(page.locator('#main')).not.toHaveAttribute('aria-busy', 'true');

    // 1. 手动创建带同行成员的 3 天行程（防演示模式 focus 刷新关闭弹出菜单）。
    await expect(async () => {
      if (!(await page.locator('[data-act="manual-trip"]').isVisible())) {
        await page.locator('[data-act="new-trip"]').first().click();
      }
      await expect(page.locator('[data-act="manual-trip"]')).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 10000 });
    await page.locator('[data-act="manual-trip"]').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.locator('#tf-title').fill('沪杭对齐行程');
    await page.locator('#tf-dest').fill('上海');
    await page.locator('#tf-start').fill('2026-08-01');
    await page.locator('#tf-end').fill('2026-08-03');
    await page.locator('#tf-members').fill('林夏、阿哲');
    await page.locator('[data-act="tf-save"]').click();

    await expect(page).toHaveURL(/#\/trip\//);
    await expect(page.locator('#trip-panel')).toBeVisible();

    const tripId = new URL(page.url()).hash.split('/').at(-1);
    const createdTrip = await page.evaluate(async (id) => (await window.TW.get('/api/trips/' + encodeURIComponent(id))).trip, tripId);
    expect(createdTrip.members).toEqual(['林夏', '阿哲']);

    // 2. 校验 7 种节点类型按钮存在，添加「地点（出发点 / 高铁站）」。
    await expect(page.locator('[data-act="act-type"]')).toHaveCount(7);
    await page.locator('[data-act="act-type"][data-type="location"]').click();
    await page.locator('#act-title').fill('杭州东站');
    await page.locator('#act-loc-tag').selectOption('highSpeedRail');
    await page.locator('#act-address').fill('杭州市上城区全福桥路');
    await page.locator('#act-time').fill('08:00');
    await page.locator('[data-act="add-activity"]').click();

    await expect(page.locator('.tl-item', { hasText: '杭州东站' })).toContainText('高铁站');
    await expect(page.locator('.tl-item', { hasText: '杭州东站' })).toContainText('杭州市上城区全福桥路');

    // 3. 添加跨天「交通」，确认已保存地点写入 #dl-trip-places，且 <60m 重叠弹出非阻塞提醒。
    await page.locator('[data-act="act-type"][data-type="transport"]').click();
    const placeOptions = await page.locator('#dl-trip-places option').evaluateAll((els) => els.map((e) => e.value));
    expect(placeOptions).toContain('杭州东站');
    await page.locator('#act-title').fill('高铁');
    await page.locator('#act-from').fill('杭州东站');
    await page.locator('#act-to').fill('上海虹桥站');
    await page.locator('#act-vehicle').fill('G103');
    await page.locator('#act-dep-date').fill('2026-08-01');
    await page.locator('#act-dep-time').fill('08:30');
    await page.locator('#act-arr-date').fill('2026-08-02');
    await page.locator('#act-arr-time').fill('10:15');
    await page.locator('[data-act="add-activity"]').click();

    await expect(page.locator('.tl-item', { hasText: 'G103' })).toContainText('上海虹桥站');
    await expect(page.locator('.conflict-banner')).toBeVisible();
    await expect(page.locator('.conflict-banner')).toContainText('杭州东站');

    // 4. 添加「住宿（含入住/退房时间）」。
    await page.locator('[data-act="act-type"][data-type="hotel"]').click();
    await page.locator('#act-title').fill('外滩华尔道夫');
    await page.locator('#act-address').fill('中山东一路 2 号');
    await page.locator('#act-checkin').fill('15:00');
    await page.locator('#act-checkout').fill('12:00');
    await page.locator('[data-act="add-activity"]').click();

    const hotelItem = page.locator('.tl-item', { hasText: '外滩华尔道夫' });
    await expect(hotelItem).toContainText('入住 15:00');
    await expect(hotelItem).toContainText('退房 12:00');

    // 5. 添加「景点（含门票价格与提前预约天数）」。
    await page.locator('[data-act="act-type"][data-type="sightseeing"]').click();
    await page.locator('#act-title').fill('豫园');
    await page.locator('#act-time').fill('16:00');
    await page.locator('#act-tk-price').fill('40');
    await page.locator('#act-tk-req').check();
    await page.locator('#act-tk-days').fill('3');
    await page.locator('[data-act="add-activity"]').click();

    const spotItem = page.locator('.tl-item', { hasText: '豫园' });
    await expect(spotItem).toBeVisible();
    await spotItem.locator('details.ticket-box summary').click();
    await expect(spotItem.locator('details.ticket-box')).toContainText('CNY 40');
    await expect(spotItem.locator('details.ticket-box')).toContainText('需提前 3 天预约');

    // 6. 上移「豫园」并刷新页面，验证自定义顺序已持久化。
    const beforeTitles = await page.locator('.timeline .tl-item .item-title').allTextContents();
    const spotIndexBefore = beforeTitles.indexOf('豫园');
    expect(spotIndexBefore).toBeGreaterThan(0);

    if (demo) {
      await spotItem.locator('[data-act="move-act-up"]').click();
    } else {
      await Promise.all([
        page.waitForResponse((res) => res.url().includes('/days/0/order') && res.request().method() === 'PUT' && res.status() === 200),
        spotItem.locator('[data-act="move-act-up"]').click(),
      ]);
    }
    await expect.poll(async () => {
      const titles = await page.locator('.timeline .tl-item .item-title').allTextContents();
      return titles.indexOf('豫园');
    }).toBe(spotIndexBefore - 1);

    // 等持久化落盘（demo 与 remote 统一确认后端顺序已写入）后再刷新。
    await expect.poll(async () => page.evaluate(async (id) => {
      const t = (await window.TW.get('/api/trips/' + encodeURIComponent(id))).trip;
      return Boolean(t.dayActivityOrder && Array.isArray(t.dayActivityOrder['0']) && t.dayActivityOrder['0'].length >= 4);
    }, tripId)).toBe(true);

    const expectedOrder = await page.locator('.timeline .tl-item .item-title').allTextContents();
    await page.reload();
    await expect(page.locator('#trip-panel')).toBeVisible();
    await expect.poll(() => page.locator('.timeline .tl-item .item-title').allTextContents()).toEqual(expectedOrder);

    // 7. 切到第 2 天，验证跨天交通「G103」以联动卡片展示。
    await page.locator('.day-chip[data-act="day"][data-day="1"]').click();
    const linked = page.locator('.tl-item.is-linked', { hasText: 'G103' });
    await expect(linked).toBeVisible();
    await expect(linked).toContainText('来自第 1 天');

    // 8. 回到第 1 天，编辑「豫园」改名并移动到第 3 天。
    await page.locator('.day-chip[data-act="day"][data-day="0"]').click();
    await page.locator('.tl-item', { hasText: '豫园' }).locator('[data-act="edit-activity"]').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.locator('#ea-title').fill('豫园夜游');
    await page.locator('#ea-day').selectOption('2');
    await page.locator('[data-act="ea-save"]').click();
    await expect(page.getByRole('dialog')).toBeHidden();

    await page.locator('.day-chip[data-act="day"][data-day="2"]').click();
    await expect(page.locator('.tl-item', { hasText: '豫园夜游' })).toBeVisible();

    // 9. 将第 3 天与第 1 天交换，验证切回第 1 天后能看到「豫园夜游」。
    await page.locator('#day-swap-target').selectOption('0');
    await page.locator('[data-act="swap-day"]').click();
    await expect(page.locator('.day-chip[data-act="day"][data-day="0"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.tl-item', { hasText: '豫园夜游' })).toBeVisible();

    await assertNoHorizontalOverflow(page);
    expect(errors).toEqual([]);
  });
}
