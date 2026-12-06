'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });

// 未显式配置 JWT_SECRET 时,在数据目录生成并复用一把开发密钥,
// 避免每次重启换密钥导致已签发令牌全部失效。生产环境务必显式设置。
function resolveJwtSecret() {
  const fromEnv = process.env.JWT_SECRET;
  if (fromEnv && fromEnv.length >= 16) return fromEnv;
  const secretFile = path.join(dataDir, '.dev-jwt-secret');
  try {
    if (fs.existsSync(secretFile)) return fs.readFileSync(secretFile, 'utf8').trim();
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
    return generated;
  } catch (_) {
    return 'tripwise-dev-fallback-secret';
  }
}

function boundedTimeoutMs(value) {
  if (typeof value !== 'string' || !value.trim()) return 60000;
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) return 60000;
  return Math.max(1000, Math.min(parsed, 120000));
}

function splitList(value) {
  return String(value || '').split(',').map((item) => item.trim()).filter(Boolean);
}

// 仅信任部署者显式配置的 HTTP(S) origin；拒绝凭据、路径、query/hash、通配符与无效协议。
// 错误信息不回显原值，避免把疑似密钥写进日志。
function parseWebApiOrigins(value) {
  const origins = [];
  for (const entry of String(value || '').split(',').map((item) => item.trim()).filter(Boolean)) {
    try {
      if (!/^https?:\/\/[^/?#]+\/?$/i.test(entry)) throw new Error('invalid origin');
      const url = new URL(entry);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password
          || url.pathname !== '/' || url.search || url.hash || url.hostname.includes('*')) {
        throw new Error('invalid origin');
      }
      origins.push(url.origin);
    } catch (_) {
      throw new Error('WEB_API_ORIGINS must contain only HTTP(S) origins');
    }
  }
  return [...new Set(origins)];
}

const webApiOrigins = parseWebApiOrigins(process.env.WEB_API_ORIGINS);
const llmBaseUrl = (process.env.LLM_API_BASE_URL || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');

// PUBLIC_URL 用于计算 SSO 回调地址;写法错误时不阻断启动,只是不生效。
function resolvePublicUrl() {
  const raw = (process.env.PUBLIC_URL || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    return url.origin;
  } catch (_) {
    return '';
  }
}

module.exports = {
  port: parseInt(process.env.PORT || '17652', 10),
  host: process.env.HOST || '0.0.0.0',
  webDir: path.resolve(process.env.WEB_DIR || path.join(__dirname, '..', 'web')),
  webApiOrigins,
  parseWebApiOrigins,
  appVersion: process.env.APP_VERSION || require('../package.json').version,
  corsOrigins: (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
  dataDir,
  dbFile: path.join(dataDir, 'db.json'),
  settingsEncryptionKey: process.env.SETTINGS_ENCRYPTION_KEY || '',

  accessTokenTtlSeconds: parseInt(process.env.ACCESS_TOKEN_TTL || '7200', 10), // 2h
  refreshTokenTtlSeconds: parseInt(process.env.REFRESH_TOKEN_TTL || '2592000', 10), // 30d
  jwtSecret: resolveJwtSecret(),
  jwtIssuer: 'azurekiln-tripwise-server',
  adminAccounts: (process.env.ADMIN_ACCOUNTS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
  forcePasswordLogin: process.env.FORCE_PASSWORD_LOGIN === '1',

  // LLM credentials are read only by the server process and are never exposed
  // through API responses or logs.
  llm: {
    baseUrl: llmBaseUrl,
    apiKey: (process.env.LLM_API_KEY || '').trim(),
    model: (process.env.LLM_MODEL || '').trim(),
    timeoutMs: boundedTimeoutMs(process.env.LLM_TIMEOUT_MS),
  },

  // ---- azurekiln-oauth2 登录网关联动 ----
  // 任一 tokenUrl 配置后进入 gateway 模式:登录/刷新转发给网关,
  // 访问令牌用 RFC 7662 自省校验;未配置则使用内置 local 模式。
  oauth2: {
    tokenUrl: process.env.OAUTH2_TOKEN_URL || '',
    registerUrl: process.env.OAUTH2_REGISTER_URL || '',
    revocationUrl: process.env.OAUTH2_REVOCATION_URL || '',
    introspectionUrl: process.env.OAUTH2_INTROSPECTION_URL || '',
    clientId: process.env.OAUTH2_CLIENT_ID || 'tripwise',
    clientSecret: process.env.OAUTH2_CLIENT_SECRET || '',
    issuer: process.env.OAUTH2_ISSUER || 'azurekiln-oauth2',
  },

  // ---- Huawei Account Kit ----
  // 授权码只在服务端兑换,客户端不得直接提交 UnionID/OpenID。
  huawei: {
    tokenUrl: process.env.HUAWEI_ACCOUNT_TOKEN_URL || 'https://oauth-login.cloud.huawei.com/oauth2/v3/token',
    userInfoUrl: process.env.HUAWEI_ACCOUNT_USERINFO_URL || 'https://account.cloud.huawei.com/oauth2/v3/userinfo',
    clientId: process.env.HUAWEI_CLIENT_ID || '',
    clientSecret: process.env.HUAWEI_CLIENT_SECRET || '',
  },

  // 自省结果短缓存,避免每个请求都打网关。
  introspectionCacheTtlMs: parseInt(process.env.INTROSPECTION_CACHE_MS || '30000', 10),

  // ---- 反向代理 / SSO 回调地址（C3） ----
  // PUBLIC_URL 优先;未设置时只有 TRUST_PROXY=1 才信任 X-Forwarded-Proto/Host。
  publicUrl: resolvePublicUrl(),
  trustProxy: process.env.TRUST_PROXY === '1',
  // 仅开发/测试:允许 http://localhost 与 http://127.0.0.1 作为 issuer。
  oidcAllowInsecureHttp: process.env.OIDC_ALLOW_INSECURE_HTTP === '1',

  // ---- SSO 首次播种（仅当 db.settings.sso.issuer 为空时生效） ----
  // 面板保存的配置优先,这里只负责容器化部署时不进面板也能用环境变量打开 SSO。
  sso: {
    enabled: process.env.SSO_ENABLED === '1',
    providerName: (process.env.SSO_PROVIDER_NAME || '').trim(),
    issuer: (process.env.OIDC_ISSUER || '').trim(),
    clientId: (process.env.OIDC_CLIENT_ID || '').trim(),
    clientSecret: (process.env.OIDC_CLIENT_SECRET || '').trim(),
    scopes: (process.env.OIDC_SCOPES || '').trim(),
    adminSubjects: splitList(process.env.OIDC_ADMIN_SUBJECTS),
    adminEmails: splitList(process.env.OIDC_ADMIN_EMAILS).map((item) => item.toLowerCase()),
  },
};
