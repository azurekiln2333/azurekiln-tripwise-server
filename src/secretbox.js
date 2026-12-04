'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');

const PREFIX = 'v1';
const IV_BYTES = 12;
const TAG_BYTES = 16;

function parseEnvironmentKey(value) {
  if (!value) return null;
  if (/^[\da-fA-F]{64}$/.test(value)) return Buffer.from(value, 'hex');

  // Accept canonical standard or URL-safe base64, with optional padding.
  if (!/^[A-Za-z\d+/_-]+={0,2}$/.test(value)) {
    throw new Error('SETTINGS_ENCRYPTION_KEY must be 32-byte hex or base64');
  }
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const bytes = Buffer.from(normalized, 'base64');
  if (bytes.length !== 32 || bytes.toString('base64').replace(/=+$/, '') !== normalized.replace(/=+$/, '')) {
    throw new Error('SETTINGS_ENCRYPTION_KEY must be 32-byte hex or base64');
  }
  return bytes;
}

function readFileKey({ createIfMissing = false } = {}) {
  const directory = config.dataDir;
  const filename = path.join(directory, 'master.key');
  try {
    const key = fs.readFileSync(filename);
    if (key.length !== 32) throw new Error('DATA_DIR/master.key must contain exactly 32 bytes');
    return key;
  } catch (error) {
    if (error.code !== 'ENOENT' || !createIfMissing) {
      if (error.code === 'ENOENT') throw new Error('DATA_DIR/master.key is missing; restore the original encryption key');
      throw error;
    }
  }

  fs.mkdirSync(directory, { recursive: true });
  const key = crypto.randomBytes(32);
  let fd;
  try {
    fd = fs.openSync(filename, 'wx', 0o600);
    fs.writeFileSync(fd, key);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    if (process.platform !== 'win32') fs.chmodSync(filename, 0o600);
    return key;
  } catch (error) {
    if (fd !== undefined) fs.closeSync(fd);
    if (error.code !== 'EEXIST') throw error;
    const existing = fs.readFileSync(filename);
    if (existing.length !== 32) throw new Error('DATA_DIR/master.key must contain exactly 32 bytes');
    return existing;
  }
}

function resolveKey(createIfMissing = false) {
  const configured = parseEnvironmentKey(config.settingsEncryptionKey);
  return configured || readFileKey({ createIfMissing });
}

function encrypt(plain) {
  if (typeof plain !== 'string') throw new TypeError('Secret must be a string');
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', resolveKey(true), iv);
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [PREFIX, iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), ciphertext.toString('base64url')].join(':');
}

function decrypt(boxed) {
  try {
    if (typeof boxed !== 'string') throw new Error('invalid ciphertext');
    const parts = boxed.split(':');
    if (parts.length !== 4 || parts[0] !== PREFIX) throw new Error('invalid ciphertext');
    const [, ivText, tagText, ciphertextText] = parts;
    if (!/^[A-Za-z\d_-]+$/.test(ivText) || !/^[A-Za-z\d_-]+$/.test(tagText) || (ciphertextText && !/^[A-Za-z\d_-]+$/.test(ciphertextText))) {
      throw new Error('invalid ciphertext');
    }
    const iv = Buffer.from(ivText, 'base64url');
    const tag = Buffer.from(tagText, 'base64url');
    const ciphertext = Buffer.from(ciphertextText, 'base64url');
    if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) throw new Error('invalid ciphertext');
    const decipher = crypto.createDecipheriv('aes-256-gcm', resolveKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch (error) {
    const recovery = 'Unable to decrypt SSO client secret; restore DATA_DIR/master.key or the original SETTINGS_ENCRYPTION_KEY';
    const wrapped = new Error(recovery);
    wrapped.cause = error;
    throw wrapped;
  }
}

function keyStatus() {
  try {
    const fromEnvironment = parseEnvironmentKey(config.settingsEncryptionKey);
    if (!fromEnvironment) readFileKey();
    return { configured: true, source: fromEnvironment ? 'env' : 'file' };
  } catch (_) {
    return { configured: false, source: 'invalid' };
  }
}

module.exports = { encrypt, decrypt, keyStatus };
