'use strict';

const { bailWithoutDatabase } = require('./helpers/db');

if (bailWithoutDatabase()) return;

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { makeTempDir, recycleTempDir } = require('./helpers/server');

const directory = makeTempDir('origin-settings-');
process.env.DATA_DIR = directory;
const { parseWebApiOrigins } = require('../src/app-settings');
after(() => recycleTempDir(directory));

test('empty origin lists keep same-origin only', () => {
  assert.deepEqual(parseWebApiOrigins([]), []);
});

test('origin lists trim, normalize a root slash and deduplicate', () => {
  assert.deepEqual(
    parseWebApiOrigins([' https://api.example.test ', 'http://127.0.0.1:18787/', 'https://api.example.test']),
    ['https://api.example.test', 'http://127.0.0.1:18787'],
  );
  assert.deepEqual(parseWebApiOrigins(['https://api.example.test:443', 'https://api.example.test']), ['https://api.example.test']);
});

test('origin settings reject credentials, paths, wildcards, query, hash and bad protocols', () => {
  for (const value of [
    'https://user:dummy@api.example.test', 'https://user@api.example.test',
    'https://api.example.test/path', 'https://api.example.test/v1',
    'https://*.example.test', 'https://api.exam*ple.test',
    'https://api.example.test?redirect=1', 'https://api.example.test#frag',
    'ftp://api.example.test', 'ws://api.example.test', 'api.example.test',
    '//api.example.test', 'not a url', '',
  ]) assert.throws(() => parseWebApiOrigins([value]), (error) => error.code === 'invalid_request' && Boolean(error.fields.webApiOrigins));
});

test('invalid origin errors never echo the rejected value', () => {
  assert.throws(() => parseWebApiOrigins(['https://dummy-private-value@api.example.test/path']), (error) => {
    assert.ok(!JSON.stringify(error).includes('dummy-private-value'));
    assert.ok(!error.message.includes('dummy-private-value'));
    return true;
  });
  assert.throws(() => parseWebApiOrigins(['https://*.c-ctrip.com'], 'webImageOrigins'), (error) => {
    assert.equal(error.code, 'invalid_request');
    assert.ok(Boolean(error.fields.webImageOrigins));
    return true;
  });
});
