'use strict';

/**
 * 厉史修复的属性测试 · 会话失效（本地令牌等价物）
 *
 * 网关模式（oauth2.js / gatewaySessions）已在 2026-12 删除。被它修过的规则在这里
 * 换成本地令牌的同类不变量：重置、停用、删除、重建账号后，旧令牌永不复活。
 *
 * 映射的 fix 提交（见 .trellis/tasks/12-06-tw-four-targets/bug-map.md）：
 *   434b379、54d6230、64b21b0、3e44efe、2276a65、694cd79、8f6bd94（refresh 部分）
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { check, exhaust, gen } = require('../helpers/prop');
const { replay, newDataDir, recycle, seed, usersDb } = require('./helpers');

const ACCOUNT = 'target@example.com';
const USER = { id: 'u-target', account: ACCOUNT, nickname: '目标', source: 'local', role: 'admin' };

const bearer = (token) => ({ headers: { authorization: `Bearer ${token}` } });

/** 每个属性独占一个数据目录；每轮重放前把 db.json 还原成同一个起点。 */
function fixture(t, prefix, data) {
  const dir = newDataDir(prefix);
  t.after(() => recycle(dir));
  seed(dir, data);
  return {
    dir,
    reset() { seed(dir, data); },
  };
}

/** 签发一对本地令牌（新世界，账号尚未被改动）。 */
async function issue(dir) {
  return replay(dir, (w) => w.auth.issueLocalTokens(w.db.findUserById('u-target')));
}

/** 在同一数据目录上重开一次世界（= 重启服务），检查 access/refresh 是否还能用。 */
async function stillWorks(dir, tokens) {
  return replay(dir, async (w) => {
    const access = await w.auth.authenticate(bearer(tokens.access_token));
    const payload = w.jwt.verify(tokens.refresh_token, w.config.jwtSecret, w.config.jwtIssuer, { ignoreExpiration: true });
    const user = payload && w.db.findUserById(payload.sub);
    const refresh = Boolean(payload && payload.typ === 'refresh' && user && !user.disabled
      && !w.db.isRevoked(payload.jti) && w.auth.tokenIsCurrent(payload, user));
    return { access: access ? access.sub : null, refresh };
  });
}

test('property: a token signed before any session change is never accepted again', async (t) => {
  const fx = fixture(t, 'prop-reset-', usersDb([USER]));
  const tokens = await issue(fx.dir);
  assert.deepEqual(await stillWorks(fx.dir, tokens), { access: 'u-target', refresh: true });

  const ops = ['reset', 'disable', 'delete', 'delete-then-recreate', 'reset-then-reenable'];
  // 不包含「用同一个 id 重新建号」：只有在库里直接手改 id 才能造出来，
  // 而 createUser 总是发新 uuid，删除后重建得到的是新 id（另有专门属性）。
  // exhaust：0–3 步的任意组合、任意顺序，旧令牌都必须失效。
  const checked = await exhaust('old token never revives', ops, 3, async (sequence) => {
    fx.reset();
    await replay(fx.dir, async (w) => {
      for (const step of sequence) {
        const user = w.db.findUserByAccount(ACCOUNT) || w.db.findUserById(USER.id);
        // 已删除的账号无需再处理：删除本身已经让与它相关的每个令牌失效。
        if (!user) continue;
        if (step === 'reset') w.auth.invalidateSessions(user);
        else if (step === 'disable') { user.disabled = true; w.db.saveUser(user); }
        else if (step === 'delete') w.db.deleteUser(user.id);
        else if (step === 'delete-then-recreate') { w.db.deleteUser(user.id); w.db.createUser({ account: ACCOUNT, nickname: '新', source: 'local' }); }
        else if (step === 'reset-then-reenable') { w.auth.invalidateSessions(user); user.disabled = false; w.db.saveUser(user); }
      }
    });
    const after = await stillWorks(fx.dir, tokens);
    assert.equal(after.access, null, `access token survived: ${sequence.join('>') || 'no steps'}`);
    assert.equal(after.refresh, false, `refresh payload survived: ${sequence.join('>') || 'no steps'}`);
  });
  assert.ok(checked >= 1 + ops.length + ops.length ** 2 + ops.length ** 3);
});

