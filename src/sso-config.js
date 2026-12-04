'use strict';

const config = require('./config');
const secretbox = require('./secretbox');
const { normalizeIssuer, OidcError } = require('./oidc');

/**
 * `settings.sso` 的读取 / 校验 / 保存（父 design §3 存储形状、§6 SanitizedSso）。
 *
 * 存储层只通过显式传入的 `db`（json 文件库）与 `audit`（审计写入）适配器访问，
 * 因此本模块可以在调度层合并之前独立测试；server 侧用 `createSsoConfig(db, audit)` 绑定。
 */

const CALLBACK_PATH = '/api/auth/oidc/callback';
const DEFAULT_PROVIDER_NAME = '统一身份认证';
const DEFAULT_SCOPE = 'openid profile email';
const MAX_CLIENT_SECRET = 500;
const MAX_LIST = 50;

class SsoConfigError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.name = 'SsoConfigError';
    this.status = status;
    this.code = code;
    if (fields) this.fields = fields;
  }
}

function invalid(message, fields) {
  return new SsoConfigError(400, 'invalid_request', message, fields);
}

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

// 存储形状缺省值：与 C2 `db.js` 的 SSO_DEFAULTS 保持同一字段集合。
function emptyStored() {
  return {
    enabled: false,
    providerName: DEFAULT_PROVIDER_NAME,
    issuer: '',
    clientId: '',
    clientSecretEnc: null,
    scope: DEFAULT_SCOPE,
    callbackUrl: '',
    autoCreateUsers: true,
    allowedEmailDomains: [],
    adminSubjects: [],
    adminEmails: [],
    updatedAt: null,
  };
}

function normalizeStored(raw) {
  const stored = emptyStored();
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  stored.enabled = source.enabled === true;
  stored.providerName = text(source.providerName) || DEFAULT_PROVIDER_NAME;
  stored.issuer = text(source.issuer).replace(/\/+$/, '');
  stored.clientId = text(source.clientId);
  stored.clientSecretEnc = typeof source.clientSecretEnc === 'string' && source.clientSecretEnc ? source.clientSecretEnc : null;
  stored.scope = text(source.scope) || DEFAULT_SCOPE;
  stored.callbackUrl = text(source.callbackUrl);
  stored.autoCreateUsers = source.autoCreateUsers !== false;
  for (const key of ['allowedEmailDomains', 'adminSubjects', 'adminEmails']) {
    stored[key] = Array.isArray(source[key]) ? source[key].filter((item) => typeof item === 'string') : [];
  }
  stored.updatedAt = typeof source.updatedAt === 'string' ? source.updatedAt : null;
  return stored;
}

function configured(stored) {
  return Boolean(stored.issuer && stored.clientId);
}

function sanitize(rawStored) {
  const stored = normalizeStored(rawStored);
  return {
    enabled: stored.enabled,
    providerName: stored.providerName,
    issuer: stored.issuer,
    clientId: stored.clientId,
    hasClientSecret: Boolean(stored.clientSecretEnc),
    scope: stored.scope,
    callbackUrl: stored.callbackUrl,
    autoCreateUsers: stored.autoCreateUsers,
    allowedEmailDomains: [...stored.allowedEmailDomains],
    adminSubjects: [...stored.adminSubjects],
    adminEmails: [...stored.adminEmails],
    configured: configured(stored),
  };
}

// ---------- issuer / 列表校验 ----------

function validateIssuer(value, { allowInsecureHttp = config.oidcAllowInsecureHttp } = {}) {
  const raw = text(value);
  if (!raw) return '';
  let normalized;
  try {
    normalized = normalizeIssuer(raw, allowInsecureHttp === true);
    const url = new URL(normalized);
    if (url.search) throw new OidcError('invalid_issuer');
    if (url.pathname === '/') return url.origin;
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
  } catch (_) {
    const hint = `issuer 必须是 https 地址（无查询串/片段）；本地调试可设 OIDC_ALLOW_INSECURE_HTTP=1 使用 http://localhost 或 http://127.0.0.1`;
    throw invalid('issuer 无效', { issuer: hint });
  }
}

