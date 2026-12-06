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
  appVersion: process.env.APP_VERSION || require('../package.json').version,
  dataDir,
  dbFile: path.join(dataDir, 'db.json'),
  settingsEncryptionKey: process.env.SETTINGS_ENCRYPTION_KEY || '',

  // ---- SQL 存储（design §2） ----
  // DATABASE_URL 必填；缺省或非 postgres/mysql 时 db.init() 报错，不回落文件存储。
  // 用 getter 读取：测试与脚本会在 require 之后再注入环境变量。
  get databaseUrl() { return (process.env.DATABASE_URL || '').trim(); },
  get databaseConnectTimeoutMs() { return parseInt(process.env.DATABASE_CONNECT_TIMEOUT_MS || '60000', 10); },
  // 提交后逐条对比内存与数据库，测试/排查用。
  get storeVerify() { return process.env.TRIPWISE_STORE_VERIFY === '1'; },

  jwtSecret: resolveJwtSecret(),
  jwtIssuer: 'azurekiln-tripwise-server',
  forcePasswordLogin: process.env.FORCE_PASSWORD_LOGIN === '1',


  // ---- 反向代理 / SSO 回调地址（C3） ----
  // PUBLIC_URL 优先;未设置时只有 TRUST_PROXY=1 才信任 X-Forwarded-Proto/Host。
  publicUrl: resolvePublicUrl(),
  trustProxy: process.env.TRUST_PROXY === '1',
  // 仅开发/测试:允许 http://localhost 与 http://127.0.0.1 作为 issuer。
  oidcAllowInsecureHttp: process.env.OIDC_ALLOW_INSECURE_HTTP === '1',

};
