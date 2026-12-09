'use strict';

const { test, expect } = require('@playwright/test');

test('demo admin account rename expires the member session and keeps the admin signed in', async ({ page, context }, testInfo) => {
  const account = 'demo-member@example.test';
  const renamed = 'demo-renamed@example.test';
  const password = 'demo-session-password';
  const nickname = '演示会话成员';
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const member = await context.newPage();
  member.on('pageerror', (error) => errors.push(error.message));
  // 两个页面先停在登录表单；真实登录分别建立各自内存会话，共用浏览器 demo 数据。
  await member.goto('/?demo=1');
  await expect(member.getByRole('heading', { name: '欢迎回来', exact: true })).toBeVisible();
  await page.goto('/admin?demo=1');
  await page.getByLabel('账号', { exact: true }).fill('13800138000');
  await page.getByLabel('密码', { exact: true }).fill('tripwise');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.getByRole('heading', { name: '工作概览', exact: true })).toBeVisible();
  const adminId = await page.evaluate(() => window.TW.session().user.id);
  if (testInfo.project.use.viewport.width === 390) {
    await page.getByRole('button', { name: '展开管理导航' }).click();
  }
  await page.getByRole('navigation', { name: '管理导航' }).getByRole('button', { name: '用户管理', exact: true }).click();
  await page.getByRole('button', { name: '添加用户', exact: true }).click();
  const create = page.getByRole('dialog', { name: '添加用户', exact: true });
  await create.getByLabel(/^昵称/).fill(nickname);
  await create.getByLabel(/^账号/).fill(account);
  await create.getByLabel(/^初始密码/).fill(password);
  await create.getByRole('button', { name: '保存', exact: true }).click();
  await expect(create).toBeHidden();
  await expect(page.getByRole('button', { name: nickname, exact: true })).toBeVisible();

  await member.bringToFront();
  await member.getByLabel('账号', { exact: true }).fill(account);
  await member.getByLabel('密码', { exact: true }).fill(password);
  await member.locator('[data-act="auth-submit"]').click();
  await expect(member.locator('#app')).toBeVisible();
  await expect(member.getByRole('heading', { name: new RegExp(nickname) })).toBeVisible();
  const old = await member.evaluate(() => window.TW.session());

  await page.bringToFront();
  await page.evaluate((session) => {
    const dialog = document.querySelector('#admin-dialog');
    const timeline = [];
    window.demoRenameTimeline = timeline;
    const record = (kind, event) => {
      const stored = JSON.parse(localStorage.getItem('tw.demo.db.v1'));
      const user = stored.users.find((item) => item.id === session.user.id);
      const target = event && event.target;
      const save = dialog.querySelector('[data-action="save-user"]');
      const bounds = save && save.getBoundingClientRect();
      timeline.push({
        kind, at: Math.round(performance.now()), target: target && target.tagName,
        targetId: target && target.id, focusedId: document.activeElement?.id,
        action: target && target.closest('[data-action]')?.dataset.action,
        dialogTarget: target === dialog, open: dialog.open,
        title: dialog.querySelector('h2')?.textContent,
        accountInput: dialog.querySelector('#edit-account')?.value,
        nicknameInput: dialog.querySelector('#edit-nickname')?.value,
        account: user && user.account,
        oldAccessPresent: Boolean(stored.tokens[session.access_token]),
        oldRefreshPresent: Boolean(stored.tokens[session.refresh_token]),
        latestEvent: stored.adminEvents[0]?.label,
        pointer: event && 'clientX' in event ? [event.clientX, event.clientY] : undefined,
        saveBounds: bounds && [bounds.x, bounds.y, bounds.width, bounds.height],
      });
    };
    for (const name of ['pointerdown', 'pointerup', 'click', 'keydown', 'beforeinput', 'input', 'focusin', 'focusout', 'submit', 'cancel', 'close']) {
      document.addEventListener(name, (event) => record(name, event), true);
    }
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      const result = setItem.call(this, key, value);
      if (this === localStorage && key === 'tw.demo.db.v1') record('database-write');
      return result;
    };
    record('before-edit');
  }, old);
  await page.getByRole('button', { name: nickname, exact: true }).click();
  await page.getByRole('dialog', { name: '用户详情', exact: true }).getByRole('button', { name: '编辑用户', exact: true }).click();
  const edit = page.getByRole('dialog', { name: '编辑用户', exact: true });
  await edit.getByLabel(/^账号/).fill(renamed);
  await edit.getByRole('button', { name: '保存', exact: true }).click();
  await expect(edit).toBeHidden();
  await member.bringToFront();
  try {
    await expect(member.getByRole('heading', { name: '欢迎回来', exact: true })).toBeVisible();
  } catch (error) {
    const state = await member.evaluate((session) => {
      const stored = JSON.parse(localStorage.getItem('tw.demo.db.v1'));
      const user = stored.users.find((item) => item.id === session.user.id);
      return {
        visibility: document.visibilityState, focused: document.hasFocus(),
        currentUser: window.TW.session()?.user.id || null,
        storedAccount: user && user.account,
        oldAccessPresent: Boolean(stored.tokens[session.access_token]),
        oldRefreshPresent: Boolean(stored.tokens[session.refresh_token]),
      };
    }, old);
    console.log('Demo rename expiry state:', JSON.stringify(state));
    console.log('Demo rename admin timeline:', JSON.stringify(await page.evaluate(() => window.demoRenameTimeline)));
    throw error;
  }
  console.log('Demo rename admin timeline:', JSON.stringify(await page.evaluate(() => window.demoRenameTimeline)));
  expect(await member.evaluate(() => window.TW.session())).toBeNull();
  // 保留已签发凭证作失效断言，不注入凭证或替代登录/编辑表单。
  const credentials = await page.evaluate(async (session) => {
    const access = await window.TW.post('/api/introspect', { token: session.access_token });
    const refresh = await window.TW.post('/api/introspect', { token: session.refresh_token });
    const admin = window.TW.session();
    const liveAdmin = await window.TW.post('/api/introspect', { token: admin.access_token });
    return { access: access.active, refresh: refresh.active, adminActive: liveAdmin.active, adminId: admin.user.id };
  }, old);
  expect(credentials).toEqual({ access: false, refresh: false, adminActive: true, adminId });
  await member.reload();
  await expect(member.getByRole('heading', { name: '欢迎回来', exact: true })).toBeVisible();
  await member.getByLabel('账号', { exact: true }).fill(renamed);
  await member.getByLabel('密码', { exact: true }).fill(password);
  await member.locator('[data-act="auth-submit"]').click();
  await expect(member.getByRole('heading', { name: new RegExp(nickname) })).toBeVisible();
  expect(await member.evaluate(() => window.TW.session().user.id)).toBe(old.user.id);
  expect(await page.evaluate(async () => (await window.TW.me()).id)).toBe(adminId);
  for (const current of [page, member]) {
    expect(await current.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  expect(errors).toEqual([]);
});

