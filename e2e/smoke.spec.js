'use strict';

const { test, expect } = require('@playwright/test');
const account = require('./account');

test('open home, sign in with a password and open the admin panel', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '欢迎回来' })).toBeVisible();
  await page.getByLabel('账号', { exact: true }).fill(account.account);
  await page.getByLabel('密码', { exact: true }).fill(account.password);
  await page.locator('[data-act="auth-submit"]').click();
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.getByRole('heading', { name: new RegExp(account.nickname) })).toBeVisible();
  await page.goto('/admin');
  await expect(page.locator('#admin-shell')).toBeVisible();
  await expect(page.getByRole('heading', { name: '工作概览', exact: true })).toBeVisible();
  await expect(page.locator('#admin-me')).toContainText('管理员');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});
