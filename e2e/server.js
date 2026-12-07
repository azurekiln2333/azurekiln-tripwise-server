'use strict';

// Playwright 管理这个进程；它只使用与现有集成测试相同的隔离库/临时目录 helper。
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startServer } = require('../test/helpers/server');
const { startAiStub } = require('./ai-stub');
const account = require('./account');

let app;
let stub;
let stopping;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tripwise-e2e-'));

function stop(code = 0) {
  if (stopping) return stopping;
  stopping = (async () => {
    try { if (app) await app.stop(); }
    finally {
      if (stub) await stub.stop();
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  })().then(() => process.exit(code), () => process.exit(1));
  return stopping;
}
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => stop());

async function main() {
  stub = await startAiStub();
  app = await startServer({
    HOST: '127.0.0.1', PORT: '17652', DATA_DIR: dataDir,
    SETTINGS_ENCRYPTION_KEY: 'ab'.repeat(32),
    seed: { admins: [account] },
  });
  async function api(method, url, body, token) {
    const response = await fetch(app.base + url, {
      method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`E2E setup failed: ${method} ${url} (${response.status})`);
    return response.json();
  }
  const login = await api('POST', '/api/auth/login', { account: account.account, password: account.password });
  await api('PUT', '/api/admin/settings/ai', {
    baseUrl: stub.base, model: 'e2e-model', apiKey: 'e2e-only-key', timeoutMs: 1000,
  }, login.access_token);
  stub.markReady();
  console.log('E2E application and AI stub ready');
}
main().catch((error) => { console.error(error.message); stop(1); });