test('property: refresh rotation never resurrects a revoked jti, for any interleaving', async (t) => {
  const fx = fixture(t, 'prop-rotation-', usersDb([USER]));
  const tokens = await issue(fx.dir);

  const checked = await exhaust('refresh rotation', ['refresh', 'logout'], 3, async (sequence) => {
    fx.reset();
    const outcomes = await replay(fx.dir, async (w) => {
      const seen = new Set([tokens.refresh_token]);
      const log = [];
      let token = tokens.refresh_token;
      for (const step of sequence) {
        const payload = w.jwt.verify(token, w.config.jwtSecret, w.config.jwtIssuer, { ignoreExpiration: true });
        if (step === 'logout') {
          if (payload && payload.jti) w.db.revokeToken(payload.jti);
          log.push('logout');
          continue;
        }
        const user = payload && w.db.findUserById(payload.sub);
        const usable = Boolean(payload && payload.typ === 'refresh' && user && !user.disabled
          && !w.db.isRevoked(payload.jti) && w.auth.tokenIsCurrent(payload, user));
        if (!usable) { log.push('rejected'); continue; }
        w.db.revokeToken(payload.jti);
        const next = w.auth.issueLocalTokens(user);
        const nextPayload = w.jwt.verify(next.refresh_token, w.config.jwtSecret, w.config.jwtIssuer, { ignoreExpiration: true });
        assert.equal(seen.has(next.refresh_token), false, 'rotation must mint a fresh refresh token');
        assert.equal(w.db.isRevoked(nextPayload.jti), false, 'the rotated refresh token must not be revoked on arrival');
        seen.add(next.refresh_token);
        token = next.refresh_token;
        log.push('rotated');
      }
      return log;
    });
    assert.equal(outcomes.length, sequence.length);
    const original = await replay(fx.dir, (w) => {
      const value = w.jwt.verify(tokens.refresh_token, w.config.jwtSecret, w.config.jwtIssuer, { ignoreExpiration: true });
      return Boolean(value && w.db.isRevoked(value.jti));
    });
    if (sequence.length === 0) assert.equal(original, false, 'an untouched token is not revoked');
    else assert.equal(original, true, `the original refresh jti must stay revoked: ${sequence.join('>')}`);
  });
  assert.ok(checked >= 1 + 2 + 4 + 8);
});

test('property: a disabled account is rejected by every credential path', async (t) => {
  const fx = fixture(t, 'prop-disabled-', usersDb([{ ...USER, account: 'lock@example.com', id: 'u-lock' }]));
  const outcome = await replay(fx.dir, async (w) => {
    const user = w.db.findUserById('u-lock');
    user.passwordHash = w.passwords.hashPassword('secret123');
    w.db.saveUser(user);
    const tokens = w.auth.issueLocalTokens(user);
    const before = await w.auth.authenticate(bearer(tokens.access_token));
    user.disabled = true;
    w.db.saveUser(user);
    const access = await w.auth.authenticate(bearer(tokens.access_token));
    const payload = w.jwt.verify(tokens.refresh_token, w.config.jwtSecret, w.config.jwtIssuer, { ignoreExpiration: true });
    const passwordOk = w.passwords.verifyPassword('secret123', user.passwordHash) && !user.disabled
      && w.auth.tokenIsCurrent(payload, user);
    return { before: Boolean(before), access: Boolean(access), passwordOk };
  });
  assert.equal(outcome.before, true);
  assert.equal(outcome.access, false);
  assert.equal(outcome.passwordOk, false);
});

