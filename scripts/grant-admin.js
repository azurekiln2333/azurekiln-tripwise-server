'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function usage() {
  console.error('用法: node scripts/grant-admin.js <account>');
  console.error('警告: 必须先停止 Tripwise 服务再执行。运行中的服务可能在退出保存时覆盖此离线修改。');
}

function grantAdmin(account, dbFile) {
  if (!fs.existsSync(dbFile)) throw new Error(`数据库文件不存在: ${dbFile}`);
  const data = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
  if (!data || typeof data !== 'object' || Array.isArray(data) || !Array.isArray(data.users)) {
    throw new Error('数据库文件格式无效或缺少 users 列表');
  }
  const key = account.trim().toLowerCase();
  const user = data.users.find((item) => String(item.account || '').trim().toLowerCase() === key);
  if (!user) throw new Error(`用户不存在: ${key}`);
  const now = new Date(Math.max(Date.now(), (Date.parse(user.tokensValidAfter) || 0) + 1)).toISOString();
  user.role = 'admin';
  user.disabled = false;
  user.updatedAt = now;
  user.tokensValidAfter = now;
  if (!Array.isArray(data.events)) data.events = [];
  data.events.unshift({
    id: crypto.randomUUID(), at: now,
    actor: { id: 'system', account: 'grant-admin' }, action: 'user.update',
    target: { type: 'user', id: user.id, label: user.account }, detail: '离线恢复管理员权限并启用账号',
  });
  data.events.length = Math.min(data.events.length, 1000);
  const temporary = `${dbFile}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(data, null, 1), { mode: 0o600, flag: 'wx' });
  // 重命名失败时保留临时快照，供运维恢复；原文件不受影响。
  fs.renameSync(temporary, dbFile);
  return user;
}

if (require.main === module) {
  const account = process.argv[2];
  if (!account || process.argv.length !== 3) {
    usage();
    process.exitCode = 2;
  } else {
    try {
      console.error('警告: 必须先停止 Tripwise 服务，不能在运行中的容器内 exec 后 restart。');
      const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
      const user = grantAdmin(account, path.join(dataDir, 'db.json'));
      console.log(`已离线授予 ${user.account} 管理员权限并启用账号。请在重新启动服务前确认数据文件已安全写入。`);
    } catch (error) {
      console.error(`授权失败: ${error.message}`);
      process.exitCode = 1;
    }
  }
}

module.exports = { grantAdmin };
