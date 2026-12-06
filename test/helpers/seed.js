'use strict';

const { spawnSync } = require('node:child_process');
const path = require('node:path');

const repo = path.resolve(__dirname, '../..');

/**
 * 启动服务前预置 db.json：管理员账号与面板设置（替代已移除的 ADMIN_ACCOUNTS / SSO 环境变量）。
 * 在子进程里用真实的 db / passwords / sso-config 写入，密钥走 secretbox 加密，与面板保存一致。
 *
 * @param {string} dataDir 服务将使用的 DATA_DIR
 * @param {object} options
 * @param {{account:string,password:string,nickname?:string}[]} [options.admins] 预置的本地管理员
 * @param {object} [options.sso] 传给 SSO 存储 validate 的面板输入（含 clientSecret 明文）
 * @param {object} [options.env] 额外环境变量（例如 OIDC_ALLOW_INSECURE_HTTP、SETTINGS_ENCRYPTION_KEY）
 */
function seedDataDir(dataDir, { admins = [], sso = null, env = {} } = {}) {
  const script = `
    const db = require('./src/db');
    const passwords = require('./src/passwords');
    const input = JSON.parse(process.argv[1]);
    (async () => {
      for (const admin of input.admins) {
        if (db.findUserByAccount(admin.account)) continue;
        db.createUser({ account: admin.account, nickname: admin.nickname || '管理员',
          passwordHash: await passwords.hashPassword(admin.password), source: 'local', role: 'admin' });
      }
      if (input.sso) {
        const ssoConfig = require('./src/sso-config');
        const current = db.load().settings.sso;
        db.load().settings.sso = ssoConfig.validate(input.sso, ssoConfig.normalizeStored(current));
      }
      db.saveNow();
    })().catch((err) => { console.error(err); process.exit(1); });
  `;
  const result = spawnSync(process.execPath, ['-e', script, JSON.stringify({ admins, sso })], {
    cwd: repo,
    env: { ...process.env, DATA_DIR: dataDir, ...env },
    encoding: 'utf8',
  });
  if (result.status !== 0) throw new Error(`seedDataDir failed: ${result.stderr || result.stdout}`);
}

module.exports = { seedDataDir };
