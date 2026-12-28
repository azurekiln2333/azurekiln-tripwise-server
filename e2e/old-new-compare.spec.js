'use strict';

// 一次性对照：用迁移前的网页文件和现在的构建产物走同样的步骤，逐张截图比像素。迁移验收后删除。
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { test, expect } = require('@playwright/test');
const account = require('./account');

const OLD_COMMIT = '58b33509aa80ff7355edadd23d1b10a08058b416';
const repo = path.resolve(__dirname, '..');
let old;
test.beforeAll(() => {
  old = path.join(os.tmpdir(), 'tripwise-old-web');
  if (fs.existsSync(path.join(old, 'web/index.html'))) return;
  const git = (...args) => execFileSync('git', args, { cwd: repo, maxBuffer: 1 << 28 });
  git('fetch', '--depth=1', 'origin', OLD_COMMIT);
  fs.mkdirSync(old, { recursive: true });
  fs.writeFileSync(old + '.tar', git('archive', 'FETCH_HEAD', 'web'));
  execFileSync('tar', ['-xf', old + '.tar', '-C', old]);
});

async function open(browser, use, previous) {
  const context = await browser.newContext(use);
  const page = await context.newPage();
  // 网络字体到达先后会改变文字渲染，两边都用系统字体比较。
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
  await page.clock.setFixedTime(new Date('2026-12-28T10:00:00+08:00'));
  if (previous) {
    await page.route((url) => url.port === '17652' && !url.pathname.startsWith('/api/'), (route) => {
      const { pathname } = new URL(route.request().url());
      const alias = { '/': '/index.html', '/admin': '/admin.html', '/share': '/share.html' }[pathname] || pathname;
      return route.fulfill({ path: path.join(old, 'web', alias) });
    });
  }
  return page;
}
const settle = async (page) => {
  await page.waitForLoadState('networkidle');
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready.then(() => {}));
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))));
};

async function run(browser, testInfo, scenes) {
  const { viewport, colorScheme, isMobile, hasTouch, locale, baseURL } = testInfo.project.use;
  const pages = await Promise.all([true, false].map((previous) => open(browser, { viewport, colorScheme, isMobile, hasTouch, locale, baseURL }, previous)));
  const differences = [];
  const canvas = await (await browser.newContext()).newPage();
  for (const [name, step] of scenes) {
    const shots = [];
    for (const page of pages) {
      await step(page);
      await settle(page);
      shots.push(await page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide' }));
    }
    // 确认比的确实是旧页面和新页面。
    for (const [index, page] of pages.entries()) await expect(page.locator('#root')).toHaveCount(index);
    let result = 'identical';
    if (!shots[0].equals(shots[1])) {
      const diff = await canvas.evaluate(async (sources) => {
        const [a, b] = await Promise.all(sources.map(async (source) => {
          const image = new Image();
          image.src = 'data:image/png;base64,' + source;
          await image.decode();
          const context = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d');
          context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, image.width, image.height);
        }));
        if (a.width !== b.width || a.height !== b.height) return { size: [a.width, a.height, b.width, b.height] };
        const found = { count: 0, max: 0, box: [1e9, 1e9, 0, 0] };
        for (let i = 0; i < a.data.length; i += 4) {
          const delta = Math.max(...[0, 1, 2].map((k) => Math.abs(a.data[i + k] - b.data[i + k])));
          if (!delta) continue;
          const x = (i / 4) % a.width;
          const y = Math.floor(i / 4 / a.width);
          found.count += 1;
          found.max = Math.max(found.max, delta);
          found.box = [Math.min(found.box[0], x), Math.min(found.box[1], y), Math.max(found.box[2], x), Math.max(found.box[3], y)];
        }
        return found;
      }, shots.map((shot) => shot.toString('base64')));
      result = diff.size || diff.count ? JSON.stringify(diff) : 'identical pixels';
      // 圆角和图标边缘的抗锯齿每次渲染可能差一两级颜色，肉眼看不出，只打印不算失败。
      if (diff.size || diff.max > 8) differences.push(name + ': ' + result);
    }
    console.log(`compare ${testInfo.project.name} ${name}: ${result}`);
  }
  await Promise.all([...pages, canvas].map((page) => page.context().close()));
  expect.soft(differences).toEqual([]);
}
const click = (selector) => (page) => page.locator(selector).first().click();
const go = (hash) => async (page) => { await page.evaluate((h) => { location.hash = h; }, hash); await page.waitForTimeout(700); };
const closeDialog = (page) => page.keyboard.press('Escape');