function normalizeList(value, { field, lowerCase = false } = {}) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw invalid(`${field} 必须是数组`, { [field]: `${field} 必须是字符串数组` });
  const seen = new Set();
  const items = [];
  for (const entry of value) {
    if (typeof entry !== 'string') throw invalid(`${field} 必须是字符串数组`, { [field]: `${field} 必须是字符串数组` });
    const item = lowerCase ? entry.trim().toLowerCase() : entry.trim();
    if (!item) continue;
    if (item.length > 200) throw invalid(`${field} 单项超长`, { [field]: `${field} 单项不超过 200 个字符` });
    if (seen.has(item)) continue;
    seen.add(item);
    items.push(item);
  }
  if (items.length > MAX_LIST) throw invalid(`${field} 条目过多`, { [field]: `${field} 最多 ${MAX_LIST} 项` });  return items;
}

const DOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;

function validateDomains(value) {
  const domains = normalizeList(value, { field: 'allowedEmailDomains', lowerCase: true }).map((item) => item.replace(/^@/, ''));
  for (const domain of domains) {
    if (!DOMAIN_RE.test(domain)) {
      throw invalid('邮件域名格式无效', { allowedEmailDomains: `域名格式无效：${domain}` });
    }
  }
  return domains;
}

function validateScope(value) {
  const scope = text(value) || DEFAULT_SCOPE;
  const parts = scope.split(/\s+/).filter(Boolean);
  if (!parts.includes('openid')) throw invalid('scope 必须包含 openid', { scope: 'scope 必须包含 openid' });
  if (parts.length > 20 || scope.length > 300) throw invalid('scope 过长', { scope: 'scope 不能超过 300 个字符' });
  return parts.join(' ');
}

function validateCallbackUrl(value) {
  const raw = text(value);
  if (!raw) return '';
  let url;
  try {
    url = new URL(raw);
  } catch (_) {
    throw invalid('callbackUrl 无效', { callbackUrl: '请填写完整的回调地址（含协议）' });
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw invalid('callbackUrl 无效', { callbackUrl: '回调地址必须是不含查询串的 http(s) 地址' });
  }
  return url.toString();
}

/**
 * 校验提交的 SSO 设置，返回将要写入存储的对象（含加密后的 clientSecretEnc）。
 *
 * @param {object} input   请求体（见父 design §6 PUT /api/admin/settings/sso）
 * @param {object} current 当前存储形状（normalizeStored 之后）
 * @param {object} options { allowInsecureHttp, encrypt }
 */
function validate(input, current = emptyStored(), options = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid('请求体无效');
  const encrypt = options.encrypt || secretbox.encrypt;
  const stored = normalizeStored(current);

  const providerName = text(input.providerName) || stored.providerName || DEFAULT_PROVIDER_NAME;
  if (providerName.length > 40) throw invalid('登录方式名称过长', { providerName: '名称不能超过 40 个字符' });

  const issuer = input.issuer === undefined ? stored.issuer : validateIssuer(input.issuer, options);
  const clientId = input.clientId === undefined ? stored.clientId : text(input.clientId);
  if (clientId.length > 200) throw invalid('clientId 过长', { clientId: 'clientId 不能超过 200 个字符' });
  if (clientId && /\s/.test(clientId)) throw invalid('clientId 不能包含空白', { clientId: 'clientId 不能包含空白字符' });

  let clientSecretEnc = stored.clientSecretEnc;
  if (input.clientSecret === null) clientSecretEnc = null;
  else if (typeof input.clientSecret === 'string' && input.clientSecret !== '') {
    if (input.clientSecret.length > MAX_CLIENT_SECRET) throw invalid('clientSecret 过长', { clientSecret: 'clientSecret 过长' });
    clientSecretEnc = encrypt(input.clientSecret);
  }

  if (typeof input.autoCreateUsers !== 'undefined' && typeof input.autoCreateUsers !== 'boolean') {
    throw invalid('autoCreateUsers 必须是布尔值');
  }

  const next = {
    ...stored,
    providerName,
    issuer,
    clientId,
    clientSecretEnc,
    scope: input.scope === undefined ? stored.scope : validateScope(input.scope),
    callbackUrl: input.callbackUrl === undefined ? stored.callbackUrl : validateCallbackUrl(input.callbackUrl),
    autoCreateUsers: typeof input.autoCreateUsers === 'boolean' ? input.autoCreateUsers : stored.autoCreateUsers,
    allowedEmailDomains: input.allowedEmailDomains === undefined ? stored.allowedEmailDomains : validateDomains(input.allowedEmailDomains),
    adminSubjects: input.adminSubjects === undefined ? stored.adminSubjects : normalizeList(input.adminSubjects, { field: 'adminSubjects' }),
    adminEmails: input.adminEmails === undefined ? stored.adminEmails : normalizeList(input.adminEmails, { field: 'adminEmails', lowerCase: true }),
    updatedAt: new Date().toISOString(),
  };
  for (const email of next.adminEmails) {
    if (!/^[^@\s]+@[^@\s]+$/.test(email)) throw invalid('管理员邮箱格式无效', { adminEmails: `邮箱格式无效：${email}` });
  }

  const enabled = typeof input.enabled === 'boolean' ? input.enabled : stored.enabled;
  if (enabled && !configured(next)) {
    throw invalid('请先填写 issuer 与 clientId 再启用 SSO', { issuer: '启用 SSO 需要完整的 issuer、clientId' });
  }
  next.enabled = enabled;
  return next;
}

