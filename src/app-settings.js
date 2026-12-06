'use strict';

const secretbox = require('./secretbox');

const DEFAULTS = {
  ai: { baseUrl: 'https://api.openai.com/v1', apiKeyEnc: null, model: '', timeoutMs: 60000, updatedAt: null },
  huawei: {
    clientId: '', clientSecretEnc: null,
    tokenUrl: 'https://oauth-login.cloud.huawei.com/oauth2/v3/token',
    userInfoUrl: 'https://account.cloud.huawei.com/oauth2/v3/userinfo', updatedAt: null,
  },
  access: { corsOrigins: [], webApiOrigins: [], updatedAt: null },
  sessions: { accessTokenTtl: 7200, refreshTokenTtl: 2592000, updatedAt: null },
};
const LABELS = { ai: 'AI 行程助手', huawei: '华为账号', access: '跨域与连接', sessions: '登录会话' };

class SettingsError extends Error {
  constructor(field, message) {
    super(message);
    this.status = 400;
    this.code = 'invalid_request';
    this.fields = { [field]: message };
  }
}

function defaults(group) {
  if (!Object.hasOwn(DEFAULTS, group)) throw new SettingsError('group', '设置分组无效');
  return structuredClone(DEFAULTS[group]);
}

function get(group) {
  const result = defaults(group);
  // 延迟引入 db，让迁移也能复用默认值而不产生循环依赖。
  const raw = require('./db').load().settings[group];
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const key of Object.keys(result)) {
      const value = raw[key];
      const valid = result[key] === null ? (value === null || typeof value === 'string')
        : Array.isArray(result[key]) ? Array.isArray(value) && value.every((item) => typeof item === 'string')
        : typeof value === typeof result[key];
      if (valid) result[key] = structuredClone(value);
    }
  }
  return result;
}

function string(value, field, maximum) {
  if (typeof value !== 'string' || value.length > maximum) throw new SettingsError(field, `${field} 必须是最多 ${maximum} 个字符的文本`);
  return value.trim();
}

function url(value, field, httpsOnly = false) {
  const text = string(value, field, 2048);
  try {
    const parsed = new URL(text);
    if (!(httpsOnly ? parsed.protocol === 'https:' : ['https:', 'http:'].includes(parsed.protocol))
        || parsed.username || parsed.password || parsed.search || parsed.hash) throw new Error('invalid URL');
    return parsed.toString().replace(/\/+$/, '');
  } catch (_) {
    throw new SettingsError(field, `${field} 必须是不含凭据、查询串或片段的 ${httpsOnly ? 'https' : 'http(s)'} 地址`);
  }
}

function integer(value, field, minimum, maximum) {
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new SettingsError(field, `${field} 必须是 ${minimum}–${maximum} 的整数`);
  }
  return value;
}