test('property: deleting the account kills in-flight access/refresh for random token shapes', async (t) => {
  const fx = fixture(t, 'prop-delete-', usersDb([USER]));
  const tokens = await issue(fx.dir);
  const tamper = gen.frequency([6, 'none'], [1, 'truncate'], [1, 'jti-mutate'], [1, 'exp-extend']);
  await check('deleted user tokens rejected', tamper, async (mode) => {
    fx.reset();
    const result = await replay(fx.dir, async (w) => {
      let token = tokens.access_token;
      const payloadFor = (value) => w.jwt.verify(value, w.config.jwtSecret, w.config.jwtIssuer, { ignoreExpiration: true });
      if (mode === 'truncate') token = token.slice(0, token.length - 3);
      if (mode === 'jti-mutate') { const p = payloadFor(token); p.jti = 'mutated-jti'; token = w.jwt.sign(p, w.config.jwtSecret, w.config.jwtIssuer); }
      if (mode === 'exp-extend') { const p = payloadFor(token); p.exp += 99999; token = w.jwt.sign(p, w.config.jwtSecret, w.config.jwtIssuer); }
      const before = await w.auth.authenticate(bearer(token));
      w.db.deleteUser('u-target');
      const after = await w.auth.authenticate(bearer(token));
      const refreshPayload = payloadFor(token);
      return { before: Boolean(before), after: Boolean(after),
        refreshUsable: Boolean(refreshPayload && w.db.findUserById(refreshPayload.sub)) };
    });
    if (mode === 'none') assert.equal(result.before, true, 'untampered token works before deletion');
    assert.equal(result.after, false, `deleted user accepted ${mode} token`);
    assert.equal(result.refreshUsable, false, `refresh mapped to a deleted user: ${mode}`);
  }, { runs: 40 });
});

test('property: deleting and recreating an account never lets the old id re-authenticate', async (t) => {
  const fx = fixture(t, 'prop-recreate-', usersDb([USER]));
  const tokens = await issue(fx.dir);
  const outcome = await replay(fx.dir, async (w) => {
    w.db.deleteUser('u-target');
    const recreated = w.db.createUser({ account: ACCOUNT, nickname: '重开', source: 'local' });
    const accepted = await w.auth.authenticate(bearer(tokens.access_token));
    return { differentId: recreated.id !== USER.id, sameAccount: recreated.account === ACCOUNT,
      accepted: Boolean(accepted), oldIdAbsent: w.db.findUserById(USER.id) === null };
  });
  assert.equal(outcome.differentId, true);
  assert.equal(outcome.sameAccount, true);
  assert.equal(outcome.oldIdAbsent, true);
  assert.equal(outcome.accepted, false, 'a recreated account must not revive tokens of the deleted one');
});

test('property: two resets inside the same millisecond still invalidate older tokens', async (t) => {
  const fx = fixture(t, 'prop-ms-', usersDb([{ ...USER, id: 'u-ms', account: 'ms@example.com' }]));
  const outcome = await replay(fx.dir, async (w) => {
    const user = w.db.findUserById('u-ms');
    const old = w.auth.issueLocalTokens(user);
    const before = await w.auth.authenticate(bearer(old.access_token));
    // 冻结时间：两次重置都发生在同一毫秒，版本仍必须至少前进 1ms。
    const frozen = new Date('2026-12-06T00:00:00.000Z').getTime();
    const realNow = Date.now;
    Date.now = () => frozen;
    w.auth.invalidateSessions(user);
    w.auth.invalidateSessions(user);
    Date.now = realNow;
    const afterOld = await w.auth.authenticate(bearer(old.access_token));
    const fresh = w.auth.issueLocalTokens(w.db.findUserById('u-ms'));
    const freshAccepted = await w.auth.authenticate(bearer(fresh.access_token));
    return { before: Boolean(before), afterOld: Boolean(afterOld), freshAccepted: Boolean(freshAccepted),
      advanced: Date.parse(w.db.findUserById('u-ms').tokensValidAfter) > frozen };
  });
  assert.equal(outcome.before, true);
  assert.equal(outcome.advanced, true, 'tokensValidAfter must move forward by at least 1ms per reset');
  assert.equal(outcome.afterOld, false, 'same-millisecond resets must still invalidate the old token');
  assert.equal(outcome.freshAccepted, true, 'a token issued after the resets must work');
});
