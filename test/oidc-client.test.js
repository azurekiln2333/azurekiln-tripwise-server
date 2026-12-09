'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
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
} = require('../src/oidc');
const { startMockIdp } = require('./helpers/mock-idp');

const CLIENT_ID = 'tripwise-test-client';
const CLIENT_SECRET = 'mock-provider-secret';

function b64url(value) { return Buffer.from(JSON.stringify(value)).toString('base64url'); }
function signToken(privateKey, alg, claims, kid = 'unit-kid') {
  const header = b64url({ alg, kid, typ: 'JWT' });
  const payload = b64url(claims);
  const input = `${header}.${payload}`;
  const options = alg === 'ES256'
    ? { key: privateKey, dsaEncoding: 'ieee-p1363' }
    : alg === 'PS256'
      ? { key: privateKey, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }
      : privateKey;
  const signature = alg === 'ES256'
    ? crypto.sign('sha256', Buffer.from(input), options)
    : alg === 'PS256'
      ? crypto.sign('sha256', Buffer.from(input), options)
      : crypto.sign('RSA-SHA256', Buffer.from(input), options);
  return `${input}.${signature.toString('base64url')}`;
}

function expectOidcReason(fn, reason) {
  assert.throws(fn, (error) => error instanceof OidcError && error.reason === reason);
}

test('PKCE and authorization URLs use S256 with state and nonce', () => {
  const pkce = createPkce();
  assert.match(pkce.verifier, /^[A-Za-z\d_-]{43}$/);
  assert.equal(pkce.challenge, crypto.createHash('sha256').update(pkce.verifier).digest('base64url'));
  assert.equal(pkce.method, 'S256');

  const tx = createTransaction();
  const url = new URL(buildAuthorizationUrl({ clientId: CLIENT_ID, scope: 'openid profile email' }, {
    redirectUri: 'https://app.example/api/auth/oidc/callback',
    state: tx.state,
    nonce: tx.nonce,
    codeChallenge: pkce.challenge,
    authorizationEndpoint: 'https://idp.example/authorize',
  }));
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('code_challenge'), pkce.challenge);
  assert.equal(url.searchParams.get('state'), tx.state);
  assert.equal(url.searchParams.get('nonce'), tx.nonce);
  assert.match(tx.txid, /^[A-Za-z\d_-]{32}$/);
});

test('discovery validates issuer/endpoints and caches metadata for ten minutes', async (t) => {
  resetCaches();
  const idp = await startMockIdp();
  t.after(() => idp.stop());
  let requests = 0;
  const fetchImpl = (...args) => { requests += 1; return fetch(...args); };
  const first = await discover(idp.issuer, { allowInsecureHttp: true, fetchImpl });
  const second = await discover(idp.issuer, { allowInsecureHttp: true, fetchImpl });
  assert.equal(first, second);
  assert.equal(requests, 1);
  assert.equal(first.issuer, idp.issuer);
  assert.ok(first.authorizationEndpoint.endsWith('/authorize'));
  await assert.rejects(discover('https://user:pass@issuer.example'), (error) => error.reason === 'invalid_issuer');
  await assert.rejects(discover('http://example.com'), (error) => error.reason === 'insecure_endpoint');
});

test('discovery rejects mismatched issuers, insecure discovered endpoints and oversized bodies', async () => {
  const response = (value) => new Response(JSON.stringify(value), { status: 200, headers: { 'Content-Type': 'application/json' } });
  await assert.rejects(discover('https://issuer.example', {
    fetchImpl: async () => response({ issuer: 'https://other.example', authorization_endpoint: 'https://i/a', token_endpoint: 'https://i/t', jwks_uri: 'https://i/j', id_token_signing_alg_values_supported: ['RS256'] }),
  }), (error) => error.reason === 'discovery_failed');
  await assert.rejects(discover('https://issuer.example', {
    fetchImpl: async () => response({ issuer: 'https://issuer.example', authorization_endpoint: 'http://attacker.example/a', token_endpoint: 'https://i/t', jwks_uri: 'https://i/j', id_token_signing_alg_values_supported: ['RS256'] }),
  }), (error) => error.reason === 'insecure_endpoint');
  await assert.rejects(discover('https://large.example', {
    fetchImpl: async () => new Response('x'.repeat(1024 * 1024 + 1), { status: 200 }),
  }), (error) => error.reason === 'response_too_large');
});

