'use strict';

const auth = require('../auth');
const appSettings = require('../app-settings');
const otaGateway = require('../ota');

function handler(run) {
  return auth.requireAdmin(async (ctx) => {
    try { return await run(ctx); }
    catch (error) {
      if (!(error instanceof appSettings.SettingsError)) throw error;
      return ctx.json(error.status, { error: error.code, error_description: error.message, fields: error.fields });
    }
  });
}

async function testAi(ctx) {
  const draft = appSettings.validate('ai', ctx.body);
  const llm = appSettings.llm(draft);
  if (!llm) return ctx.json(200, { ok: false, error: 'ai_unavailable', error_description: '请先配置 API 密钥与模型' });
  try {
    const response = await fetch(`${llm.baseUrl}/models`, {
      headers: { Authorization: `Bearer ${llm.apiKey}` },
      signal: AbortSignal.timeout(Math.min(llm.timeoutMs, 10000)), redirect: 'error',
    });
    // 连通性探测不需要消费模型列表，避免大响应拖住请求。
    if (response.body) await response.body.cancel();
    if (!response.ok) throw new Error('provider rejected');
    return ctx.json(200, { ok: true, model: llm.model });
  } catch (_) {
    // 上游错误可能回显密钥；只返回本地固定提示。
    return ctx.json(200, { ok: false, error: 'ai_connection_failed', error_description: '无法连接 AI 服务，请检查设置与网络' });
  }
}

async function testOta(ctx) {
  const draft = appSettings.validate('ota', ctx.body);
  const channel = ctx.body && typeof ctx.body.channel === 'string' ? ctx.body.channel.trim() : 'all';
  const result = await otaGateway.testConnectivity(draft, channel || 'all');
  return ctx.json(200, result);
}

function registerRoutes(router) {
  for (const group of ['ai', 'huawei', 'access', 'sessions', 'ota']) {
    router.put(`/api/admin/settings/${group}`, handler((ctx) => {
      const saved = appSettings.save(group, ctx.body, ctx.auth.user);
      if (group === 'ota') otaGateway.resetRuntimeState();
      return ctx.json(200, { [group]: saved });
    }));
  }
  router.post('/api/admin/settings/ai/test', handler(testAi));
  router.post('/api/admin/settings/ota/test', handler(testOta));
}

module.exports = { registerRoutes };