function parseWebApiOrigins(value, field = 'webApiOrigins') {
  if (!Array.isArray(value) || value.length > 50) throw new SettingsError(field, `${field} 必须是最多 50 项的地址数组`);
  const origins = [];
  for (const entry of value) {
    try {
      if (typeof entry !== 'string') throw new Error('invalid origin');
      const text = entry.trim();
      if (!/^https?:\/\/[^/?#]+\/?$/i.test(text)) throw new Error('invalid origin');
      const parsed = new URL(text);
      if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password
          || parsed.pathname !== '/' || parsed.search || parsed.hash || parsed.hostname.includes('*')) throw new Error('invalid origin');
      origins.push(parsed.origin);
    } catch (_) {
      // 不回显输入，避免把误粘贴的凭据写进响应或日志。
      throw new SettingsError(field, `${field} 只能包含 http(s) 源地址，不能含凭据、路径、查询串、片段或通配符`);
    }
  }
  return [...new Set(origins)];
}

function secret(next, input, field, encryptedField) {
  if (input[field] === undefined || input[field] === '') return;
  if (input[field] === null) { next[encryptedField] = null; return; }
  if (typeof input[field] !== 'string' || input[field].length > 4096) throw new SettingsError(field, `${field} 必须是不超过 4096 个字符的文本`);
  next[encryptedField] = secretbox.encrypt(input[field]);
}

function validate(group, input, current = get(group)) {
  defaults(group);
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new SettingsError('body', '请求体必须是设置对象');
  const next = { ...defaults(group) };
  for (const key of Object.keys(next)) if (current[key] !== undefined) next[key] = structuredClone(current[key]);
  if (group === 'ai') {
    if (input.baseUrl !== undefined) next.baseUrl = url(input.baseUrl, 'baseUrl');
    if (input.model !== undefined) next.model = string(input.model, 'model', 200);
    if (input.timeoutMs !== undefined) next.timeoutMs = integer(input.timeoutMs, 'timeoutMs', 1000, 120000);
    secret(next, input, 'apiKey', 'apiKeyEnc');
  } else if (group === 'huawei') {
    if (input.clientId !== undefined) next.clientId = string(input.clientId, 'clientId', 200);
    for (const field of ['tokenUrl', 'userInfoUrl']) if (input[field] !== undefined) next[field] = url(input[field], field, true);
    secret(next, input, 'clientSecret', 'clientSecretEnc');
  } else if (group === 'access') {
    for (const field of ['corsOrigins', 'webApiOrigins']) if (input[field] !== undefined) next[field] = parseWebApiOrigins(input[field], field);
  } else if (group === 'sessions') {
    if (input.accessTokenTtl !== undefined) next.accessTokenTtl = integer(input.accessTokenTtl, 'accessTokenTtl', 300, 86400);
    if (input.refreshTokenTtl !== undefined) next.refreshTokenTtl = integer(input.refreshTokenTtl, 'refreshTokenTtl', 3600, 31536000);
    if (next.refreshTokenTtl < next.accessTokenTtl) throw new SettingsError('refreshTokenTtl', '刷新令牌有效期不能短于访问令牌有效期');
  }
  next.updatedAt = new Date().toISOString();
  return next;
}

function sanitize(group, stored = get(group)) {
  if (group === 'ai') return {
    baseUrl: stored.baseUrl, model: stored.model, timeoutMs: stored.timeoutMs,
    hasApiKey: Boolean(stored.apiKeyEnc), configured: Boolean(stored.apiKeyEnc && stored.model && stored.baseUrl),
  };
  if (group === 'huawei') return {
    clientId: stored.clientId, tokenUrl: stored.tokenUrl, userInfoUrl: stored.userInfoUrl,
    hasClientSecret: Boolean(stored.clientSecretEnc), configured: Boolean(stored.clientId && stored.clientSecretEnc),
  };
  if (group === 'access') return { corsOrigins: [...stored.corsOrigins], webApiOrigins: [...stored.webApiOrigins] };
  if (group === 'sessions') return { accessTokenTtl: stored.accessTokenTtl, refreshTokenTtl: stored.refreshTokenTtl };
  throw new SettingsError('group', '设置分组无效');
}

function save(group, input, actor) {
  const next = validate(group, input);
  const db = require('./db');
  db.load().settings[group] = next;
  db.scheduleSave();
  db.addEvent({
    actor: actor || { id: 'system', account: 'system' }, action: `settings.${group}`,
    target: { type: 'settings', id: group, label: LABELS[group] }, detail: `更新${LABELS[group]}设置`,
  });
  return sanitize(group, next);
}

function llm(stored = get('ai')) {
  if (!stored.apiKeyEnc || !stored.model || !stored.baseUrl) return null;
  try { return { baseUrl: stored.baseUrl, model: stored.model, timeoutMs: stored.timeoutMs, apiKey: secretbox.decrypt(stored.apiKeyEnc) }; }
  catch (_) { return null; }
}

function huawei() {
  const stored = get('huawei');
  if (!stored.clientId || !stored.clientSecretEnc) return null;
  try {
    return { clientId: stored.clientId, tokenUrl: stored.tokenUrl, userInfoUrl: stored.userInfoUrl, clientSecret: secretbox.decrypt(stored.clientSecretEnc) };
  } catch (_) { return null; }
}

module.exports = {
  DEFAULTS, SettingsError, get, sanitize, validate, save, llm, huawei, parseWebApiOrigins,
  corsOrigins: () => get('access').corsOrigins,
  webApiOrigins: () => get('access').webApiOrigins,
  ttl: () => sanitize('sessions'),
};