test('JWKS cache reuses keys and forceRefresh fetches rotation', async (t) => {
  resetCaches();
  const idp = await startMockIdp();
  t.after(() => idp.stop());
  let requests = 0;
  const fetchImpl = (...args) => { requests += 1; return fetch(...args); };
  const discovery = await discover(idp.issuer, { allowInsecureHttp: true, fetchImpl });
  const first = await loadJwks(discovery.jwksUri, { allowInsecureHttp: true, fetchImpl });
  assert.equal(await loadJwks(discovery.jwksUri, { allowInsecureHttp: true, fetchImpl }), first);
  await loadJwks(discovery.jwksUri, { allowInsecureHttp: true, fetchImpl, forceRefresh: true });
  assert.equal(requests, 3);
});

test('authorization code exchange uses client_secret_basic or public client_id', async () => {
  let captured;
  const fetchImpl = async (_url, options) => {
    captured = options;
    return new Response(JSON.stringify({ access_token: 'access-token' }), { status: 200 });
  };
  const args = { code: 'one-time', codeVerifier: 'verifier', redirectUri: 'https://app.example/callback', tokenEndpoint: 'https://idp.example/token' };
  await exchangeCode({ clientId: 'client id', clientSecret: 'secret+/=& pass' }, args, { fetchImpl });
  assert.match(captured.headers.Authorization, /^Basic /);
  assert.equal(Buffer.from(captured.headers.Authorization.slice(6), 'base64').toString(), 'client+id:secret%2B%2F%3D%26+pass');
  assert.equal(captured.body.includes('code_verifier=verifier'), true);

  await exchangeCode({ clientId: CLIENT_ID, clientSecret: '' }, args, { fetchImpl });
  assert.equal(captured.headers.Authorization, undefined);
  assert.equal(new URLSearchParams(captured.body).get('client_id'), CLIENT_ID);
  await assert.rejects(exchangeCode({ clientId: CLIENT_ID }, args, {
    fetchImpl: async () => new Response('{}', { status: 200 }),
  }), (error) => error.reason === 'token_exchange_failed');
});

test('token endpoint diagnostics preserve status and allowlisted OAuth code without provider text', async (t) => {
  resetCaches();
  const idp = await startMockIdp({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET });
  t.after(() => idp.stop());
  const cases = [
    { name: 'invalid client', status: 401, body: JSON.stringify({ error: 'invalid_client', error_description: 'private-description' }), expected: 'invalid_client' },
    { name: 'invalid grant', status: 400, body: JSON.stringify({ error: 'invalid_grant' }), expected: 'invalid_grant' },
    { name: 'unknown code', status: 400, body: JSON.stringify({ error: 'custom_provider_error' }), expected: 'unknown_error' },
    { name: 'URL', status: 400, body: JSON.stringify({ error: 'https://evil.example/?q=private-token' }), expected: 'unknown_error' },
    { name: 'newline', status: 401, body: JSON.stringify({ error: 'invalid_client\nprivate-log-forgery' }), expected: 'unknown_error' },
    { name: 'oversized code', status: 400, body: JSON.stringify({ error: 'invalid_grant' + 'x'.repeat(4096) }), expected: 'unknown_error' },
    { name: 'nested error', status: 400, body: JSON.stringify({ error: { error: 'invalid_client' } }), expected: 'unknown_error' },
    { name: 'array error', status: 400, body: JSON.stringify({ error: ['invalid_client'] }), expected: 'unknown_error' },
    { name: 'number', status: 400, body: JSON.stringify({ error: 42 }), expected: 'unknown_error' },
    { name: 'null error', status: 400, body: JSON.stringify({ error: null }), expected: 'unknown_error' },
    { name: 'boolean', status: 400, body: JSON.stringify({ error: true }), expected: 'unknown_error' },
    { name: 'missing error', status: 503, body: '{}', expected: 'unknown_error' },
    { name: 'array body', status: 400, body: '[{"error":"invalid_client"}]', expected: 'unknown_error' },
    { name: 'null body', status: 400, body: 'null', expected: 'unknown_error' },
    { name: 'invalid JSON', status: 502, body: '{not-json', expected: 'invalid_response' },
    { name: 'oversized body', status: 502, body: 'private-large-body'.repeat(70_000), expected: 'invalid_response', reason: 'response_too_large' },
    ...['invalid_request', 'unauthorized_client', 'unsupported_grant_type', 'invalid_scope'].map((error) => ({
      name: error, status: 400, body: JSON.stringify({ error }), expected: error,
    })),
  ];
  for (const current of cases) {
    await t.test(current.name, async () => {
      const secrets = { clientSecret: CLIENT_SECRET, code: 'private-auth-code', codeVerifier: 'private-pkce-verifier' };
      const rawBody = current.body;
      idp.setTokenResponse({ status: current.status, body: rawBody });
      await assert.rejects(exchangeCode({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET }, {
        code: secrets.code, codeVerifier: secrets.codeVerifier,
        redirectUri: 'http://localhost/callback', tokenEndpoint: `${idp.issuer}/token`,
      }), (error) => {
        assert.ok(error instanceof OidcError);
        assert.equal(error.reason, current.reason || 'provider_error');
        assert.equal(error.httpStatus, current.status);
        assert.equal(error.oauthError, current.expected);
        assert.equal(error.message, current.reason || 'OIDC endpoint returned an error');
        assert.equal(error.cause, undefined);
        const serialized = JSON.stringify(error) + error.stack;
        for (const secret of [...Object.values(secrets), rawBody, 'private-description', 'private-token', 'private-log-forgery']) {
          assert.equal(serialized.includes(secret), false, 'diagnostic errors must not retain provider text or credentials');
        }
        return true;
      });
      assert.equal(idp.lastTokenRequest.form.code, secrets.code);
      assert.equal(idp.lastTokenRequest.form.code_verifier, secrets.codeVerifier);
    });
  }
});

