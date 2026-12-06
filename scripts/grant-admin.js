'use strict';

const crypto = require('node:crypto');
const config = require('../src/config');
const { openStore } = require('../src/store');

function usage() {
  console.error('用法: node scripts/grant-admin.js <account>');
  console.error('说明: 直接写入 DATABASE_URL 指向的数据库；服务运行时（持实例锁）会被拒绝，请先停服务。');
}

async function grantAdmin(account) {
  const key = String(account || '').trim().toLowerCase();
  if (!key) throw new Error('账号不能为空');
  const store = openStore(config.databaseUrl, { logger: console });
  await store.connect({ timeoutMs: config.databaseConnectTimeoutMs, retryMs: 2000 });
  try {
    await store.lock();
    await store.migrate();
    const data = await store.readAll();
    const user = data.users.find((item) => String(item.account || '').trim().toLowerCase() === key);
    if (!user) throw new Error(`用户不存在: ${key}`);
    const now = new Date(Math.max(Date.now(), (Date.parse(user.tokensValidAfter) || 0) + 1)).toISOString();
    user.role = 'admin';
    user.disabled = false;
    user.updatedAt = now;
    user.tokensValidAfter = now;

    const event = {
      id: crypto.randomUUID(), at: now,
      actor: { id: 'system', account: 'grant-admin' }, action: 'user.update',
      target: { type: 'user', id: user.id, label: user.account },
      detail: '离线恢复管理员权限并启用账号',
    };
    await store.write({
      users: { set: [user], del: [] },
      events: { set: [event], del: data.events.slice(999).map((item) => item.id) },
    });
    return user;
  } finally {
    await store.close();
  }
}

if (require.main === module) {
  const account = process.argv[2];
  if (!account || process.argv.length !== 3) {
    usage();
    process.exitCode = 2;
  } else {
    grantAdmin(account).then((user) => {
      console.log(`已授予 ${user.account} 管理员权限并启用账号（已直接提交到数据库）。`);
    }).catch((error) => {
      console.error(`授权失败: ${error.message}`);
      process.exitCode = 1;
    });
  }
}

module.exports = { grantAdmin };
