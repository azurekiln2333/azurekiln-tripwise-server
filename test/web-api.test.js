'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadApi, response } = require('./helpers/web-sandbox');

const healthy = () => response(200, { status: 'ok', service: 'tripwise', authMode: 'local' });

test('browser sandbox loads the client and connects to a healthy API', async () => {
  const { TW, requests } = loadApi({ fetchImpl: healthy });
  assert.equal((await TW.connect()).mode, 'remote');
  assert.equal(requests[0].url, 'http://localhost:8787/api/health');
  assert.equal(TW.session(), null);
  assert.equal(typeof TW.sso.get, 'function'); // Keep the old admin compatible until C5.
});

test('http pages use their own origin and ignore a stale saved base', async () => {
  const { TW, requests, localStorage } = loadApi({ href: 'https://trip.example.com/', fetchImpl: healthy,
    storage: { 'tw.base': JSON.stringify('http://localhost:8787') } });
  const c = await TW.connect();
  assert.equal(c.base, 'https://trip.example.com');
  assert.equal(c.sameOrigin, true);
  assert.equal(c.explicitBase, false);
  assert.equal(requests[0].url, c.base + '/api/health');
  assert.equal(JSON.parse(localStorage.getItem('tw.base')), 'http://localhost:8787');
});

test('only an explicit api override is saved', async () => {
  const { TW, localStorage } = loadApi({ href: 'https://trip.example.com/?api=https%3A%2F%2Fapi.example.com%2F', fetchImpl: healthy });
  const c = await TW.connect();
  assert.equal(c.base, 'https://api.example.com');
  assert.equal(c.explicitBase, true);
  assert.equal(c.sameOrigin, false);
  assert.equal(JSON.parse(localStorage.getItem('tw.base')), c.base);
});

test('an unreachable http service stays offline without touching demo data', async () => {
  const { TW, localStorage } = loadApi({ href: 'https://trip.example.com/', fetchImpl: async () => { throw new Error('unreachable'); },
    storage: { 'tw.session.demo': JSON.stringify({ access_token: 'demo-old' }) } });
  const before = localStorage.snapshot();
  assert.equal((await TW.connect()).mode, 'offline');
  assert.equal(TW.session(), null);
  await assert.rejects(TW.get('/api/trips'), { code: 'offline', status: 0 });
  assert.deepEqual(localStorage.snapshot(), before);
});

test('demo requires a query or a tab-scoped explicit opt-in', async () => {
  const api = loadApi({ href: 'https://trip.example.com/?demo=1' });
  assert.equal((await api.TW.connect()).mode, 'demo');
  assert.equal(api.requests.length, 0);
  api.context.fetch = async () => healthy();
  assert.equal((await api.TW.leaveDemo()).mode, 'remote');
  assert.equal(api.location.search, '');
  assert.equal((await api.TW.useDemo()).mode, 'demo');
  assert.equal(api.sessionStorage.getItem('tw.demo.optin'), '1');
  assert.equal(api.localStorage.getItem('tw.demo.optin'), null);
  assert.equal((await api.TW.leaveDemo()).mode, 'remote');
});

test('a local file may enter demo when localhost is unreachable', async () => {
  const { TW, requests } = loadApi({ href: 'file:///C:/web/index.html' });
  assert.equal((await TW.connect()).mode, 'demo');
  assert.equal(requests[0].url, 'http://localhost:8787/api/health');
});
