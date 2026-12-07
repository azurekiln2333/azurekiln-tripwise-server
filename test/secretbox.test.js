'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
process.env.TEST_TMP_DIR = 'E:/MyNewProjects/Temp/azurekiln-tripwise-server-tw-sso-oidc-20261202';
const { makeTempDir, recycleTempDir } = require('./helpers/server');

const secretboxPath = path.resolve(__dirname, '../src/secretbox.js');
// 子进程超时：脚本异常时不退出会让整个测试文件挂死。
const SPAWN_OPTIONS = { encoding: 'utf8', timeout: 90000, killSignal: 'SIGKILL' };
let config;
const originalKey = process.env.SETTINGS_ENCRYPTION_KEY;
const withEnvKey = (key, fn) => {
  process.env.SETTINGS_ENCRYPTION_KEY = key;
  if (config) config.settingsEncryptionKey = key;
  try { return fn(); } finally {
    if (originalKey === undefined) delete process.env.SETTINGS_ENCRYPTION_KEY;
    else process.env.SETTINGS_ENCRYPTION_KEY = originalKey;
    if (config) config.settingsEncryptionKey = originalKey || '';
  }
};

test('secretbox encrypts and decrypts with a 32-byte hex key', () => {
  config = require('../src/config');
  withEnvKey('ab'.repeat(32), () => {
    const secretbox = require('../src/secretbox');
    const boxed = secretbox.encrypt('secret with spaces + & =');
    assert.match(boxed, /^v1:[\w-]+:[\w-]+:[\w-]+$/);
    assert.notEqual(boxed, secretbox.encrypt('secret with spaces + & ='));
    assert.equal(secretbox.decrypt(boxed), 'secret with spaces + & =');
    assert.deepEqual(secretbox.keyStatus(), { configured: true, source: 'env' });
  });
});

test('secretbox accepts base64 keys and rejects invalid lengths', () => {
  withEnvKey(Buffer.alloc(32, 7).toString('base64'), () => {
    const { encrypt, decrypt } = require('../src/secretbox');
    assert.equal(decrypt(encrypt('secret')), 'secret');
  });
  withEnvKey('not-a-valid-key', () => {
    const { encrypt } = require('../src/secretbox');
    assert.throws(() => encrypt('secret'), /32-byte hex or base64/);
  });
});

test('secretbox detects ciphertext and authentication-tag tampering', () => {
  withEnvKey('cd'.repeat(32), () => {
    const { encrypt, decrypt } = require('../src/secretbox');
    const boxed = encrypt('sensitive');
    const [, iv, tag, ciphertext] = boxed.split(':');
    const changed = `${ciphertext[0] === 'A' ? 'B' : 'A'}${ciphertext.slice(1)}`;
    assert.throws(() => decrypt(`v1:${iv}:${tag}:${changed}`), /Unable to decrypt/);
    const tamperedTag = Buffer.from(tag, 'base64url');
    tamperedTag[0] ^= 1;
    assert.throws(() => decrypt(`v1:${iv}:${tamperedTag.toString('base64url')}:${ciphertext}`), /Unable to decrypt/);
    assert.throws(() => decrypt('invalid'), /Unable to decrypt/);
  });
});

test('secretbox reports lost master-key recovery rather than silently generating a replacement', (t) => {
  config = require('../src/config');
  const dataDir = makeTempDir('secretbox-missing-');
  t.after(() => recycleTempDir(dataDir));
  const env = { ...process.env, DATA_DIR: dataDir, SETTINGS_ENCRYPTION_KEY: '' };
  const create = spawnSync(process.execPath, ['-e', `process.env.DATA_DIR=${JSON.stringify(dataDir)}; process.env.SETTINGS_ENCRYPTION_KEY=''; const box=require(${JSON.stringify(secretboxPath)}); process.stdout.write(box.encrypt('persisted'));`], { ...SPAWN_OPTIONS, env });
  assert.equal(create.status, 0, create.stderr);
  const keyFile = path.join(dataDir, 'master.key');
  require('node:fs').renameSync(keyFile, `${keyFile}.backup`);
  const decrypt = spawnSync(process.execPath, ['-e', `process.env.DATA_DIR=${JSON.stringify(dataDir)}; process.env.SETTINGS_ENCRYPTION_KEY=''; const box=require(${JSON.stringify(secretboxPath)}); try { box.decrypt(${JSON.stringify(create.stdout)}); process.exit(2); } catch (error) { process.stdout.write(error.message); }`], { ...SPAWN_OPTIONS, env });
  assert.equal(decrypt.status, 0, decrypt.stderr);
  assert.match(decrypt.stdout, /restore DATA_DIR\/master\.key/);
  require('node:fs').renameSync(`${keyFile}.backup`, keyFile);
});

test('secretbox provisions a protected master key under DATA_DIR when env key is absent', (t) => {
  config = require('../src/config');
  const dataDir = makeTempDir('secretbox-');
  t.after(() => recycleTempDir(dataDir));
  const script = `
    const fs = require('node:fs');
    const box = require(${JSON.stringify(secretboxPath)});
    const ciphertext = box.encrypt('file-backed secret');
    if (box.decrypt(ciphertext) !== 'file-backed secret') process.exit(2);
    const key = fs.readFileSync(require('node:path').join(process.env.DATA_DIR, 'master.key'));
    if (key.length !== 32) process.exit(3);
    process.stdout.write(box.keyStatus().source);
  `;
  const result = spawnSync(process.execPath, ['-e', script], {
    ...SPAWN_OPTIONS,
    env: { ...process.env, DATA_DIR: dataDir, SETTINGS_ENCRYPTION_KEY: '' },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, 'file');
  if (process.platform !== 'win32') {
    const fs = require('node:fs');
    assert.equal(fs.statSync(path.join(dataDir, 'master.key')).mode & 0o777, 0o600);
  }
});
