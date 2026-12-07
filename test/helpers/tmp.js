'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function tempRoot() {
  return process.env.TEST_TMP_DIR || (process.platform === 'win32'
    ? `E:/MyNewProjects/Temp/azurekiln-tripwise-server-validation-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`
    : os.tmpdir());
}

function makeTempDir(prefix = 'server-') {
  const root = tempRoot();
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
 * 测试进程自己 require src/config / secretbox 时，会在 DATA_DIR 建目录并写 .dev-jwt-secret、master.key。
 * DATA_DIR 缺省是仓库里的 data/，所以测试辅助模块一加载就把它指到临时目录（只设路径，
 * 真正用到时由 config 创建），进程退出时回收，仓库目录保持干净。
 */
function useTempDataDir() {
  if (process.env.DATA_DIR) return;
  const directory = path.join(tempRoot(), `data-${process.pid}-${Date.now()}`);
  process.env.DATA_DIR = directory;
  process.once('exit', () => {
    try { recycleTempDir(directory); } catch (_) { /* 尽力回收 */ }
  });
}

module.exports = { makeTempDir, recycleTempDir, useTempDataDir };
