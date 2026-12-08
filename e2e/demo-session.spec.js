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
    throw error;
  }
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
