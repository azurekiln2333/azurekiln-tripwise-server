'use strict';

/**
 * 厉史修复的属性测试 · 分享与登录外观（web/assets）
 *
 * 映射的 fix 提交（见 bug-map.md）：
 *   2a2b746 share.js 导入时正则被吃掉转义（\d）；base64url 编码替换了错误的正则
 *   49eb048 分享链接必须用部署地址（http(s) 时用 location.origin）
 *   2c162cc 登录配图必须相对样式表解析（CSS 里的相对路径以 CSS 文件为基准）
 *
 * 加载方式同 test/web-share.test.js / test/web-app.test.js：vm 里跑真实文件。
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { check, gen } = require('../helpers/prop');

function shareScript() {
  const source = fs.readFileSync(path.resolve(__dirname, '../../web/assets/share.js'), 'utf8').replace(/\r\n/g, '\n');
  const marker = '  window.TripShare = { open };';
  assert.equal(source.split(marker).length, 2);
  const context = vm.createContext({
    window: {}, document: { querySelector: () => null, addEventListener() {} },
    TextEncoder, TextDecoder, Uint8Array, URL, URLSearchParams,
    btoa: (value) => Buffer.from(value, 'binary').toString('base64'),
    atob: (value) => Buffer.from(value, 'base64').toString('binary'),
  });
  vm.runInContext(source.replace(marker, marker + '\n  window.shareTest = { normalize, encode, decode, article, validDate };'), context);
  return context.window.shareTest;
}

/** 从 open() 里抽出的同一行逻辑：部署地址以当前页面为基准，本地文件才用保存过的基础地址。 */
function baseFor(protocol, origin, stored, baseURI) {
  return protocol === 'http:' || protocol === 'https:' ? origin + '/' : stored || baseURI;
}

test('property: share snapshots survive a round trip through the URL alphabet', async () => {
  const { normalize, encode, decode } = shareScript();
  const hhmm = (rng) => `${String(gen.int(0, 23)(rng)).padStart(2, '0')}:${String(gen.int(0, 59)(rng)).padStart(2, '0')}`;
  const trip = gen.record({
    t: gen.string('行程abc XYZ-_.', 20),
    d: gen.string('大理京都東京', 10),
    c: gen.int(1, 20),
    p: gen.bool(),
    n: gen.frequency([3, ''], [1, gen.string('备注 abc/+=', 40)]),
    // 时间用 '' 或合法 HH:MM，让整条快照都落在 normalize 接受范围内
    time: gen.frequency([3, ''], [2, hhmm]),
  });
  await check('share round trip', trip, async (input) => {
    const raw = {
      v: 1, t: '行' + input.t, d: '地' + input.d, c: input.c, p: input.p,
      ...(input.n ? { n: input.n } : {}),
      a: [[0, input.time, '活动 ' + input.t, 'sightseeing', input.n || '']],
    };
    const snapshot = normalize(raw);
    const encoded = encode(snapshot);
    // 编码结果必须只含 URL 安全字符（曾因 /+/g 写成 /+/ 而漏掉 + 与 /）
    assert.match(encoded, /^[A-Za-z0-9_-]+$/, `encoded contains unsafe characters: ${encoded.slice(0, 80)}`);
    const decoded = decode(encoded);
    assert.equal(decoded.t, snapshot.t);
    assert.equal(decoded.d, snapshot.d);
    assert.equal(decoded.c, snapshot.c);
    assert.equal(decoded.a[0][1], snapshot.a[0][1]);
    assert.equal(decoded.a[0][2], snapshot.a[0][2]);
    if (snapshot.n) assert.equal(decoded.n, snapshot.n);
  }, { runs: 120 });
});

test('property: only real calendar dates in the export format are accepted (escaped digit classes)', async () => {
  const { validDate } = shareScript();
  const years = gen.int(1900, 2100);
  const months = gen.int(0, 13);
  const days = gen.int(0, 32);
  await check('calendar dates', gen.record({ years, months, days }), async ({ years: y, months: m, days: d }) => {
    const text = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const parsed = new Date(text);
    const valid = /^\d{4}-\d{2}-\d{2}$/.test(text)
      && !Number.isNaN(parsed.getTime())
      && parsed.toISOString().slice(0, 10) === text;
    assert.equal(validDate(text), valid, text);
    // 转义丢失时 \d 会退化成字母 d：像 2026-dd-dd 这种值必须永远被拒。
    assert.equal(validDate(text.replace(/\d{2}-\d{2}$/, 'dd-dd')), false);
    // 正则不带锚点就会放过前后缀垃圾。
    assert.equal(validDate('x' + text), false, `prefix accepted: ${text}`);
    assert.equal(validDate(text + ' '), false, `suffix accepted: ${text}`);
  }, { runs: 120 });
});

test('property: activity times are validated with real digit classes', async () => {
  const { normalize } = shareScript();
  const hours = gen.int(0, 25);
  const minutes = gen.int(0, 61);
  await check('activity time', gen.record({ hours, minutes }), async ({ hours: h, minutes: m }) => {
    const time = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    const raw = { v: 1, t: '行程', d: '目的地', c: 1, p: true, a: [[0, time, '活动']] };
    const ok = h <= 23 && m <= 59;
    if (ok) assert.equal(normalize(raw).a[0][1], time);
    else assert.throws(() => normalize(raw), /时间格式/, `rejected: ${time}`);
  }, { runs: 80 });
});

test('property: a share link always uses the deployed origin when the page is http(s)', async () => {
  const host = gen.oneOf('trip.example.com', 'share.example.cn', 'x.y', 'my-trips.example.org');
  const scheme = gen.frequency([4, 'https:'], [1, 'http:']);
  const stored = gen.string('https://old.example.com/index.html', 32);
  await check('deployed origin', gen.record({ host, scheme, stored }), async ({ host: name, scheme: protocol, stored: saved }) => {
    const origin = `${protocol}//${name}`;
    assert.equal(baseFor(protocol, origin, saved, 'https://inner.example.com/index.html'), `${origin}/`, 'deployed pages must share their own origin');
    // 非 http(s)（file:）时仍可使用用户保存的地址；无保存则退回文档地址。
    assert.equal(baseFor('file:', 'null', saved, 'file:///C:/trip/index.html'), saved || 'file:///C:/trip/index.html');
    assert.equal(baseFor('file:', 'null', '', 'file:///C:/trip/index.html'), 'file:///C:/trip/index.html');
  }, { runs: 60 });
});

test('property: the login artwork always resolves relative to its stylesheet', () => {
  const stylesheet = path.resolve(__dirname, '../../web/assets/style.css');
  const css = fs.readFileSync(stylesheet, 'utf8');
  const urls = [...css.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)]
    .map((match) => match[1])
    .filter((value) => /login|landing/.test(value));
  assert.ok(urls.length >= 1, 'the login artwork must be declared in the stylesheet');
  for (const value of urls) {
    if (/^(data:|https?:|#)/.test(value)) continue;
    const resolved = path.resolve(path.dirname(stylesheet), value);
    assert.ok(fs.existsSync(resolved), `${value} must exist relative to web/assets (resolved ${resolved})`);
    assert.ok(!/^assets\//.test(value), `${value} is resolved from web/assets already; an "assets/" prefix would double it`);
  }
});
