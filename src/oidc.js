'use strict';

const crypto = require('node:crypto');

const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 1024 * 1024;
const DISCOVERY_TTL_MS = 10 * 60 * 1000;
const JWKS_TTL_MS = 10 * 60 * 1000;
const CLOCK_SKEW_SECONDS = 60;
const SUPPORTED_ALGORITHMS = new Set(['RS256', 'ES256', 'PS256']);
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
// 只接受 token 端点的有限标准码，不把提供方自定义文本变成日志字段。
const OAUTH_TOKEN_ERRORS = new Set([
  'invalid_request', 'invalid_client', 'invalid_grant',
  'unauthorized_client', 'unsupported_grant_type', 'invalid_scope',
]);
const DIAGNOSTIC_ERRORS = new Set([...OAUTH_TOKEN_ERRORS, 'unknown_error', 'invalid_response']);
const discoveryCache = new Map();
const jwksCache = new Map();

class OidcError extends Error {
  constructor(reason, message = reason, options = {}) {
    super(message, options);
    this.name = 'OidcError';
    this.reason = reason;
  }
}

function errorDiagnostics(error) {
  const status = error?.httpStatus;
  const code = error?.oauthError;
  return {
    httpStatus: Number.isInteger(status) && status >= 100 && status <= 599 ? status : null,
    oauthError: DIAGNOSTIC_ERRORS.has(code) ? code : 'unknown_error',
  };
}

function responseError(response, oauthError, reason = 'provider_error') {
  const message = reason === 'provider_error' ? 'OIDC endpoint returned an error' : reason;
  return Object.assign(new OidcError(reason, message), errorDiagnostics({ httpStatus: response.status, oauthError }));
}

function resetCaches() {
  discoveryCache.clear();
  jwksCache.clear();
}

function normalizeIssuer(issuer, allowLocalHttp = false) {
  if (typeof issuer !== 'string' || !issuer.trim()) throw new OidcError('invalid_issuer');
  let url;
  try { url = new URL(issuer); } catch (_) { throw new OidcError('invalid_issuer'); }
  if (url.username || url.password || url.search || url.hash || !url.hostname) throw new OidcError('invalid_issuer');
  validateEndpoint(url.toString(), allowLocalHttp);
  return issuer;
}

function isLoopback(hostname) {
  return LOOPBACK_HOSTS.has(hostname) || hostname.endsWith('.localhost');
}

function validateEndpoint(value, allowLocalHttp = false) {
  if (typeof value !== 'string' || !value) throw new OidcError('invalid_endpoint');
  let url;
  try { url = new URL(value); } catch (_) { throw new OidcError('invalid_endpoint'); }
  if (url.username || url.password || url.hash || !url.hostname) throw new OidcError('invalid_endpoint');
  if (url.protocol === 'https:') return url.toString();
  if (url.protocol === 'http:' && allowLocalHttp && isLoopback(url.hostname)) return url.toString();
  throw new OidcError('insecure_endpoint');
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = crypto.createHash('sha256').update(a).digest();
  const right = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(left, right);
}

async function readLimited(response, maximum) {
  const reader = response.body && response.body.getReader ? response.body.getReader() : null;
  if (!reader) return Buffer.alloc(0);
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximum) {
        await reader.cancel().catch(() => {});
        throw new OidcError('response_too_large');
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    try { reader.releaseLock(); } catch (_) { /* already released */ }
  }
  return Buffer.concat(chunks, size);
}

