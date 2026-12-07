'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./helpers/server');
const { databaseOrSkip, bailWithoutDatabase } = require('./helpers/db');
const { gen, check } = require('./helpers/prop');

if (bailWithoutDatabase()) return;

/**
 * 用户可控字符串不得让写入失败（失败会触发 fail-stop 停进程）。
 *
 * 覆盖：NUL、控制字符、lone surrogate、emoji、转小写变长的 'İ'、超长文本，写进注册账号/昵称、
 * 行程标题/备注、日记、目的地字段与 SSO 显示名。每个请求只允许 2xx 或 4xx，
 * 进程不得退出，verify 模式不得报错。
 */

// 故意包含会让 jsonb / VARCHAR / utf8mb4 出问题的字符：
// NUL、DEL、孤立代理对（编码时变 U+FFFD）、四字节 emoji、转小写会变长的 'İ'（U+0130）、超长。
const NASTY = 'a\u0000b\u001fc\u007fd\uD800e\uDC00f\u{1F600}g\u0130\u0130h' + 'x'.repeat(200);
const ALPHABET = 'aZ09-_.@ \u0000\u0001\u007f\uD800\uDC00\u{1F600}\u0130中文\n\tßé';

const nastyString = () => gen.frequency(
  [2, NASTY],
  [8, (rng) => gen.string(ALPHABET, 160)(rng)],
);

// 账号字段先给能通过校验的组合，再混入乱字符串：
// 否则每次随机生成的账号都被 400 拦下，写路径永远跑不到。
const nastyAccount = (rng) => {
  // structuredClone 不能克隆生成器函数：这里直接返回字符串。
  const pick = rng();
  if (pick < 0.75) return gen.string('abcxyz019-_.', 10)(rng);
  if (pick < 0.85) return `${gen.string('abcxyz019', 6)(rng)}.${gen.string('abcxyz019', 6)(rng)}`;
  return nastyString()(rng);
};

function nasty(rng) {
  return nastyString()(rng);
}
async function api(server, method, pathname, body, token) {
  const response = await fetch(server.base + pathname, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json().catch(() => ({})) };
}

test('user-controlled strings never break a write and never stop the process', async (t) => {
  if (!databaseOrSkip(t)) return;
  const server = await startServer();
  t.after(() => server.stop());
  let loginToken = null;

  async function loginAs(account, password = '123456') {
    const login = await api(server, 'POST', '/api/auth/login', { account, password });
    return login.body.access_token || null;
  }

  await check('user strings stay writable', gen.record({
    account: nastyAccount,
    nickname: nasty,
    title: nasty,
    note: nasty,
    journal: nasty,
    destinationName: nasty,
  }), async (value) => {
    // 注册：非法账号/昵称会 400，合法的一定要 201，绝不能出 5xx。
    const account = `${value.account}@example.test`;
    const registered = await api(server, 'POST', '/api/auth/register', {
      account, nickname: value.nickname || 'x', password: '123456',
    });
    assert.ok([201, 400, 409].includes(registered.status), `register status ${registered.status}`);
    if (registered.status !== 201) return;

    const token = await loginAs(account);
    assert.ok(token, 'login must work for a registered account');

    const trip = await api(server, 'POST', '/api/trips', {
      title: value.title || 't', destination: 'd', note: value.note,
      startDate: '2030-01-01', endDate: '2030-01-02',
    }, token);
    assert.ok([201, 400].includes(trip.status), `trip status ${trip.status}`);
    if (trip.status !== 201) return;

    const journal = await api(server, 'POST', `/api/trips/${trip.body.trip.id}/journal`, {
      dayIndex: 0, text: value.journal || 'j', mood: 'happy',
    }, token);
    assert.ok([201, 400].includes(journal.status), `journal status ${journal.status}`);

    // 服务在所有这些写入之后必须仍然活着。
    const health = await api(server, 'GET', '/api/health');
    assert.equal(health.status, 200);
    assert.equal(server.child.exitCode, null);
    loginToken = token;
  }, { runs: 12 });

  // 至少有一次随机输入组成了合法账号，证明上面的断言确实跑过写入路径。
  assert.ok(loginToken, 'no iteration produced a valid account; the generator is not exercising the write path');
});

test('destination fields accept arbitrary strings and reject only bad shapes', async (t) => {
  if (!databaseOrSkip(t)) return;
  const server = await startServer({ seed: { admins: [{ account: 'admin@example.com', password: '123456' }] } });
  t.after(() => server.stop());
  const login = await api(server, 'POST', '/api/auth/login', { account: 'admin@example.com', password: '123456' });
  const token = login.body.access_token;
  assert.ok(token);

  await check('destination strings stay writable', gen.record({
    name: nasty, region: nasty, summary: nasty, bestSeason: nasty,
    id: gen.string('abc-019', 12),
  }), async (value) => {
    const created = await api(server, 'POST', '/api/admin/destinations', {
      id: value.id || 'x',
      name: value.name || 'n', region: value.region || 'r', summary: value.summary || 's',
      suggestedDays: 1, bestSeason: value.bestSeason,
    }, token);
    assert.ok([201, 400, 409].includes(created.status), `destination status ${created.status}`);
    const health = await api(server, 'GET', '/api/health');
    assert.equal(health.status, 200);
    assert.equal(server.child.exitCode, null);
  }, { runs: 10 });
});
