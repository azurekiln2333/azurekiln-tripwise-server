'use strict';

const config = require('../config');
const db = require('../db');
const settings = require('../settings');
const auth = require('../auth');
const oidc = require('../oidc');
const ssoConfig = require('../sso-config');

/**
 * 管理端 SSO 设置（父 design §6）。独立于 C2 的 routes/admin.js，避免改它。
 *
 *  PUT  /api/admin/settings/sso       保存（clientSecret 留空 = 保持原值）
 *  POST /api/admin/settings/sso/test  对草稿做 discovery + JWKS 探测
 *
 * GET /api/admin/settings 的 sso 字段仍由 C2 的 admin-shape.sanitizedSso 产出，
 * 形状与本模块的 sanitize() 一致（同一字段集合），因此不需要改 C2 代码。
 */

const store = ssoConfig.createSsoConfig(db, settings);

function fail(ctx, status, error, message) {
  return ctx.json(status, { error, error_description: message });
}

async function testConnection(ctx) {
  const body = ctx.body && typeof ctx.body === 'object' && !Array.isArray(ctx.body) ? ctx.body : {};
  let draft;
  try {
    draft = store.verifyDraft(body);
  } catch (error) {
    if (error instanceof ssoConfig.SsoConfigError) {
      return fail(ctx, error.status || 400, error.code || 'invalid_request', error.message);
    }
    throw error;
  }
  if (!draft.issuer || !draft.clientId) {
    return fail(ctx, 400, 'invalid_request', '请先填写 issuer 与 clientId');
  }
  const options = { allowInsecureHttp: config.oidcAllowInsecureHttp };
  try {
    const discovery = await oidc.discover(draft.issuer, options);
    await oidc.loadJwks(discovery.jwksUri, options);
    return ctx.json(200, {
      ok: true,
      issuer: discovery.issuer,
      authorizationEndpoint: discovery.authorizationEndpoint,
      tokenEndpoint: discovery.tokenEndpoint,
    });
  } catch (error) {
    const reason = error && (error.reason || error.message) || 'unknown_error';
    return ctx.json(200, {
      ok: false,
      error: reason,
      error_description: '无法连接到身份提供方，请检查 issuer 与网络',
    });
  }
}

function updateSettings(ctx) {
  const body = ctx.body && typeof ctx.body === 'object' && !Array.isArray(ctx.body) ? ctx.body : null;
  if (!body) return fail(ctx, 400, 'invalid_request', '请求体无效');
  try {
    const saved = store.save(body, ctx.auth && ctx.auth.user);
    return ctx.json(200, { sso: saved });
  } catch (error) {
    if (error instanceof ssoConfig.SsoConfigError) {
      return ctx.json(error.status || 400, {
        error: error.code || 'invalid_request',
        error_description: error.message,
        ...(error.fields ? { fields: error.fields } : {}),
      });
    }
    // C2 的防锁死护栏抛 {status, code}。
    if (error && error.status && error.code) return fail(ctx, error.status, error.code, error.message);
    throw error;
  }
}

function registerRoutes(router) {
  const guard = auth.requireAdmin;
  router.put('/api/admin/settings/sso', guard(updateSettings));
  router.post('/api/admin/settings/sso/test', guard(testConnection));
}

module.exports = { registerRoutes, store };
