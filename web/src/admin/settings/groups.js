import { lines } from '../format.js';

/**
 * 四组独立保存的接入设置：标题、接口、字段对应的输入框 id、草稿初值与校验。
 * 草稿不含密钥原文，只记录「服务端是否已保存」；密钥在提交时由调用处单独传入。
 */
export const GROUPS = {
  ai: {
    title: 'AI 行程助手', method: 'updateAi', secret: 'apiKey',
    fields: { baseUrl: 'ai-base-url', model: 'ai-model', timeoutMs: 'ai-timeout', apiKey: 'ai-api-key' },
    draft: (ai = {}) => ({
      baseUrl: ai.baseUrl || 'https://api.openai.com/v1', model: ai.model || '', timeoutMs: String(ai.timeoutMs ?? 60000),
      secretSaved: ai.hasApiKey === true, clearSecret: false,
    }),
  },
  huawei: {
    title: '华为账号', method: 'updateHuawei', secret: 'clientSecret',
    fields: { clientId: 'huawei-client-id', clientSecret: 'huawei-client-secret', tokenUrl: 'huawei-token-url', userInfoUrl: 'huawei-userinfo-url' },
    draft: (huawei = {}) => ({
      clientId: huawei.clientId || '', tokenUrl: huawei.tokenUrl || 'https://oauth-login.cloud.huawei.com/oauth2/v3/token',
      userInfoUrl: huawei.userInfoUrl || 'https://account.cloud.huawei.com/oauth2/v3/userinfo',
      secretSaved: huawei.hasClientSecret === true, clearSecret: false,
    }),
  },
  access: {
    title: '跨域与连接', method: 'updateAccess',
    fields: { corsOrigins: 'access-cors-origins', webApiOrigins: 'access-web-api-origins' },
    draft: (access = {}) => ({ corsOrigins: (access.corsOrigins || []).join('\n'), webApiOrigins: (access.webApiOrigins || []).join('\n') }),
  },
  sessions: {
    title: '登录会话', method: 'updateSessions',
    fields: { accessTokenTtl: 'sessions-access-ttl', refreshTokenTtl: 'sessions-refresh-ttl' },
    draft: (sessions = {}) => ({ accessTokenTtl: String(sessions.accessTokenTtl ?? 7200), refreshTokenTtl: String(sessions.refreshTokenTtl ?? 2592000) }),
  },
};

function validUrl(value, httpsOnly) {
  try {
    const url = new URL(value);
    return (httpsOnly ? url.protocol === 'https:' : ['http:', 'https:'].includes(url.protocol)) && Boolean(url.hostname);
  } catch (_) { return false; }
}
function pureOrigin(entry) {
  const url = new URL(entry);
  if (!/^https?:\/\/[^/?#]+\/?$/i.test(entry) || url.username || url.password || url.pathname !== '/' || url.search || url.hash || url.hostname.includes('*')) throw new Error('invalid origin');
  return url.origin;
}
const between = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

const CHECKS = {
  ai(body, errors) {
    if (!validUrl(body.baseUrl, false)) errors.baseUrl = '请输入有效的 HTTP(S) API 地址。';
    if (body.model.length > 200) errors.model = '模型名称最多 200 个字符。';
    body.timeoutMs = Number(body.timeoutMs);
    if (!between(body.timeoutMs, 1000, 120000)) errors.timeoutMs = '请求超时须为 1000–120000 之间的整数毫秒。';
  },
  huawei(body, errors) {
    if (!validUrl(body.tokenUrl, true)) errors.tokenUrl = '令牌地址须为有效的 HTTPS URL。';
    if (!validUrl(body.userInfoUrl, true)) errors.userInfoUrl = '用户信息地址须为有效的 HTTPS URL。';
  },
  access(body, errors) {
    for (const key of Object.keys(body)) {
      const entries = lines(body[key]);
      const origins = new Set();
      if (entries.length > 50) errors[key] = '最多填写 50 个 origin，每行一条。';
      entries.forEach((entry, index) => {
        try { origins.add(pureOrigin(entry)); }
        catch (_) { errors[key] ||= '第 ' + (index + 1) + ' 行须为纯 HTTP(S) origin，不含凭据、路径、参数或通配符。'; }
      });
      body[key] = [...origins];
    }
  },
  sessions(body, errors) {
    body.accessTokenTtl = Number(body.accessTokenTtl);
    body.refreshTokenTtl = Number(body.refreshTokenTtl);
    if (!between(body.accessTokenTtl, 300, 86400)) errors.accessTokenTtl = '访问令牌有效期须为 300–86400 之间的整数秒。';
    if (!between(body.refreshTokenTtl, 3600, 31536000)) errors.refreshTokenTtl = '刷新令牌有效期须为 3600–31536000 之间的整数秒。';
    else if (body.refreshTokenTtl < body.accessTokenTtl) errors.refreshTokenTtl = '刷新令牌有效期不得短于访问令牌。';
  },
};

/** 草稿加上输入框里的密钥，整理成请求内容；errors 以字段名为键。 */
export function collect(group, draft, secret = '') {
  const { fields, secret: secretKey } = GROUPS[group];
  const body = {};
  const errors = {};
  for (const key of Object.keys(fields)) if (key !== secretKey) body[key] = draft[key].trim();
  CHECKS[group](body, errors);
  // 密钥留空不进入请求（保持原值）；仅显式勾选清除才发送 null。
  if (secretKey && secret.trim()) body[secretKey] = secret.trim();
  else if (secretKey && draft.clearSecret) body[secretKey] = null;
  return { body, errors };
}

/** 把服务端返回的字段错误（可能带「组名.」前缀）对应到输入框。 */
export function fieldErrors(group, found) {
  const { fields } = GROUPS[group];
  const out = {};
  for (const [name, text] of Object.entries(found || {})) {
    const key = name.startsWith(group + '.') ? name.slice(group.length + 1) : name;
    const known = Object.hasOwn(fields, key) ? key : Object.keys(fields).find((k) => fields[k] === name);
    if (known && typeof text === 'string') out[known] = text;
  }
  return out;
}
