'use strict';

/**
 * 厉史修复的属性测试 · 分享与登录外观
 *
 * 映射的 fix 提交（见 bug-map.md）：
 *   2a2b746 share.js 导入时正则被吃掉转义（\d）；base64url 编码替换了错误的正则
 *   49eb048 分享链接必须用部署地址（http(s) 时用 location.origin）
 *   2c162cc 登录配图必须相对样式表解析（CSS 里的相对路径以 CSS 文件为基准）
 *
 * 分享链接的编码与校验直接加载 web/src/share/snapshot.js 的真实源码。
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { check, gen } = require('../helpers/prop');
const { mutate } = require('./browser');
const { rejectMutant, throwMutant } = require('./mutants');

// snapshot.js 不依赖界面，直接执行真实源码；changes 只把历史缺陷注入这一次加载。
async function shareScript(changes) {
  const source = mutate(fs.readFileSync(path.resolve(__dirname, '../../web/src/share/snapshot.js'), 'utf8'), changes);
  return import('data:text/javascript;charset=utf-8,' + encodeURIComponent(source));
}

/** 运行真实的 defaultBase()/shareLink()，不复制产品里的基址选择逻辑。 */
function sharedLink({ defaultBase, shareLink }, href, stored) {
  const { location, document, window } = globalThis;
  Object.assign(globalThis, {
    location: new URL(href), document: { baseURI: href }, window: { TW: { store: { get: () => stored } } },
  });
  try {
    const trip = { title: '测试', destination: '京都', startDate: '2030-01-01', endDate: '2030-01-02', activities: [] };
    return shareLink(trip, { dates: true, plan: true, notes: true, budget: true }, defaultBase()).url;
  } finally {
    Object.assign(globalThis, { location, document, window });
  }
}

test('property: share snapshots survive a round trip through the URL alphabet', async () => {
  const { normalize, encode, decode } = await shareScript();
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
  const { validDate } = await shareScript();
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
  const { normalize } = await shareScript();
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
  const api = await shareScript();
  await check('deployed origin', gen.record({ host, scheme, stored }), async ({ host: name, scheme: protocol, stored: saved }) => {
    const origin = `${protocol}//${name}`;
    const href = `${origin}/index.html`;
    assert.equal(new URL(sharedLink(api, href, saved)).origin, origin, 'deployed pages must share their own origin');
    const fallback = sharedLink(api, 'file:///C:/trip/index.html', 'https://saved.example.test/index.html');
    assert.equal(new URL(fallback).origin, 'https://saved.example.test');
    assert.ok(sharedLink(api, 'file:///C:/trip/index.html', '').startsWith('file:///C:/trip/share.html'));
  }, { runs: 60 });
  await rejectMutant('49eb048', async () => {
    const mutant = await shareScript({
      id: '49eb048', before: "location.protocol === 'http:' || location.protocol === 'https:' ? location.origin + '/'",
      after: "false ? location.origin + '/'",
    });
    const link = sharedLink(mutant, 'https://trip.example.test/index.html', 'https://obsolete.example.test/index.html');
    assert.equal(new URL(link).origin, 'https://trip.example.test');
  });
});

function artworkRule(css) {
  const stylesheet = path.resolve(__dirname, '../../web/assets/style.css');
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
}

test('property: the login artwork always resolves relative to its stylesheet', async () => {
  const css = fs.readFileSync(path.resolve(__dirname, '../../web/assets/style.css'), 'utf8');
  artworkRule(css);
  await throwMutant('2c162cc', () => artworkRule(css.replace('url("stock/login.jpg")', 'url("assets/stock/login.jpg")')));
});

test('property: imported sharing code keeps digit escapes and remains executable', async () => {
  const rule = async (changes) => {
    const api = await shareScript(changes);
    assert.equal(api.validDate('2030-02-28'), true);
    const raw = { v: 1, t: '旅行', d: '京都', c: 1, p: true, a: [[0, '09:30', '散步']] };
    assert.equal(api.decode(api.encode(api.normalize(raw))).a[0][1], '09:30');
  };
  await rule();
  await rejectMutant('2a2b746-digits', () => rule({ id: '2a2b746-digits',
    before: '/^\\d{4}-\\d{2}-\\d{2}$/', after: '/^d{4}-d{2}-d{2}$/',
  }));
  await rejectMutant('2a2b746-parse', () => rule({ id: '2a2b746-parse',
    before: "btoa(binary).replace(/\\+/g, '-').replace(/\\//g, '_')", after: "btoa(binary).replace(/+/g, '-').replace(///g, '_')",
  }), { name: 'SyntaxError' });
});
