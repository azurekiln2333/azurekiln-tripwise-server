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