test('demo trip forms retain created and edited data when database storage rejects writes', async ({ page }) => {
  const title = '存储写入失败行程';
  const updated = '存储写入失败行程已修改';
  const note = '写入失败后保留的备注';
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?demo=1');
  await page.bringToFront();
  await page.getByLabel('账号', { exact: true }).fill('13800138000');
  await page.getByLabel('密码', { exact: true }).fill('tripwise');
  await page.locator('[data-act="auth-submit"]').click();
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.getByRole('heading', { name: /林夏/ })).toBeVisible();
  await expect(page.locator('#main')).not.toHaveAttribute('aria-busy', 'true');
  await page.evaluate(() => {
    const key = 'tw.demo.db.v1';
    const persisted = localStorage.getItem(key);
    const setItem = Storage.prototype.setItem;
    const fault = { failures: 0, persisted };
    window.demoDatabaseWriteFault = fault;
    // 页面已成功登录，只拒绝演示数据库写入，不替代读取、请求或表单操作。
    Storage.prototype.setItem = function (name, value) {
      if (this === localStorage && name === key) {
        fault.failures++;
        throw new DOMException('demo database write rejected', 'QuotaExceededError');
      }
      return setItem.call(this, name, value);
    };
  });
  const trigger = page.getByRole('button', { name: '创建行程', exact: true }).first();
  await trigger.focus();
  await expect(trigger).toBeFocused();
  await trigger.press('Enter');
  const manual = page.getByRole('menuitem', { name: /手动创建/ });
  await expect(manual).toBeVisible();
  await expect(manual).toBeFocused();
  await page.keyboard.press('Enter');
  const create = page.getByRole('dialog', { name: '手动创建行程', exact: true });
  await create.getByLabel(/^行程名称/).fill(title);
  await create.getByLabel(/^目的地/).fill('京都');
  await create.getByLabel(/^出发日期/).fill('2026-12-20');
  await create.getByLabel(/^返回日期/).fill('2026-12-22');
  await create.getByLabel(/^行程名称/).press('Enter');
  await expect(create).toBeHidden();
  const fault = await page.evaluate(() => ({
    failures: window.demoDatabaseWriteFault.failures,
    hasPersisted: window.demoDatabaseWriteFault.persisted !== null,
    unchanged: localStorage.getItem('tw.demo.db.v1') === window.demoDatabaseWriteFault.persisted,
  }));
  expect(fault.failures).toBeGreaterThan(0);
  expect(fault.hasPersisted).toBe(true);
  expect(fault.unchanged).toBe(true);
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  const edit = page.getByRole('dialog', { name: '编辑行程', exact: true });
  await edit.getByLabel(/^行程名称/).fill(updated);
  await edit.getByLabel(/^备注/).fill(note);
  await edit.getByLabel(/^行程名称/).press('Enter');
  await expect(edit).toBeHidden();
  await expect(page.getByRole('heading', { name: updated, exact: true })).toBeVisible();
  await page.locator('#main .hero-top [data-go="trips"]').click();
  await expect(page.getByRole('heading', { name: '我的行程', exact: true })).toBeVisible();
  await page.getByRole('group', { name: '筛选行程' }).getByRole('button', { name: '全部', exact: true }).click();
  await page.getByRole('button', { name: new RegExp(updated) }).click();
  await expect(page.getByRole('heading', { name: updated, exact: true })).toBeVisible();
  await expect(page.locator('#trip-hero-meta')).toContainText(note);
  expect(await page.evaluate(() => localStorage.getItem('tw.demo.db.v1') === window.demoDatabaseWriteFault.persisted)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
  expect(errors).toEqual([]);
});