test('user pages look the same as before the vue migration', async ({ browser }, testInfo) => {
  test.setTimeout(180000);
  let link;
  await run(browser, testInfo, [
    ['login', (page) => page.goto('/?demo=1')],
    ['login-error', async (page) => { await page.locator('#lf-pw').fill(''); await page.locator('[data-act="auth-submit"]').click(); }],
    ['home', async (page) => { await page.locator('#lf-acc').fill('13800138000'); await page.locator('#lf-pw').fill('tripwise'); await page.locator('[data-act="auth-submit"]').click(); await page.locator('#main .h1').waitFor(); await page.waitForTimeout(3200); }],
    ['account-menu', click('#me-btn')],
    ['trips', go('#/trips')],
    ['trip-plan', async (page) => { await page.locator('.trip-card').first().click(); await page.locator('.timeline').waitFor(); await page.waitForTimeout(700); }],
    ['trip-transport-form', click('[data-act="act-type"][data-type="transport"]')],
    ['trip-form-errors', async (page) => { await page.locator('[data-act="act-type"][data-type="sightseeing"]').click(); await page.locator('#act-tk-price').fill('-1'); await page.locator('[data-act="add-activity"]').click(); await page.waitForTimeout(300); }],
    ['trip-edit-dialog', click('[data-act="edit-activity"]')],
    ['trip-todo', async (page) => { await closeDialog(page); await page.locator('#tab-todo').click(); }],
    ['trip-pack', click('#tab-pack')], ['trip-budget', click('#tab-budget')], ['trip-book', click('#tab-book')], ['trip-journal', click('#tab-journal')], ['trip-members', click('#tab-members')],
    ['trip-share-dialog', async (page) => { await page.locator('[data-act="share-trip"]').click(); await page.locator('#share-preview-toggle').click(); link = await page.locator('#share-link').inputValue(); }],
    ['trip-form-dialog', async (page) => { await closeDialog(page); await page.locator('[data-act="edit-trip"]').click(); }],
    ['dests', async (page) => { await closeDialog(page); await go('#/dests')(page); }],
    ['dests-empty', (page) => page.locator('#dest-q').fill('没有')],
    ['dest', go('#/dest/kyoto')],
    ['ai', go('#/ai')],
    ['ai-plan', async (page) => { await page.locator('#chat-msg').fill('京都三天'); await page.locator('[data-act="chat-send"]').click(); await expect(page.locator('.chat-assistant')).toHaveCount(1); await page.waitForTimeout(800); }],
    ['ai-pane-plan', async (page) => { const plan = page.locator('[data-act="ai-pane"][data-pane="plan"]'); if (await plan.isVisible()) await plan.click(); }],
    ['ai-edit', click('[data-act="ai-edit"]')],
    ['share-page', (page) => page.goto(link.replace('#', '?x=1#'))],
    ['share-broken', async (page) => { await page.goto('/share?x=2#s=broken'); }],
  ]);
});

test('admin pages look the same as before the vue migration', async ({ browser }, testInfo) => {
  test.setTimeout(120000);
  const nav = (view) => async (page) => {
    await closeDialog(page);
    const link = page.locator(`#admin-nav [data-nav="${view}"]`);
    if (!await link.isVisible()) await page.locator('#admin-menu-toggle').click();
    await link.click();
    await page.waitForTimeout(500);
  };
  const signIn = (name, password) => async (page) => { await page.locator('#admin-acc').fill(name); await page.locator('#admin-pw').fill(password); await page.locator('#admin-login-submit').click(); await page.locator('#admin-shell .admin-metrics').waitFor(); };
  await run(browser, testInfo, [
    ['admin-login', (page) => page.goto('/admin?demo=1')],
    ['admin-overview', signIn('13800138000', 'tripwise')],
    ['admin-users', nav('users')], ['admin-user-editor', click('[data-action="edit"]')],
    ['admin-trips', nav('trips')], ['admin-trip-details', click('[data-action="details"]')],
    ['admin-destinations', nav('destinations')], ['admin-destination-editor', async (page) => { await page.locator('[data-action="new"]').click(); await page.locator('[data-action="save-destination"]').click(); }],
    ['admin-settings-demo', nav('settings')],
  ]);
  await run(browser, testInfo, [
    ['admin-login-remote', (page) => page.goto('/admin')],
    ['admin-settings', async (page) => { await signIn(account.account, account.password)(page); await nav('settings')(page); await expect(page.locator('#settings-sso-guide')).toContainText('还没有管理员'); }],
    ['admin-settings-errors', async (page) => { await page.locator('#sso-enabled').check(); await page.locator('[data-action="save-sso"]').click(); await page.locator('#ai-timeout').fill('5'); await page.locator('[data-action="save-ai"]').click(); }],
  ]);
});
