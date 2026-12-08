'use strict';

const { test, expect } = require('@playwright/test');
const config = require('../playwright.config');

test('browser fixture requests bounded graceful shutdown for database cleanup', () => {
  expect(config.webServer.gracefulShutdown).toEqual({ signal: 'SIGTERM', timeout: 10000 });
});
