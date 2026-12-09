'use strict';

const crypto = require('node:crypto');
const http = require('node:http');

const CLIENT_ID_DEFAULT = 'tripwise-test-client';
const CLIENT_SECRET_DEFAULT = 'mock-provider-secret';

function json(res, status, value) {
  const body = Buffer.from(JSON.stringify(value));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1024 * 1024) throw new Error('request body too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function signToken(privateKey, header, claims, algorithm) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const input = `${encode(header)}.${encode(claims)}`;
  const options = algorithm === 'PS256'
    ? { key: privateKey, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }
    : algorithm === 'ES256'
      ? { key: privateKey, dsaEncoding: 'ieee-p1363' }
      : privateKey;
  const signature = algorithm === 'ES256'
    ? crypto.sign('sha256', Buffer.from(input), options)
    : algorithm === 'PS256'
      ? crypto.sign('sha256', Buffer.from(input), options)
      : crypto.sign('RSA-SHA256', Buffer.from(input), options);
  return `${input}.${signature.toString('base64url')}`;
}

async function startMockIdp(options = {}) {
  const {
    issuerPath = '/mock',
    clientId = CLIENT_ID_DEFAULT,
    clientSecret = CLIENT_SECRET_DEFAULT,
    claims: initialClaims = {},
    tamper: initialTamper = null,
    signingAlgorithm = 'RS256',
  } = options;
  const keyOptions = signingAlgorithm === 'ES256'
    ? { type: 'ec', options: { namedCurve: 'prime256v1' } }
    : { type: 'rsa', options: { modulusLength: 2048 } };
  const { privateKey, publicKey } = crypto.generateKeyPairSync(keyOptions.type, keyOptions.options);
  const kid = `mock-${crypto.randomBytes(6).toString('hex')}`;
  const publicJwk = publicKey.export({ format: 'jwk' });
  const normalizedPath = `/${String(issuerPath).split('/').filter(Boolean).join('/')}`;
  const state = {
    issuer: '',
    claims: { sub: 'mock-subject', email: 'user@example.test', email_verified: true, name: 'Mock User', ...initialClaims },
    tamper: initialTamper,
    codes: new Map(),
    lastAuthorization: null,
    lastTokenRequest: null,
    tokenResponse: null,
    tokenGate: null,
    tokenPending: false,
  };

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://mock-idp.local');
      const path = url.pathname;
      if (path === `${normalizedPath}/.well-known/openid-configuration` && req.method === 'GET') {
        return json(res, 200, {
          issuer: state.issuer,
          authorization_endpoint: `${state.issuer}/authorize`,
          token_endpoint: `${state.issuer}/token`,
          userinfo_endpoint: `${state.issuer}/userinfo`,
          jwks_uri: `${state.issuer}/jwks`,
          response_types_supported: ['code'],
          grant_types_supported: ['authorization_code'],
          id_token_signing_alg_values_supported: [signingAlgorithm],
          token_endpoint_auth_methods_supported: ['client_secret_basic', 'none'],
          code_challenge_methods_supported: ['S256'],
        });
      }
      if (path === `${normalizedPath}/jwks` && req.method === 'GET') {
        return json(res, 200, { keys: [{ ...publicJwk, kid, use: 'sig', alg: signingAlgorithm }] });
      }
      if (path === `${normalizedPath}/authorize` && req.method === 'GET') {
        const query = url.searchParams;
        state.lastAuthorization = Object.fromEntries(query);
        const redirectUri = query.get('redirect_uri');
        if (!redirectUri || query.get('client_id') !== clientId || query.get('response_type') !== 'code'
          || query.get('code_challenge_method') !== 'S256' || !query.get('code_challenge')
          || !query.get('nonce') || !query.get('state')) return json(res, 400, { error: 'invalid_request' });
        const target = new URL(redirectUri);
        if (state.tamper === 'providerError') {
          target.searchParams.set('error', 'access_denied');
          target.searchParams.set('state', query.get('state'));
        } else {
          const code = crypto.randomBytes(24).toString('base64url');
          state.codes.set(code, {
            challenge: query.get('code_challenge'),
            nonce: query.get('nonce'),
            redirectUri,
          });
          target.searchParams.set('code', code);
          target.searchParams.set('state', query.get('state'));
        }
        res.writeHead(302, { Location: target.toString(), 'Cache-Control': 'no-store' });
        return res.end();
      }
      if (path === `${normalizedPath}/token` && req.method === 'POST') {
        const form = new URLSearchParams(await readBody(req));
        state.lastTokenRequest = { form: Object.fromEntries(form), authorization: req.headers.authorization || '' };
        // 诊断回归使用真实 HTTP 错误体，也允许模拟提供方回显收到的凭据。
        if (state.tokenResponse) {
          const { status, body } = state.tokenResponse;
          const raw = typeof body === 'function' ? body(state.lastTokenRequest) : body;
          res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          return res.end(raw);
        }
        if (clientSecret) {
          const auth = /^Basic ([A-Za-z\d+/]+=*)$/.exec(req.headers.authorization || '');
          if (!auth) return json(res, 401, { error: 'invalid_client' });
          const decoded = Buffer.from(auth[1], 'base64').toString('utf8');
          const separator = decoded.indexOf(':');
          let suppliedId;
          let suppliedSecret;
          try {
            suppliedId = decodeURIComponent(decoded.slice(0, separator).replace(/\+/g, '%20'));
            suppliedSecret = decodeURIComponent(decoded.slice(separator + 1).replace(/\+/g, '%20'));
          } catch (_) { return json(res, 401, { error: 'invalid_client' }); }
          if (separator < 0 || suppliedId !== clientId || suppliedSecret !== clientSecret) return json(res, 401, { error: 'invalid_client' });
        } else if (form.get('client_id') !== clientId) return json(res, 401, { error: 'invalid_client' });

        const code = form.get('code');
        const grant = state.codes.get(code);
        if (!grant || grant.redirectUri !== form.get('redirect_uri')) return json(res, 400, { error: 'invalid_grant' });
        const computedChallenge = crypto.createHash('sha256').update(form.get('code_verifier') || '').digest('base64url');
        if (computedChallenge !== grant.challenge) return json(res, 400, { error: 'invalid_grant' });
        state.codes.delete(code);
        // 回归用：允许测试把 /token 响应挂起，验证回调在上游等待期间的实时开关复核。
        if (state.tokenGate) {
          state.tokenPending = true;
          await state.tokenGate;
          state.tokenPending = false;
        }
        const now = Math.floor(Date.now() / 1000);
        const claims = {
          ...state.claims,
          iss: state.tamper === 'wrongIss' ? `${state.issuer}-wrong` : state.issuer,
          aud: state.tamper === 'wrongAud' ? 'another-client' : clientId,
          iat: now,
          exp: state.tamper === 'expired' ? now - 600 : now + 300,
          nonce: state.tamper === 'wrongNonce' ? `${grant.nonce}-wrong` : grant.nonce,
        };
        let idToken = signToken(privateKey, { alg: signingAlgorithm, typ: 'JWT', kid }, claims, signingAlgorithm);
        if (state.tamper === 'badSignature') {
          const parts = idToken.split('.');
          const signature = Buffer.from(parts[2], 'base64url');
          signature[0] ^= 1;
          idToken = `${parts[0]}.${parts[1]}.${signature.toString('base64url')}`;
        }
        return json(res, 200, {
          access_token: crypto.randomBytes(24).toString('base64url'),
          token_type: 'Bearer',
          expires_in: 300,
          id_token: idToken,
        });
      }
      if (path === `${normalizedPath}/userinfo` && req.method === 'GET') {
        if (!/^Bearer\s+\S+$/.test(req.headers.authorization || '')) return json(res, 401, { error: 'invalid_token' });
        return json(res, 200, { ...state.claims });
      }
      return json(res, 404, { error: 'not_found' });
    } catch (error) {
      return json(res, 500, { error: 'mock_idp_error', error_description: error.message });
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  state.issuer = `http://127.0.0.1:${server.address().port}${normalizedPath}`;
  let stopping;
  return {
    issuer: state.issuer,
    get lastAuthorization() { return state.lastAuthorization; },
    get lastTokenRequest() { return state.lastTokenRequest; },
    get tokenPending() { return state.tokenPending; },
    /** 让下一次 /token 响应停在 gate 上，直到返回的 release() 被调用；release 前该请求挂起。 */
    blockTokenEndpoint() {
      let release;
      state.tokenGate = new Promise((resolve) => { release = resolve; });
      return () => {
        const gate = state.tokenGate;
        state.tokenGate = null;
        if (gate) release();
      };
    },
    setTokenResponse(response) { state.tokenResponse = response; },
    setClaims(nextClaims) { state.claims = { ...state.claims, ...nextClaims }; },
    setTamper(tamper) { state.tamper = tamper; },
    stop() {
      if (!stopping) stopping = new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
        server.closeAllConnections();
      });
      return stopping;
    },
  };
}

module.exports = { startMockIdp };
