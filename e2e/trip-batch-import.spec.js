'use strict';

const { test, expect } = require('@playwright/test');
const account = require('./account');

// 行程保存必须是单次请求：只允许 1 次 POST /api/trips，不允许逐条 POST /api/trips/:id/activities。
const ACTIVITY_URL = /\/api\/trips\/[^/]+\/activities(\?|$)/;
const CREATE_URL = /\/api\/trips(\?|$)/;

async function login(page, demo) {
  await page.goto(demo ? '/?demo=1' : '/');
  await page.getByLabel('账号', { exact: true }).fill(demo ? '13800138000' : account.account);
  await page.getByLabel('密码', { exact: true }).fill(demo ? 'tripwise' : account.password);
  await page.locator('[data-act="auth-submit"]').click();
  await expect(page.locator('#app')).toBeVisible();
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

/** 记录期间发出的每次 POST /api/trips 与 POST /api/trips/*\/activities（remote 同时监控真实 HTTP 与 TW.post，demo 监控 TW.post）。 */
async function trackTrips(page) {
  const httpCreated = [];
  const httpSingleActivities = [];
  page.on('request', (request) => {
    if (request.method() !== 'POST') return;
    const url = new URL(request.url());
    if (ACTIVITY_URL.test(url.pathname)) httpSingleActivities.push(url.pathname);
    else if (CREATE_URL.test(url.pathname)) httpCreated.push(request);
  });
  await page.evaluate(() => {
    const calls = [];
    window.__twTripPostCalls = calls;
    const original = window.TW.post;
    window.TW.post = (path, body) => {
      calls.push({ path, body: body === undefined ? null : JSON.parse(JSON.stringify(body)) });
      return original(path, body);
    };
  });
  return {
    httpCreated,
    httpSingleActivities,
    async twCalls() {
      return page.evaluate(() => window.__twTripPostCalls || []);
    },
  };
}

const aiPlanCases = [
  { label: 'remote', demo: false },
  { label: 'offline demo', demo: true },
];

for (const { label, demo } of aiPlanCases) {
  test(`${label} AI plan save creates the trip and all activities in exactly one request`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await login(page, demo);
    await page.goto(demo ? '/?demo=1#/ai' : '/#/ai');
    await expect(page.locator('#chat-msg')).toBeVisible();

    await send(page, '京都三天，节奏慢一点');
    await pane(page, 'plan');
    await expect(page.locator('#ai-out .itin-day')).toHaveCount(3);
    const planned = await page.locator('#ai-out .itin-act').count();
    expect(planned).toBeGreaterThan(0);

    const tracker = await trackTrips(page);
    await pane(page, 'plan');
    await page.locator('[data-act="ai-save"]').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.locator('[data-act="tf-save"]').click();
    await expect(page).toHaveURL(/#\/trip\//);
    await expect(page.locator('#trip-panel')).toBeVisible();

    // 详情页必须显示全部安排（跨天切换后逐天核对）。
    const tripId = new URL(page.url()).hash.split('/').at(-1);
    const trip = await page.evaluate(async (id) => (await window.TW.get('/api/trips/' + encodeURIComponent(id))).trip, tripId);
    expect(trip.activities).toHaveLength(planned);

    const twCalls = await tracker.twCalls();
    const twCreates = twCalls.filter((call) => CREATE_URL.test(call.path));
    const twSingleActs = twCalls.filter((call) => ACTIVITY_URL.test(call.path));
    expect(twCreates).toHaveLength(1);
    expect(twSingleActs).toEqual([]);
    const payload = twCreates[0].body;
    expect(Array.isArray(payload.activities)).toBe(true);
    expect(payload.activities).toHaveLength(planned);
    if (!demo) {
      expect(tracker.httpCreated).toHaveLength(1);
      expect(tracker.httpSingleActivities).toEqual([]);
      expect(tracker.httpCreated[0].postDataJSON().activities).toHaveLength(planned);
    }
    const normalize = (list) => list.map(({ dayIndex, title, time, type, note }) => ({
      dayIndex, title, time: time || null, type: type || 'sightseeing', note: note || null,
    }));
    expect(normalize(payload.activities)).toEqual(normalize(trip.activities));

    const days = [...new Set(trip.activities.map((activity) => activity.dayIndex))].sort((a, b) => a - b);
    for (const day of days) {
      await page.locator(`[data-act="day"][data-day="${day}"]`).click();
      for (const activity of trip.activities.filter((item) => item.dayIndex === day)) {
        await expect(page.locator('#trip-panel')).toContainText(activity.title);
      }
    }
    expect(errors).toEqual([]);
  });
}

for (const { label, demo } of aiPlanCases) {
  test(`${label} destination route creates the trip and all activities in exactly one request`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await login(page, demo);
    await page.goto(demo ? '/?demo=1#/dests' : '/#/dests');
    await expect(page.locator('#main')).toBeVisible();
    const firstCard = page.locator('[data-go="dest"][data-id]').first();
    await expect(firstCard).toBeVisible();
    await firstCard.click();
    await expect(page.locator('[data-act="create-from-dest"]')).toBeVisible();

    const tracker = await trackTrips(page);
    await page.locator('[data-act="create-from-dest"]').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.locator('[data-act="tf-save"]').click();
    await expect(page).toHaveURL(/#\/trip\//);
    await expect(page.locator('#trip-panel')).toBeVisible();

    const tripId = new URL(page.url()).hash.split('/').at(-1);
    const trip = await page.evaluate(async (id) => (await window.TW.get('/api/trips/' + encodeURIComponent(id))).trip, tripId);
    expect(trip.activities.length).toBeGreaterThan(0);

    const twCalls = await tracker.twCalls();
    const twCreates = twCalls.filter((call) => CREATE_URL.test(call.path));
    const twSingleActs = twCalls.filter((call) => ACTIVITY_URL.test(call.path));
    expect(twCreates).toHaveLength(1);
    expect(twSingleActs).toEqual([]);
    expect(twCreates[0].body.activities).toHaveLength(trip.activities.length);
    if (!demo) {
      expect(tracker.httpCreated).toHaveLength(1);
      expect(tracker.httpSingleActivities).toEqual([]);
      expect(tracker.httpCreated[0].postDataJSON().activities).toHaveLength(trip.activities.length);
    }

    const days = [...new Set(trip.activities.map((activity) => activity.dayIndex))].sort((a, b) => a - b);
    for (const day of days) {
      await page.locator(`[data-act="day"][data-day="${day}"]`).click();
      for (const activity of trip.activities.filter((item) => item.dayIndex === day)) {
        await expect(page.locator('#trip-panel')).toContainText(activity.title);
      }
    }
    expect(errors).toEqual([]);
  });
}
