'use strict';

const { bailWithoutDatabase } = require('./helpers/db');

if (bailWithoutDatabase()) return;

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./helpers/server');

test('health exposes the version and default CORS keeps bearer clients compatible', async () => {
  const server = await startServer();
  try {
    const response = await fetch(server.base + '/api/health');
    const body = await response.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.version, require('../package.json').version);
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  } finally { await server.stop(); }
});

test('version override and explicit CORS allowlist apply to API and preflight', async () => {
  const server = await startServer({ APP_VERSION: 'test-version' }, {
    settings: { access: { corsOrigins: ['https://allowed.example', 'https://other.example'] } },
  });
  try {
    const response = await fetch(server.base + '/api/health', { headers: { Origin: 'https://allowed.example' } });
    assert.equal((await response.json()).version, 'test-version');
    assert.equal(response.headers.get('access-control-allow-origin'), 'https://allowed.example');
    assert.equal(response.headers.get('vary'), 'Origin');
    const denied = await fetch(server.base + '/api/health', { headers: { Origin: 'https://denied.example' } });
    assert.equal(denied.headers.get('access-control-allow-origin'), null);
    const preflight = await fetch(server.base + '/api/auth/login', { method: 'OPTIONS', headers: { Origin: 'https://other.example' } });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://other.example');
  } finally { await server.stop(); }
});
