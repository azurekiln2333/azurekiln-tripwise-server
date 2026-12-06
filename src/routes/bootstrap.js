'use strict';

const auth = require('../auth');
const bootstrap = require('../bootstrap');

/**
 * POST /api/admin/bootstrap {code}  已登录用户用启动日志里的初始化码成为首个管理员。
 * 只需登录、不需管理员；已存在管理员后一律 409。
 */
function redeem(ctx) {
  const code = ctx.body && typeof ctx.body.code === 'string' ? ctx.body.code : '';
  if (!code.trim()) {
    return ctx.json(400, { error: 'invalid_request', error_description: '请输入初始化码' });
  }
  try {
    const user = bootstrap.redeem(ctx.auth.user, code, auth.invalidateSessions);
    return ctx.json(200, { user: auth.publicUser(user), reloginRequired: true });
  } catch (error) {
    if (!(error instanceof bootstrap.BootstrapError)) throw error;
    return ctx.json(error.status, { error: error.code, error_description: error.message });
  }
}

function registerRoutes(router) {
  router.post('/api/admin/bootstrap', auth.requireAuth(redeem));
}

module.exports = { registerRoutes };