test('token diagnostics reject unverified status values and never retain network error text in metadata', async () => {
  const config = { clientId: CLIENT_ID, clientSecret: CLIENT_SECRET };
  const args = { code: 'private-code', codeVerifier: 'private-verifier', redirectUri: 'https://app.example/callback', tokenEndpoint: 'https://idp.example/token' };
  for (const status of ['401', '401\nprivate-status', 99, 600, 401.5, null, undefined, NaN, Infinity]) {
    await assert.rejects(exchangeCode(config, args, {
      fetchImpl: async () => ({ ok: false, status, body: new Response('{"error":"invalid_client"}').body }),
    }), (error) => {
      assert.equal(error.reason, 'provider_error');
      assert.equal(error.httpStatus, null);
      assert.equal(error.oauthError, 'invalid_client');
      assert.equal(error.message, 'OIDC endpoint returned an error');
      assert.equal(JSON.stringify(error).includes('private-status'), false);
      return true;
    });
  }
  await assert.rejects(exchangeCode(config, args, {
    fetchImpl: async () => { throw new Error('private-network-token-sentinel'); },
  }), (error) => {
    assert.equal(error.reason, 'request_failed');
    assert.equal(error.httpStatus, undefined);
    assert.equal(error.oauthError, undefined);
    assert.equal(error.message, 'OIDC endpoint request failed');
    return true;
  });
});

test('diagnostic projection revalidates metadata without copying messages, causes or provider values', () => {
  const malicious = 'private-cause\nhttps://provider.test/?token=private-token';
  const empty = { httpStatus: null, oauthError: 'unknown_error' };
  for (const error of [null, undefined, false, 42, malicious, new Error(malicious),
    { reason: malicious, message: malicious, cause: malicious },
    { httpStatus: '401\nprivate-status', oauthError: malicious },
    { httpStatus: 600, oauthError: { error: 'invalid_client' } }]) {
    assert.deepEqual(errorDiagnostics(error), empty);
  }
  for (const status of [100, 200, 299, 300, 400, 401, 500, 599]) {
    const diagnostic = errorDiagnostics({ httpStatus: status, oauthError: 'invalid_client', message: malicious, cause: malicious });
    assert.deepEqual(diagnostic, { httpStatus: status, oauthError: 'invalid_client' });
    assert.equal(JSON.stringify(diagnostic).includes('private-'), false);
  }
  for (const status of ['401', true, {}, [], 99, 600, 401.5, NaN, Infinity]) {
    assert.deepEqual(errorDiagnostics({ httpStatus: status, oauthError: 'invalid_grant' }), {
      httpStatus: null, oauthError: 'invalid_grant',
    });
  }
  for (const code of ['INVALID_CLIENT', 'invalid_client ', 'invalid_client\n', 'custom_error',
    'invalid_grant' + 'x'.repeat(4096), null, 42, true, {}, ['invalid_client'], new String('invalid_client')]) {
    assert.deepEqual(errorDiagnostics({ httpStatus: 401, oauthError: code }), {
      httpStatus: 401, oauthError: 'unknown_error',
    });
  }
  const forbiddenFields = Object.fromEntries(['reason', 'message', 'stack', 'cause'].map((key) => [key, {
    get() { assert.fail(`diagnostic projection must not inspect ${key}`); },
  }]));
  assert.deepEqual(errorDiagnostics(Object.defineProperties({ httpStatus: 401, oauthError: 'invalid_client' }, forbiddenFields)), {
    httpStatus: 401, oauthError: 'invalid_client',
  });
  for (const code of ['invalid_request', 'invalid_client', 'invalid_grant', 'unauthorized_client',
    'unsupported_grant_type', 'invalid_scope', 'unknown_error', 'invalid_response']) {
    assert.deepEqual(errorDiagnostics({ httpStatus: 502, oauthError: code }), { httpStatus: 502, oauthError: code });
  }
});

