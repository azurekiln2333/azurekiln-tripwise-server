'use strict';

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const repo = path.resolve(__dirname, '../..');

function makeTempDir(prefix = 'server-') {
  const root = process.env.TEST_TMP_DIR || (process.platform === 'win32'
    ? `E:/MyNewProjects/Temp/azurekiln-tripwise-server-validation-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`
    : os.tmpdir());
  fs.mkdirSync(root, { recursive: true });
  return fs.mkdtempSync(path.join(root, prefix));
}

function recycleTempDir(directory) {
  if (!fs.existsSync(directory)) return;
  if (process.platform === 'win32') {
    const bin = 'E:/MyNewProjects/Temp/ARecyclerBin';
    fs.mkdirSync(bin, { recursive: true });
    fs.renameSync(directory, path.join(bin, `tripwise-${path.basename(directory)}-${Date.now()}`));
  } else fs.rmSync(directory, { recursive: true, force: true });
}

/**
 * @param {object} extraEnv 额外环境变量；特殊键 `seed` 不进环境，而是传给 seedDataDir
 *   在启动前预置管理员 / 面板设置，例如 `{ seed: { admins: [{ account, password }] } }`。
 * @param {object|null} initialData 直接写入自建 dataDir 的 db.json 初始内容。
 */
async function startServer(extraEnv = {}, initialData = null) {
  const { seed, ...env } = extraEnv;
  extraEnv = env;
  // dataDir 仍是本函数自建、由 stop() 回收的临时目录；调用方传入的 DATA_DIR 由调用方自己回收。
  const dataDir = makeTempDir();
  if (initialData) fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify(initialData));
  if (seed) {
    require('./seed').seedDataDir(extraEnv.DATA_DIR || dataDir, { ...seed, env: { ...extraEnv, ...(seed.env || {}) } });
  }
  const child = spawn(process.execPath, [path.join(repo, 'src/server.js')], {
    cwd: repo,
    env: {
      ...process.env, HOST: '127.0.0.1', PORT: '0', DATA_DIR: dataDir,
      OAUTH2_TOKEN_URL: '',
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  let errors = '';
  child.stderr.on('data', (chunk) => { errors += chunk; });
  let stopping;
  function stop() {
    if (!stopping) stopping = (async () => {
      if (child.exitCode === null && child.signalCode === null) {
        await new Promise((resolve) => {
          child.once('exit', resolve);
          child.kill();
        });
      }
      recycleTempDir(dataDir);
    })();
    return stopping;
  }
  try {
    const base = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Server startup timed out: ${errors}`)), 10000);
      child.once('error', (err) => { clearTimeout(timer); reject(err); });
      child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`Server exited ${code}: ${errors}`)); });
      child.stdout.on('data', (chunk) => {
        output += chunk;
        const found = output.match(/listening on http:\/\/localhost:(\d+)/);
        if (found) { clearTimeout(timer); resolve(`http://127.0.0.1:${found[1]}`); }
      });
    });
    return { base, child, dataDir, stop, output: () => output };
  } catch (err) { await stop(); throw err; }
}

module.exports = { startServer, makeTempDir, recycleTempDir };