async function fetchJson(url, options = {}) {
  const {
    fetchImpl = globalThis.fetch,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxBytes = MAX_RESPONSE_BYTES,
    method = 'GET',
    headers,
    body,
  } = options;
  let response;
  try {
    response = await fetchImpl(url, {
      method,
      headers,
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new OidcError('request_failed', 'OIDC endpoint request failed', { cause: error });
  }
  let bytes;
  try { bytes = await readLimited(response, maxBytes); } catch (error) {
    if (!response.ok) {
      const reason = error instanceof OidcError && error.reason === 'response_too_large' ? 'response_too_large' : 'invalid_response';
      throw responseError(response, 'invalid_response', reason);
    }
    if (error instanceof OidcError) throw error;
    throw new OidcError('invalid_response', 'Invalid OIDC endpoint response', { cause: error });
  }
  if (!response.ok) {
    let code = 'invalid_response';
    try {
      const payload = JSON.parse(bytes.toString('utf8'));
      code = payload && typeof payload === 'object' && !Array.isArray(payload) && OAUTH_TOKEN_ERRORS.has(payload.error)
        ? payload.error : 'unknown_error';
    } catch (_) { /* 坏 JSON 只保留固定分类，绝不携带原文或解析错误。 */ }
    throw responseError(response, code);
  }
  try { return JSON.parse(bytes.toString('utf8')); } catch (error) {
    throw new OidcError('invalid_response', 'OIDC endpoint returned invalid JSON', { cause: error });
  }
}

async function discover(issuerValue, options = {}) {
  const issuer = normalizeIssuer(issuerValue, options.allowInsecureHttp === true);
  const cached = discoveryCache.get(issuer);
  const now = Date.now();
  if (cached && cached.expiresAt > now) return cached.value;

  const discoveryUrl = `${issuer.replace(/\/+$/, '')}/.well-known/openid-configuration`;
  const metadata = await fetchJson(discoveryUrl, options);
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata) || metadata.issuer !== issuer) {
    throw new OidcError('discovery_failed', 'OIDC discovery issuer mismatch');
  }
  const allowLocal = options.allowInsecureHttp === true;
  const value = {
    issuer,
    authorizationEndpoint: validateEndpoint(metadata.authorization_endpoint, allowLocal),
    tokenEndpoint: validateEndpoint(metadata.token_endpoint, allowLocal),
    jwksUri: validateEndpoint(metadata.jwks_uri, allowLocal),
    userinfoEndpoint: metadata.userinfo_endpoint ? validateEndpoint(metadata.userinfo_endpoint, allowLocal) : '',
    signingAlgorithms: Array.isArray(metadata.id_token_signing_alg_values_supported)
      ? metadata.id_token_signing_alg_values_supported.filter((alg) => SUPPORTED_ALGORITHMS.has(alg))
      : [],
  };
  if (!value.signingAlgorithms.length) throw new OidcError('discovery_failed', 'Provider has no supported ID Token signing algorithm');
  discoveryCache.set(issuer, { value, expiresAt: now + (options.discoveryTtlMs ?? DISCOVERY_TTL_MS) });
  return value;
}

async function loadJwks(jwksUri, options = {}) {
  const uri = validateEndpoint(jwksUri, options.allowInsecureHttp === true);
  const now = Date.now();
  const cached = jwksCache.get(uri);
  if (!options.forceRefresh && cached && cached.expiresAt > now) return cached.value;
  const document = await fetchJson(uri, options);
  if (!document || !Array.isArray(document.keys) || !document.keys.length) throw new OidcError('invalid_jwks');
  const byKid = new Map();
  for (const key of document.keys) {
    if (!key || typeof key.kid !== 'string' || !key.kid || key.d || (key.use && key.use !== 'sig')) continue;
    if ((key.kty === 'RSA' && (!key.alg || ['RS256', 'PS256'].includes(key.alg)))
      || (key.kty === 'EC' && key.crv === 'P-256' && (!key.alg || key.alg === 'ES256'))) {
      byKid.set(key.kid, key);
    }
  }
  if (!byKid.size) throw new OidcError('invalid_jwks');
  const value = { keys: document.keys, byKid };
  jwksCache.set(uri, { value, expiresAt: now + (options.jwksTtlMs ?? JWKS_TTL_MS) });
  return value;
}

function createPkce() {
  const verifier = crypto.randomBytes(32).toString('base64url');
  return {
    verifier,
    challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
    method: 'S256',
  };
}

function buildAuthorizationUrl(config, { redirectUri, state, nonce, codeChallenge, authorizationEndpoint }) {
  const url = new URL(authorizationEndpoint);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', config.clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('scope', config.scope || 'openid profile email');
  url.searchParams.set('state', state);
  url.searchParams.set('nonce', nonce);
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
}

