'use strict';

const { randomUUID } = require('node:crypto');
const { test, expect } = require('@playwright/test');
const admin = require('./account');

async function noHorizontalOverflow(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

test('password login and admin-created accounts work through the browser', async ({ page }, testInfo) => {
  const account = `speed-${testInfo.project.name}-${randomUUID()}@example.test`;
  const password = 'speed-browser-only-password';
  const nickname = `提速${testInfo.project.name}`;
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));

  // 用真实页面登录，不注入会话，也不以 API 调用替代管理员表单。
  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: '管理后台登录', exact: true })).toBeVisible();
  await page.getByLabel('账号', { exact: true }).fill(admin.account);
  await page.getByLabel('密码', { exact: true }).fill(admin.password);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.getByRole('heading', { name: '工作概览', exact: true })).toBeVisible();
  await noHorizontalOverflow(page);

  const nav = page.getByRole('navigation', { name: '管理导航' });
  if (testInfo.project.use.viewport.width === 390) {
    await page.getByRole('button', { name: '展开管理导航' }).click();
  }
  await nav.getByRole('button', { name: '用户管理', exact: true }).click();
  await expect(page.getByRole('heading', { name: '用户管理', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '添加用户', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '添加用户', exact: true });
  await expect(dialog).toBeVisible();
  // 必填星号可以跟在标签后面，但不能把“停用账号”复选框也当作账号输入框。
  await dialog.getByLabel(/^昵称(?:\s|\*|$)/).fill(nickname);
  await dialog.getByLabel(/^账号(?:\s|\*|$)/).fill(account);
  await dialog.getByLabel(/^初始密码(?:\s|\*|$)/).fill(password);
  await noHorizontalOverflow(page);
  const created = page.waitForResponse((response) => response.request().method() === 'POST'
    && new URL(response.url()).pathname === '/api/admin/users');
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  expect((await created).status()).toBe(201);
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: nickname, exact: true })).toBeVisible();
  await noHorizontalOverflow(page);

  await page.getByRole('button', { name: '退出登录', exact: true }).click();
  await expect(page.getByRole('heading', { name: '管理后台登录', exact: true })).toBeVisible();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '欢迎回来', exact: true })).toBeVisible();
  await page.getByLabel('账号', { exact: true }).fill(account);
  await page.getByLabel('密码', { exact: true }).fill(password);
  await page.locator('[data-act="auth-submit"]').click();
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.getByRole('heading', { name: new RegExp(nickname) })).toBeVisible();
  await noHorizontalOverflow(page);
  expect(errors).toEqual([]);
});