function callbackFromPublicUrl(publicUrl) {
  if (!publicUrl) return '';
  return `${String(publicUrl).replace(/\/+$/, '')}${CALLBACK_PATH}`;
}

/** 计算对外回调地址：存储值 → PUBLIC_URL → 请求头（TRUST_PROXY 时信任 X-Forwarded-*）。 */
function computeCallbackUrl(req, stored, options = {}) {
  const explicit = text(stored && stored.callbackUrl);
  if (explicit) return explicit;
  const publicUrl = options.publicUrl === undefined ? config.publicUrl : options.publicUrl;
  const fromPublic = callbackFromPublicUrl(publicUrl);
  if (fromPublic) return fromPublic;
  const trustProxy = options.trustProxy === undefined ? config.trustProxy : options.trustProxy;
  const headers = (req && req.headers) || {};
  const forwardedProto = trustProxy && headers['x-forwarded-proto'];
  const protocol = forwardedProto
    ? String(forwardedProto).split(',')[0].trim()
    : (req && req.socket && req.socket.encrypted ? 'https' : 'http');
  const host = (trustProxy && headers['x-forwarded-host']) || headers.host;
  return `${protocol}://${String(host || 'localhost').split(',')[0].trim()}${CALLBACK_PATH}`;
}

/** 请求是否为 https（决定 HSTS 之外的 Secure cookie 等场景）。 */
function requestIsSecure(req, options = {}) {
  const trustProxy = options.trustProxy === undefined ? config.trustProxy : options.trustProxy;
  if (trustProxy) {
    const proto = req && req.headers && req.headers['x-forwarded-proto'];
    if (proto) return String(proto).split(',')[0].trim() === 'https';
  }
  return Boolean(req && req.socket && req.socket.encrypted);
}

// ---------- env 首次播种 ----------

function envSeed() {
  const sso = config.sso || {};
  return {
    enabled: sso.enabled === true,
    providerName: sso.providerName,
    issuer: sso.issuer,
    clientId: sso.clientId,
    clientSecret: sso.clientSecret,
    scope: sso.scopes,
    adminSubjects: sso.adminSubjects,
    adminEmails: sso.adminEmails,
  };
}

function seedFromEnv(current, options = {}) {
  const stored = normalizeStored(current);
  // 面板保存的配置优先：只要已有 issuer 就不再让环境变量覆盖。
  if (stored.issuer) return { stored, changed: false, warnings: [] };
  const seed = options.seed || envSeed();
  if (!text(seed.issuer) && !text(seed.clientId)) return { stored, changed: false, warnings: [] };
  const warnings = [];
  let validated;
  const encrypt = options.encrypt || secretbox.encrypt;
  try {
    validated = validate({
      enabled: seed.enabled === true,
      providerName: seed.providerName,
      issuer: seed.issuer,
      clientId: seed.clientId,
      clientSecret: text(seed.clientSecret) || null,
      scope: seed.scope,
      adminSubjects: seed.adminSubjects || [],
      adminEmails: seed.adminEmails || [],
    }, stored, { ...options, encrypt });
  } catch (error) {
    if (!(error instanceof SsoConfigError)) throw error;
    // 环境变量写错时不要阻断启动：保留空配置并提示。
    return { stored, changed: false, warnings: [`SSO 环境变量未生效：${error.message}`] };
  }
  return { stored: validated, changed: true, warnings };
}

// ---------- 显式适配器（server 侧绑定 db / 审计） ----------

