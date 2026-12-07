'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { databaseOrSkip, createDatabase, bailWithoutDatabase } = require('./helpers/db');

if (bailWithoutDatabase()) return;


const db = require('../src/db');
const { OidcError } = require('../src/oidc');
const ssoUsers = require('../src/sso-users');

const ISSUER = 'https://id.example.test/realms/tripwise';

let database = null;
test.before(async (t) => {
  if (!databaseOrSkip(t)) return;
  database = await createDatabase();
  process.env.DATABASE_URL = database.url;
  await db.init();
});

test.after(async () => {
  if (!database) return;
  await db.close().catch(() => {});
  await database.drop().catch(() => {});
});

function identity(overrides = {}) {
  return {
    issuer: ISSUER,
    subject: 'subject-1',
    email: 'alice@corp.test',
    emailVerified: true,
    name: 'Alice',
    username: 'alice',
    ...overrides,
  };
}

function cfg(overrides = {}) {
  return {
    providerName: '统一身份认证',
    autoCreateUsers: true,
    allowedEmailDomains: [],
    adminSubjects: [],
    adminEmails: [],
    ...overrides,
  };
}

function assertReason(reason, fn) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof OidcError, `expected OidcError, got ${error && error.name}`);
    assert.equal(error.reason, reason);
    return true;
  });
}

test('首次登录按 (issuer, subject) 新建 sso 用户', () => {
  const audits = [];
  const { user, created } = ssoUsers.upsertSsoUser(identity(), cfg(), { audit: (entry) => audits.push(entry) });
  assert.equal(created, true);
  assert.equal(user.source, 'sso');
  assert.equal(user.account, 'sso:alice');
  assert.equal(user.nickname, 'Alice');
  assert.equal(user.email, 'alice@corp.test');
  assert.equal(user.ssoIssuer, ISSUER);
  assert.equal(user.ssoSubject, 'subject-1');
  assert.equal(user.role, 'user');
  assert.equal(user.passwordHash, null);
  assert.ok(user.lastLoginAt);
  assert.equal(audits.length, 1);
  assert.equal(audits[0].action, 'auth.sso_login');
  assert.equal(audits[0].target.id, user.id);
});

test('第二次登录复用同一用户并刷新登录时间', () => {
  const first = ssoUsers.upsertSsoUser(identity({ subject: 'subject-repeat' }), cfg());
  const stored = db.findUserById(first.user.id);
  stored.lastLoginAt = '2020-01-01T00:00:00.000Z';
  const second = ssoUsers.upsertSsoUser(identity({ subject: 'subject-repeat', email: 'alice2@corp.test' }), cfg());
  assert.equal(second.created, false);
  assert.equal(second.user.id, first.user.id);
  assert.equal(second.user.email, 'alice2@corp.test');
  assert.notEqual(second.user.lastLoginAt, '2020-01-01T00:00:00.000Z');
});

test('同 email 的本地账号不会被 SSO 接管', () => {
  const local = db.createUser({ account: 'bob@corp.test', nickname: 'Bob', source: 'local' });
  const { user } = ssoUsers.upsertSsoUser(
    identity({ subject: 'subject-bob', email: 'bob@corp.test', username: 'bob' }),
    cfg(),
  );
  assert.notEqual(user.id, local.id);
  assert.equal(user.source, 'sso');
  // 本地账号保持无 SSO 绑定：C2 的 createUser 默认写入 null（旧数据可能是 undefined），
  // 因此断言“没有绑定”而不是某个具体空值。
  assert.ok(!local.ssoIssuer, 'local user must not be bound to an issuer');
  assert.ok(!local.ssoSubject, 'local user must not be bound to a subject');
  assert.notEqual(local.ssoIssuer, ISSUER);
  assert.notEqual(local.ssoSubject, 'subject-bob');
  assert.equal(ssoUsers.findUserBySso(ISSUER, 'subject-bob').id, user.id);
  assert.notEqual(ssoUsers.findUserBySso(ISSUER, 'subject-bob').id, local.id);
  assert.equal(db.findUserByAccount('bob@corp.test').id, local.id);

  // 之后仍按 subject 匹配，不因为 email 相同而落到本地账号上。
  const again = ssoUsers.upsertSsoUser(
    identity({ subject: 'subject-bob', email: 'bob@corp.test', username: 'bob' }),
    cfg(),
  );
  assert.equal(again.user.id, user.id);
});

test('不同 issuer 的同一 subject 是不同用户', () => {
  const a = ssoUsers.upsertSsoUser(identity({ subject: 'shared-sub', username: 'carol' }), cfg());
  const b = ssoUsers.upsertSsoUser(
    identity({ issuer: 'https://other.example.test', subject: 'shared-sub', username: 'carol' }),
    cfg(),
  );
  assert.notEqual(a.user.id, b.user.id);
  assert.notEqual(a.user.account, b.user.account);
});

