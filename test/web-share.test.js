'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openViews } = require('./helpers/web-views');

const ENTRY = `
  export * from './snapshot.js';
  export { default as ShareArticle } from './ShareArticle.vue';
`;
async function shareScript() {
  const v = await openViews('share', ENTRY);
  return { ...v, article: (snapshot, preview) => v.html(v.ShareArticle, { snapshot, preview }) };
}

test('share snapshots round-trip Chinese content and omit private fields', async () => {
  const { normalize, encode, decode, article } = await shareScript();
  const snapshot = normalize({ v: 1, t: '大理 <旅行>', d: '大理', c: 2, s: '2026-12-10', e: '2026-12-11', p: true,
    a: [[0, '09:00', '洱海 & 骑行', 'sightseeing', '']],
    bookings: [{ confirmationNo: 'private' }], user: { access_token: 'private' }, journal: ['private'], members: ['private'] });
  const encoded = encode(snapshot);
  assert.match(encoded, /^[A-Za-z0-9_-]+$/);
  const result = decode(encoded);
  assert.equal(result.t, '大理 <旅行>');
  assert.equal(result.a[0][2], '洱海 & 骑行');
  assert.doesNotMatch(JSON.stringify(result), /private|bookings|access_token|journal|members/);
  assert.match(article(result, false), /大理 &lt;旅行&gt;/);
  assert.match(article(result, false), /洱海 &amp; 骑行/);
});

test('malformed shares fail closed', async () => {
  const { decode, normalize } = await shareScript();
  assert.throws(() => decode('not+a/share'), /分享链接/);
  assert.throws(() => normalize({ v: 1, t: 'x', d: 'x', c: 1, a: [[0, '25:70', 'x']] }), /时间格式/);
});

test('location activities round-trip through share links and render their label', async () => {
  const { normalize, encode, decode, article } = await shareScript();
  const snapshot = normalize({ v: 1, t: '杭州出发', d: '杭州', c: 2, p: true,
    a: [[0, '08:00', '杭州东站', 'location', '高铁站出发'], [1, '10:00', '学校集合', 'location', '']] });
  assert.equal(snapshot.a[0][3], 'location');
  const result = decode(encode(snapshot));
  assert.equal(result.a[0][2], '杭州东站');
  assert.equal(result.a[0][3], 'location');
  assert.equal(result.a[0][4], '高铁站出发');
  assert.equal(result.a[1][3], 'location');
  const html = article(result, false);
  assert.match(html, /杭州东站/);
  assert.match(html, /地点/);
  assert.doesNotMatch(html, /undefined/);
});

test('unknown activity types are reduced to free instead of breaking the share', async () => {
  const { normalize } = await shareScript();
  const snapshot = normalize({ v: 1, t: 'x', d: 'x', c: 1, a: [[0, '09:00', '新类型', 'mystery', '']] });
  assert.equal(snapshot.a[0][3], 'free');
});