/**
 * 绑定 C2 的真实存储：`db.load().settings.sso` + `db.scheduleSave()` + `settings.assertNotLockout` + `db.addEvent`。
 *
 * C2 没有 `db.getSso/setSso`，直接传 db 会读到默认空配置、save 静默丢弃、防锁死护栏被跳过；
 * 因此这里显式适配，默认值取自 C2 的 `SSO_DEFAULTS`（字段集合相同）。
 *
 * @param {object} db       C2 的 db 模块（load / scheduleSave / addEvent）
 * @param {object} settings C2 的 settings 模块（getLoginMethods / assertNotLockout）
 */
function createSsoConfig(db, settings) {
  function rawStored() {
    const data = db && typeof db.load === 'function' ? db.load() : null;
    const sso = data && data.settings ? data.settings.sso : null;
    return sso && typeof sso === 'object' && !Array.isArray(sso) ? sso : null;
  }

  function readStored() {
    return normalizeStored(rawStored());
  }

  function persist(next) {
    const data = db.load();
    data.settings = data.settings || {};
    data.settings.sso = next;
    if (typeof db.scheduleSave === 'function') db.scheduleSave();
  }

  function getStored() {
    return readStored();
  }

  function getDecrypted() {
    const stored = readStored();
    if (!stored.clientSecretEnc) return { ...stored, clientSecret: '' };
    return { ...stored, clientSecret: secretbox.decrypt(stored.clientSecretEnc) };
  }

  function getSanitized() {
    return sanitize(readStored());
  }

  function applySeed() {
    const result = seedFromEnv(readStored());
    if (result.changed) persist({ ...result.stored, updatedAt: null });
    for (const warning of result.warnings) console.warn('[sso]', warning);
    return result;
  }

  /**
   * 保存面板提交的 SSO 设置。
   * 关闭 SSO 前必须过 C2 的防锁死护栏：只剩 SSO 登录且没有可用的 SSO 管理员时抛 409，
   * 此阶段尚未落盘，存储保持原样。
   */
  function save(input, actor) {
    const current = readStored();
    const next = validate(input, current);
    if (current.enabled && !next.enabled) {
      const methods = typeof settings?.getLoginMethods === 'function' ? settings.getLoginMethods() : {};
      if (typeof settings?.assertNotLockout === 'function') {
        // password 取持久值：FORCE_PASSWORD_LOGIN 只影响有效值，不能用来绕过护栏。
        settings.assertNotLockout({ password: methods.password === true, ssoEnabled: false });
      }
    }
    persist(next);
    if (typeof db.addEvent === 'function') {
      db.addEvent({
        actor: actor || { id: 'system', account: 'system' },
        action: 'settings.sso',
        target: { type: 'settings', id: 'sso', label: 'SSO 登录' },
        detail: `SSO ${next.enabled ? '启用' : '关闭'}：${next.providerName}`,
      });
    }
    return sanitize(next);
  }

  function verifyDraft(input) {
    const current = readStored();
    const draft = input && typeof input === 'object' && !Array.isArray(input) && Object.keys(input).length
      ? validate(input, current)
      : current;
    return { ...draft, hasClientSecret: Boolean(draft.clientSecretEnc) };
  }

  /**
   * 启用判断与读取同源：enabled 布尔、configured 按 issuer + clientId。
   * 不再单独走 settings.getSsoStatus()，否则出现两份视图时判定与读取可能不一致。
   */
  function status() {
    const stored = readStored();
    return { enabled: stored.enabled === true, configured: configured(stored), providerName: stored.providerName };
  }

  return {
    getStored, getDecrypted, getSanitized, applySeed, save, verifyDraft, status,
    callbackUrlFor: (req) => computeCallbackUrl(req, readStored()),
  };
}

let shared = null;

/**
 * 进程内单例：server 启动播种、登录路由、管理端路由共用同一份存储视图。
 * 仅在 server 侧使用；纯逻辑测试请照旧用 `createSsoConfig(fakeDb, fakeSettings)`。
 */
function sharedSsoConfig() {
  if (!shared) {
    // eslint-disable-next-line global-require
    shared = createSsoConfig(require('./db'), require('./settings'));
  }
  return shared;
}

module.exports = {
  SsoConfigError,
  emptyStored,
  normalizeStored,
  sanitize,
  validate,
  validateIssuer,
  validateScope,
  validateDomains,
  validateCallbackUrl,
  computeCallbackUrl,
  callbackFromPublicUrl,
  requestIsSecure,
  seedFromEnv,
  envSeed,
  createSsoConfig,
  sharedSsoConfig,
  CALLBACK_PATH,
  DEFAULT_PROVIDER_NAME,
  DEFAULT_SCOPE,
};