test('autoCreateUsers=false 时未知身份被拒绝', () => {
  assertReason('not_allowed', () => ssoUsers.upsertSsoUser(
    identity({ subject: 'auto-off' }),
    cfg({ autoCreateUsers: false }),
  ));
  assert.equal(ssoUsers.findUserBySso(ISSUER, 'auto-off'), null);
});

test('autoCreateUsers=false 仍允许已存在的 SSO 用户登录', () => {
  const created = ssoUsers.upsertSsoUser(identity({ subject: 'auto-off-2' }), cfg());
  const again = ssoUsers.upsertSsoUser(identity({ subject: 'auto-off-2' }), cfg({ autoCreateUsers: false }));
  assert.equal(again.created, false);
  assert.equal(again.user.id, created.user.id);
});

test('allowedEmailDomains 需要 email_verified 且域名命中', () => {
  const restricted = cfg({ allowedEmailDomains: ['corp.test'] });
  assertReason('not_allowed', () => ssoUsers.upsertSsoUser(
    identity({ subject: 'unverified', emailVerified: false }),
    restricted,
  ));
  // email_verified 缺省不视为已验证。
  assertReason('not_allowed', () => ssoUsers.upsertSsoUser(
    identity({ subject: 'missing-verified', emailVerified: undefined }),
    restricted,
  ));
  assertReason('not_allowed', () => ssoUsers.upsertSsoUser(
    identity({ subject: 'other-domain', email: 'alice@evil.test' }),
    restricted,
  ));
  assertReason('not_allowed', () => ssoUsers.upsertSsoUser(
    identity({ subject: 'no-email', email: '' }),
    restricted,
  ));
  const ok = ssoUsers.upsertSsoUser(
    identity({ subject: 'corp-ok', email: 'Alice@Corp.Test' }),
    cfg({ allowedEmailDomains: ['@corp.test'] }),
  );
  assert.equal(ok.user.email, 'Alice@Corp.Test');
});

test('adminSubjects 命中即管理员，不受 email 验证影响', () => {
  const { user } = ssoUsers.upsertSsoUser(
    identity({ subject: 'admin-sub', emailVerified: false, email: 'nobody@corp.test' }),
    cfg({ adminSubjects: ['admin-sub'] }),
  );
  assert.equal(user.role, 'admin');
});

test('adminEmails 必须 email_verified===true 才提升为管理员', () => {
  const unverified = ssoUsers.upsertSsoUser(
    identity({ subject: 'admin-email-unverified', email: 'boss@corp.test', emailVerified: false }),
    cfg({ adminEmails: ['boss@corp.test'] }),
  );
  assert.equal(unverified.user.role, 'user');

  const verified = ssoUsers.upsertSsoUser(
    identity({ subject: 'admin-email-verified', email: 'boss@corp.test', emailVerified: true }),
    cfg({ adminEmails: ['BOSS@corp.test'] }),
  );
  assert.equal(verified.user.role, 'admin');
});

test('isSsoAdmin 只认布尔 true，truthy 字符串不算已验证', () => {
  const adminCfg = cfg({ adminEmails: ['boss@corp.test'] });
  // 字符串 'true' / 'false'、数字 1、对象都是 truthy，但都不是 IdP 的已验证声明。
  for (const emailVerified of ['true', 'false', 1, {}, [], 'yes']) {
    assert.equal(
      ssoUsers.isSsoAdmin(identity({ subject: `truthy-${String(emailVerified)}`, email: 'boss@corp.test', emailVerified }), adminCfg),
      false,
      `emailVerified=${JSON.stringify(emailVerified)} 不应视为已验证`,
    );
    const { user } = ssoUsers.upsertSsoUser(
      identity({ subject: `truthy-up-${JSON.stringify(emailVerified)}`, email: 'boss@corp.test', emailVerified }),
      adminCfg,
    );
    assert.equal(user.role, 'user');
  }
  assert.equal(ssoUsers.isSsoAdmin(identity({ email: 'boss@corp.test', emailVerified: true }), adminCfg), true);
  // 缺省（undefined）同样不算。
  assert.equal(ssoUsers.isSsoAdmin(identity({ email: 'boss@corp.test', emailVerified: undefined }), adminCfg), false);
  // adminSubjects 不看 email 验证。
  assert.equal(
    ssoUsers.isSsoAdmin(identity({ subject: 'admin-sub', email: 'boss@corp.test', emailVerified: 'false' }), cfg({ adminSubjects: ['admin-sub'] })),
    true,
  );
});