function basicCredentials(clientId, clientSecret) {
  const encode = (value) => new URLSearchParams([['value', value]]).toString().slice('value='.length);
  return `Basic ${Buffer.from(`${encode(clientId)}:${encode(clientSecret)}`).toString('base64')}`;
}

async function exchangeCode(config, { code, codeVerifier, redirectUri, tokenEndpoint }, options = {}) {
  const form = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    code_verifier: codeVerifier,
  });
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
  if (config.clientSecret) headers.Authorization = basicCredentials(config.clientId, config.clientSecret);
  else form.set('client_id', config.clientId);
  const token = await fetchJson(tokenEndpoint, { ...options, method: 'POST', headers, body: form.toString() });
  if (!token || typeof token.access_token !== 'string' || !token.access_token) throw new OidcError('token_exchange_failed');
  return token;
}

async function fetchUserInfo(discovery, accessToken, options = {}) {
  if (!discovery.userinfoEndpoint) return null;
  return fetchJson(discovery.userinfoEndpoint, {
    ...options,
    headers: { ...(options.headers || {}), Authorization: `Bearer ${accessToken}` },
  });
}

function decodeSegment(segment) {
  if (typeof segment !== 'string' || !segment || !/^[A-Za-z\d_-]+$/.test(segment)) throw new OidcError('invalid_id_token');
  let value;
  try { value = JSON.parse(Buffer.from(segment, 'base64url').toString('utf8')); } catch (_) { throw new OidcError('invalid_id_token'); }
  // 签名合法但载荷是 null/数组/标量时必须在这里拒绝,否则后续属性访问会抛 TypeError。
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new OidcError('invalid_id_token');
  return value;
}

function verifySignature(algorithm, key, input, signature) {
  try {
    const publicKey = crypto.createPublicKey({ key, format: 'jwk' });
    if (algorithm === 'RS256') {
      if (publicKey.asymmetricKeyDetails?.modulusLength < 2048) return false;
      return crypto.verify('RSA-SHA256', input, { key: publicKey, padding: crypto.constants.RSA_PKCS1_PADDING }, signature);
    }
    if (algorithm === 'PS256') {
      if (publicKey.asymmetricKeyDetails?.modulusLength < 2048) return false;
      return crypto.verify('sha256', input, {
        key: publicKey,
        padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
        saltLength: 32,
      }, signature);
    }
    if (algorithm === 'ES256') {
      if (key.kty !== 'EC' || key.crv !== 'P-256') return false;
      return crypto.verify('sha256', input, { key: publicKey, dsaEncoding: 'ieee-p1363' }, signature);
    }
  } catch (_) { return false; }
  return false;
}

function verifyIdToken(idToken, { issuer, clientId, nonce, jwks, algorithms, now = Date.now(), skewSeconds = CLOCK_SKEW_SECONDS } = {}) {
  if (typeof idToken !== 'string' || !idToken || idToken.length > 16_384) throw new OidcError('invalid_id_token');
  const parts = idToken.split('.');
  if (parts.length !== 3) throw new OidcError('invalid_id_token');
  const header = decodeSegment(parts[0]);
  const claims = decodeSegment(parts[1]);
  if (!SUPPORTED_ALGORITHMS.has(header.alg)
    || (algorithms && !algorithms.includes(header.alg))
    || typeof header.kid !== 'string' || header.crit || header.b64 === false) throw new OidcError('invalid_id_token');
  const map = jwks instanceof Map ? jwks : jwks?.byKid instanceof Map ? jwks.byKid : new Map((jwks?.keys || jwks || []).map((key) => [key.kid, key]));
  const key = map.get(header.kid);
  if (!key) throw new OidcError('unknown_key');
  if ((header.alg === 'RS256' || header.alg === 'PS256') && key.kty !== 'RSA') throw new OidcError('invalid_id_token');
  if ((key.use && key.use !== 'sig') || (key.alg && key.alg !== header.alg)
    || (Array.isArray(key.key_ops) && !key.key_ops.includes('verify'))) throw new OidcError('invalid_id_token');
  if (header.alg === 'ES256' && (key.kty !== 'EC' || key.crv !== 'P-256')) throw new OidcError('invalid_id_token');
  if (typeof parts[2] !== 'string' || !/^[A-Za-z\d_-]+$/.test(parts[2])) throw new OidcError('invalid_id_token');
  const signature = Buffer.from(parts[2], 'base64url');
  if (!signature.length || !verifySignature(header.alg, key, Buffer.from(`${parts[0]}.${parts[1]}`), signature)) {
    throw new OidcError('invalid_id_token');
  }
  if (claims.iss !== issuer) throw new OidcError('invalid_id_token');
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!audience.includes(clientId) || (audience.length > 1 && claims.azp !== clientId)
    || (claims.azp !== undefined && claims.azp !== clientId)) throw new OidcError('invalid_id_token');
  const seconds = Math.floor(now / 1000);
  if (!Number.isFinite(claims.exp) || seconds > claims.exp + skewSeconds) throw new OidcError('invalid_id_token');
  if (!Number.isFinite(claims.iat) || claims.iat > seconds + skewSeconds) throw new OidcError('invalid_id_token');
  if (claims.nbf !== undefined && (!Number.isFinite(claims.nbf) || seconds + skewSeconds < claims.nbf)) throw new OidcError('invalid_id_token');
  if (typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 200) throw new OidcError('invalid_id_token');
  if (nonce !== undefined && !safeEqual(claims.nonce, nonce)) throw new OidcError('invalid_id_token');
  return claims;
}

