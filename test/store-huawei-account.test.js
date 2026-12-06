'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
/**
 * 两个只差大小写的华为 unionId 必须得到两个不同用户。
 *
 * createUser 会把账号转小写，`huawei:AbC` 与 `huawei:abc` 是同一个账号：
 * 内存里 findUserByHuaweiId 找不到第二个身份，提交时撞唯一索引 → fail-stop。
 * 在进程内调用路由处理器：华为上游用假的 exchangeAuthorizationCode 代替，其余全部是真实代码路径
 * （包括 db 写入与 verify 模式的全量对比）。
 */
const { databaseOrSkip, bailWithoutDatabase, createDatabase } = require('./helpers/db');

if (bailWithoutDatabase()) return;

process.env.SETTINGS_ENCRYPTION_KEY = 'ab'.repeat(32);
process.env.DATA_DIR = require('./helpers/server').makeTempDir('huawei-account-');

const huawei = require('../src/huawei');
const db = require('../src/db');
const routes = require('../src/routes/auth');

let database = null;
test.before(async (t) => {
  if (!databaseOrSkip(t)) return;
  database = await createDatabase();
  process.env.DATABASE_URL = database.url;
  await db.init();
  const admin = db.createUser({ account: 'admin@example.com', nickname: '管理员', role: 'admin' });
  db.load().settings.huawei = {
    clientId: 'client-a',
    clientSecretEnc: require('../src/secretbox').encrypt('dummy-huawei-secret-value'),
    tokenUrl: 'https://huawei.example.test/token',
    userInfoUrl: 'https://huawei.example.test/userinfo',
    updatedAt: null,
  };
  db.saveUser(admin);
  await db.flush();
});
test.after(async () => {
  if (!database) return;
  await db.close().catch(() => {});
  await database.drop().catch(() => {});
  require('./helpers/server').recycleTempDir(process.env.DATA_DIR);
});

const handlers = {};
routes.registerRoutes({
  get: (route, fn) => { handlers[route] = fn; },
  post: (route, fn) => { handlers[route] = fn; },
});

/** 用假的华为身份跑一次 /api/auth/huawei。 */
async function huaweiLogin(identity) {
  const original = huawei.exchangeAuthorizationCode;
  huawei.exchangeAuthorizationCode = async () => identity;
  const result = { status: null, body: undefined };
  try {
    await handlers['/api/auth/huawei']({
      req: { headers: {} }, body: { authorizationCode: 'dummy-code' },
      json(status, body) { result.status = status; result.body = body; },
    });
  } finally {
    huawei.exchangeAuthorizationCode = original;
  }
  await db.flush();
  return result;
}

test('huawei logins whose ids differ only in case create two users without stopping', async (t) => {
  if (!databaseOrSkip(t)) return;
  const first = await huaweiLogin({ unionId: 'AbC123', openId: 'open-1', nickname: '华为用户' });
  assert.equal(first.status, 200, JSON.stringify(first.body));
  const second = await huaweiLogin({ unionId: 'abc123', openId: 'open-2', nickname: '华为用户二' });
  assert.equal(second.status, 200, JSON.stringify(second.body));
  assert.notEqual(first.body.user.id, second.body.user.id, 'case-only id differences must map to two users');
  assert.notEqual(first.body.user.account, second.body.user.account);
  assert.equal(db.isFailed(), false);
  // 重启（重新载入）后两条身份仍各自可登录。
  await db.reload();
  assert.ok(db.findUserByHuaweiId('AbC123', 'open-1'));
  assert.ok(db.findUserByHuaweiId('abc123', 'open-2'));
});