test('mock provider supports authorization, token exchange, PKCE and userinfo', async (t) => {
  resetCaches();
  const idp = await startMockIdp({ claims: { sub: 'alice', email: 'alice@example.test', name: 'Alice' } });
  t.after(() => idp.stop());
  const config = { issuer: idp.issuer, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, scope: 'openid profile email' };
  const discovery = await discover(config.issuer, { allowInsecureHttp: true });
  const pkce = createPkce();
  const tx = createTransaction();
  const authorizationUrl = buildAuthorizationUrl(config, {
    redirectUri: 'http://localhost/callback', state: tx.state, nonce: tx.nonce,
    codeChallenge: pkce.challenge, authorizationEndpoint: discovery.authorizationEndpoint,
  });
  const authorization = await fetch(authorizationUrl, { redirect: 'manual' });
  assert.equal(authorization.status, 302);
  assert.equal(idp.lastAuthorization.code_challenge, pkce.challenge);
  const callback = new URL(authorization.headers.get('location'));
  const token = await exchangeCode(config, {
    code: callback.searchParams.get('code'), codeVerifier: pkce.verifier,
    redirectUri: 'http://localhost/callback', tokenEndpoint: discovery.tokenEndpoint,
  });
  assert.ok(idp.lastTokenRequest.authorization.startsWith('Basic '));
  const claims = await verifyIdTokenForConfig(config, token.id_token, { nonce: tx.nonce, allowInsecureHttp: true });
  const userinfo = await fetchUserInfo(discovery, token.access_token);
  assert.deepEqual(identityFromClaims(claims, userinfo), {
    issuer: idp.issuer, subject: 'alice', email: 'alice@example.test', emailVerified: true, name: 'Alice', username: '',
  });
  await assert.rejects(exchangeCode(config, {
    code: callback.searchParams.get('code'), codeVerifier: pkce.verifier,
    redirectUri: 'http://localhost/callback', tokenEndpoint: discovery.tokenEndpoint,
  }), (error) => error.reason === 'provider_error');
});

