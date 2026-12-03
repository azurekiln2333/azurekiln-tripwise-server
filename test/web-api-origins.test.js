'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const repo = path.resolve(__dirname, '..');
const configPath = path.join(repo, 'src/config.js');

function loadConfig(webApiOrigins) {
  delete require.cache[require.resolve(configPath)];
  const previous = process.env.WEB_API_ORIGINS;
  if (webApiOrigins === undefined) delete process.env.WEB_API_ORIGINS;
  else process.env.WEB_API_ORIGINS = webApiOrigins;
  try { return require(configPath); }
  finally {
    if (previous === undefined) delete process.env.WEB_API_ORIGINS;
    else process.env.WEB_API_ORIGINS = previous;
    delete require.cache[require.resolve(configPath)];
  }
}

test('unset WEB_API_ORIGINS keeps same-origin only', () => {
  assert.deepEqual(loadConfig(undefined).webApiOrigins, []);
  assert.deepEqual(loadConfig('').webApiOrigins, []);
  assert.deepEqual(loadConfig('  ,  ').webApiOrigins, []);
});

test('WEB_API_ORIGINS trims, normalizes a root slash and deduplicates', () => {
  assert.deepEqual(
    loadConfig(' https://api.example.test , http://127.0.0.1:18787/ ,https://api.example.test ').webApiOrigins,
    ['https://api.example.test', 'http://127.0.0.1:18787'],
  );
  // 默认端口按 URL 规范规范化，去重仍然生效
  assert.deepEqual(loadConfig('https://api.example.test:443,https://api.example.test').webApiOrigins,
    ['https://api.example.test']);
});

test('WEB_API_ORIGINS rejects credentials, paths, wildcards, query, hash and bad protocols', () => {
  for (const value of [
    'https://user:password@api.example.test',
    'https://user@api.example.test',
    'https://api.example.test/path',
    'https://api.example.test/v1',
    'https://*.example.test',
    'https://api.exam*ple.test',
    'https://api.example.test?redirect=1',
    'https://api.example.test#frag',
    'ftp://api.example.test',
    'ws://api.example.test',
    'api.example.test',
    '//api.example.test',
    'not a url',
  ]) {
    assert.throws(() => loadConfig(value), /WEB_API_ORIGINS must contain only HTTP\(S\) origins/, value);
  }
});

test('invalid WEB_API_ORIGINS never echoes the rejected value', () => {
  try {
    loadConfig('https://secret-token-value@api.example.test/path');
    assert.fail('expected configuration to be rejected');
  } catch (err) {
    assert.equal(err.message, 'WEB_API_ORIGINS must contain only HTTP(S) origins');
    assert.ok(!err.message.includes('secret-token-value'));
  }
});