async function verifyIdTokenForConfig(config, idToken, options = {}) {
  const discovery = await discover(config.issuer, options);
  let jwks = await loadJwks(discovery.jwksUri, options);
  try {
    return verifyIdToken(idToken, { issuer: discovery.issuer, clientId: config.clientId, nonce: options.nonce, jwks, algorithms: discovery.signingAlgorithms, now: options.now });
  } catch (error) {
    if (!(error instanceof OidcError) || error.reason !== 'unknown_key') throw error;
    jwks = await loadJwks(discovery.jwksUri, { ...options, forceRefresh: true });
    return verifyIdToken(idToken, { issuer: discovery.issuer, clientId: config.clientId, nonce: options.nonce, jwks, algorithms: discovery.signingAlgorithms, now: options.now });
  }
}

function identityFromClaims(idClaims, userInfo = null) {
  if (!idClaims || typeof idClaims.sub !== 'string' || !idClaims.sub || idClaims.sub.length > 200) throw new OidcError('invalid_id_token');
  let claims = { ...idClaims };
  if (userInfo !== null) {
    if (!userInfo || typeof userInfo !== 'object' || userInfo.sub !== idClaims.sub) throw new OidcError('invalid_id_token');
    claims = { ...idClaims, ...userInfo };
    if (userInfo.email !== undefined && userInfo.email !== idClaims.email) claims.email_verified = userInfo.email_verified === true;
  }
  const email = typeof claims.email === 'string' && claims.email.length <= 320 ? claims.email : '';
  const preferredUsername = typeof claims.preferred_username === 'string' ? claims.preferred_username.slice(0, 120) : '';
  return {
    issuer: idClaims.iss,
    subject: idClaims.sub,
    email,
    emailVerified: claims.email_verified === true,
    name: (typeof claims.name === 'string' && claims.name.slice(0, 120)) || preferredUsername || email.split('@')[0] || idClaims.sub,
    username: preferredUsername,
  };
}

function createTransaction() {
  const pkce = createPkce();
  return {
    txid: crypto.randomBytes(24).toString('base64url'),
    state: crypto.randomBytes(32).toString('base64url'),
    nonce: crypto.randomBytes(32).toString('base64url'),
    verifier: pkce.verifier,
    challenge: pkce.challenge,
  };
}

module.exports = {
  OidcError,
  errorDiagnostics,
  resetCaches,
  discover,
  loadJwks,
  createPkce,
  buildAuthorizationUrl,
  exchangeCode,
  fetchUserInfo,
  verifyIdToken,
  verifyIdTokenForConfig,
  identityFromClaims,
  createTransaction,
  validateEndpoint,
  normalizeIssuer,
  safeEqual,
};