test('verifies RS256, ES256 and PS256 signatures and rejects invalid claims/signatures', () => {
  const now = Math.floor(Date.now() / 1000);
  for (const alg of ['RS256', 'ES256', 'PS256']) {
    const pair = alg === 'ES256'
      ? crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
      : crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwk = pair.publicKey.export({ format: 'jwk' });
    jwk.kid = 'unit-kid';
    jwk.use = 'sig';
    jwk.alg = alg;
    const claims = { iss: 'https://issuer.example', aud: CLIENT_ID, sub: 'subject-1', iat: now, exp: now + 300, nonce: 'nonce-1' };
    const idToken = signToken(pair.privateKey, alg, claims);
    assert.deepEqual(verifyIdToken(idToken, { issuer: claims.iss, clientId: CLIENT_ID, nonce: claims.nonce, jwks: { keys: [jwk] } }), claims);
    const wrongNonce = signToken(pair.privateKey, alg, { ...claims, nonce: 'wrong' });
    expectOidcReason(() => verifyIdToken(wrongNonce, { issuer: claims.iss, clientId: CLIENT_ID, nonce: claims.nonce, jwks: { keys: [jwk] } }), 'invalid_id_token');
    const wrongAudience = signToken(pair.privateKey, alg, { ...claims, aud: 'other' });
    expectOidcReason(() => verifyIdToken(wrongAudience, { issuer: claims.iss, clientId: CLIENT_ID, nonce: claims.nonce, jwks: { keys: [jwk] } }), 'invalid_id_token');
    const wrongIssuer = signToken(pair.privateKey, alg, { ...claims, iss: 'https://other.example' });
    expectOidcReason(() => verifyIdToken(wrongIssuer, { issuer: claims.iss, clientId: CLIENT_ID, nonce: claims.nonce, jwks: { keys: [jwk] } }), 'invalid_id_token');
    const expired = signToken(pair.privateKey, alg, { ...claims, exp: now - 120 });
    expectOidcReason(() => verifyIdToken(expired, { issuer: claims.iss, clientId: CLIENT_ID, nonce: claims.nonce, jwks: { keys: [jwk] } }), 'invalid_id_token');
    const futureIat = signToken(pair.privateKey, alg, { ...claims, iat: now + 120 });
    expectOidcReason(() => verifyIdToken(futureIat, { issuer: claims.iss, clientId: CLIENT_ID, nonce: claims.nonce, jwks: { keys: [jwk] } }), 'invalid_id_token');
    const wrongAzp = signToken(pair.privateKey, alg, { ...claims, aud: [CLIENT_ID, 'other'], azp: 'other' });
    expectOidcReason(() => verifyIdToken(wrongAzp, { issuer: claims.iss, clientId: CLIENT_ID, nonce: claims.nonce, jwks: { keys: [jwk] } }), 'invalid_id_token');
    const parts = idToken.split('.');
    const corruptedSignature = Buffer.from(parts[2], 'base64url');
    corruptedSignature[0] ^= 1;
    expectOidcReason(() => verifyIdToken(`${parts[0]}.${parts[1]}.${corruptedSignature.toString('base64url')}`, {
      issuer: claims.iss, clientId: CLIENT_ID, nonce: claims.nonce, jwks: { keys: [jwk] },
    }), 'invalid_id_token');
    expectOidcReason(() => verifyIdToken(idToken, { issuer: claims.iss, clientId: CLIENT_ID, nonce: claims.nonce, jwks: { keys: [] } }), 'unknown_key');
  }
});

test('validly signed non-object ID token payloads are invalid_id_token, never TypeError', () => {
  // 审查缺陷回归：签名正确但载荷为 null/数组/标量时，曾在 claims.iss 处抛 TypeError，
  // 回调会把协议错误错误归类为 internal_error。
  const now = Math.floor(Date.now() / 1000);
  const pair = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...pair.publicKey.export({ format: 'jwk' }), kid: 'unit-kid', use: 'sig', alg: 'RS256' };
  const options = { issuer: 'https://issuer.example', clientId: CLIENT_ID, nonce: 'nonce-1', jwks: { keys: [jwk] } };
  const header = b64url({ alg: 'RS256', kid: 'unit-kid', typ: 'JWT' });
  const cases = {
    null: 'null',
    array: JSON.stringify([{ iss: options.issuer, aud: CLIENT_ID, sub: 'subject-1', iat: now, exp: now + 300 }]),
    string: JSON.stringify('id-token'),
    number: JSON.stringify(42),
    boolean: JSON.stringify(true),
  };
  for (const [name, payloadJson] of Object.entries(cases)) {
    const input = `${header}.${Buffer.from(payloadJson).toString('base64url')}`;
    const signature = crypto.sign('RSA-SHA256', Buffer.from(input), pair.privateKey);
    const idToken = `${input}.${signature.toString('base64url')}`;
    // 先确认签名本身是合法的，失败只可能来自载荷校验。
    assert.ok(crypto.verify('RSA-SHA256', Buffer.from(input), pair.publicKey, signature), `${name} 用例签名必须有效`);
    assert.throws(() => verifyIdToken(idToken, options), (error) => {
      assert.ok(error instanceof OidcError, `${name} 应抛 OidcError，实际 ${error && error.constructor && error.constructor.name}`);
      assert.equal(error.reason, 'invalid_id_token', `${name} 原因码`);
      return true;
    });
  }
});

test('unknown signing kid triggers exactly one JWKS refresh', async () => {
  resetCaches();
  const first = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const rotated = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const firstJwk = { ...first.publicKey.export({ format: 'jwk' }), kid: 'old-key', alg: 'RS256', use: 'sig' };
  const rotatedJwk = { ...rotated.publicKey.export({ format: 'jwk' }), kid: 'new-key', alg: 'RS256', use: 'sig' };
  let jwksRequests = 0;
  const issuer = 'https://rotate.example';
  const fetchImpl = async (url) => {
    if (url.endsWith('/.well-known/openid-configuration')) return new Response(JSON.stringify({
      issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`,
      jwks_uri: `${issuer}/jwks`, id_token_signing_alg_values_supported: ['RS256'],
    }), { status: 200 });
    if (url === `${issuer}/jwks`) {
      jwksRequests += 1;
      return new Response(JSON.stringify({ keys: [jwksRequests === 1 ? firstJwk : rotatedJwk] }), { status: 200 });
    }
    throw new Error('unexpected endpoint');
  };
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: issuer, aud: CLIENT_ID, sub: 'rotated-user', iat: now, exp: now + 60, nonce: 'rotation-nonce' };
  const token = signToken(rotated.privateKey, 'RS256', claims, 'new-key');
  const result = await verifyIdTokenForConfig({ issuer, clientId: CLIENT_ID }, token, { nonce: claims.nonce, fetchImpl });
  assert.equal(result.sub, 'rotated-user');
  assert.equal(jwksRequests, 2);
});

test('ID token skew permits sixty seconds and userinfo subject/email verification are strict', () => {
  const pair = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = pair.publicKey.export({ format: 'jwk' });
  jwk.kid = 'unit-kid';
  jwk.alg = 'RS256';
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: 'https://issuer.example', aud: CLIENT_ID, sub: 'subject-2', iat: now, exp: now - 60, nonce: 'n' };
  const token = signToken(pair.privateKey, 'RS256', claims);
  const options = { issuer: claims.iss, clientId: CLIENT_ID, nonce: 'n', jwks: { keys: [jwk] }, now: now * 1000 };
  assert.equal(verifyIdToken(token, options).sub, claims.sub);
  assert.throws(() => verifyIdToken(token, { ...options, now: (now + 1) * 1000 }), (error) => error.reason === 'invalid_id_token');
  assert.throws(() => identityFromClaims(claims, { sub: 'somebody-else', email: 'admin@example.test', email_verified: true }), (error) => error.reason === 'invalid_id_token');
  const changedEmail = identityFromClaims({ ...claims, email: 'old@example.test', email_verified: true }, { sub: claims.sub, email: 'new@example.test' });
  assert.equal(changedEmail.emailVerified, false);
  assert.equal(changedEmail.email, 'new@example.test');
});

test('mock provider tampering modes produce invalid ID tokens and provider failures', async (t) => {
  resetCaches();
  const idp = await startMockIdp();
  t.after(() => idp.stop());
  const config = { issuer: idp.issuer, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, scope: 'openid profile email' };
  const discovery = await discover(idp.issuer, { allowInsecureHttp: true });
  const pkce = createPkce();
  const tx = createTransaction();
  const authorize = async () => {
    const url = buildAuthorizationUrl(config, {
      redirectUri: 'http://localhost/callback', state: tx.state, nonce: tx.nonce,
      codeChallenge: pkce.challenge, authorizationEndpoint: discovery.authorizationEndpoint,
    });
    const response = await fetch(url, { redirect: 'manual' });
    return new URL(response.headers.get('location'));
  };
  const exchange = (callback) => exchangeCode(config, {
    code: callback.searchParams.get('code'), codeVerifier: pkce.verifier,
    redirectUri: 'http://localhost/callback', tokenEndpoint: discovery.tokenEndpoint,
  });

  for (const mode of ['wrongNonce', 'wrongAud', 'wrongIss', 'expired', 'badSignature']) {
    idp.setTamper(mode);
    const callback = await authorize();
    const token = await exchange(callback);
    await assert.rejects(verifyIdTokenForConfig(config, token.id_token, { nonce: tx.nonce, allowInsecureHttp: true }), (error) => error.reason === 'invalid_id_token');
  }
  idp.setTamper('providerError');
  const failed = await authorize();
  assert.equal(failed.searchParams.get('error'), 'access_denied');
});
