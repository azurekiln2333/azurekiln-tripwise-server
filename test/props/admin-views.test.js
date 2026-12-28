'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openViews } = require('../helpers/web-views');
const { rejectMutant } = require('./mutants');

const ENTRY = `
  export { S } from './store.js';
  export { signOut } from './session.js';
  export { useServerSettings } from './settings/load.js';
  export { ssoPayload } from './settings/sso.js';
  export { default as AdminApp } from './AdminApp.vue';
  export { default as SsoPanel } from './settings/SsoPanel.vue';
`;
const views = (mutant) => openViews('admin', ENTRY, { href: 'https://trip.example.com/admin', changes: mutant ? [mutant] : [] });

async function signOutRule(mutant) {
  for (const password of [true, false]) for (const sso of [true, false]) for (const huawei of [true, false]) {
    const v = await views(mutant);
    v.S.me = { nickname: '管理员', role: 'admin' };
    v.S.phase = 'ready';
    v.S.conn = { mode: 'remote' };
    v.S.auth = { methods: { password: !password, sso: !sso, huawei: !huawei } };
    const requests = [];
    v.TW.logout = async () => {};
    v.TW.authConfig = async (options) => {
      requests.push(options);
      return { methods: { password, sso, huawei }, sso: { providerName: '测试 IdP' } };
    };
    v.mount(v.AdminApp);
    await v.signOut();
    await v.settle();
    assert.equal(requests.length, 1, 'sign out must re-read live login methods');
    assert.equal(requests[0].force, true, 'sign out must bypass the auth-config cache');
    const html = v.$('#admin-auth').innerHTML;
    assert.equal(html.includes('id="admin-pw"'), password);
    assert.equal(html.includes('data-action="login-sso"'), sso);
    assert.equal(html.includes('data-action="login-huawei"'), huawei);
    assert.equal(v.S.phase, 'login');
    assert.deepEqual(v.warnings, []);
  }
}

test('property: sign-out reflects every combination of the latest login-method switches', async () => {
  await signOutRule();
  await rejectMutant('29472f1', () => signOutRule({ id: '29472f1', file: 'session.js',
    before: '  try { S.auth = await TW.authConfig({ force: true }); } catch (_) { /* 保留旧快照，至少不阻断登录 */ }', after: '',
  }), /sign out must re-read/);
  console.log('mutant killed: 29472f1 cached login methods on sign out');
});

async function phaseRule(mutant) {
  const v = await views(mutant);
  const headings = { login: '管理后台登录', offline: '未连接服务', forbidden: '当前账号没有管理员权限' };
  v.mount(v.AdminApp);
  for (const oldPhase of ['boot', 'ready', 'forbidden', 'offline', 'login']) {
    for (const phase of Object.keys(headings)) {
      v.S.phase = oldPhase;
      await v.settle();
      v.S.phase = phase;
      await v.settle();
      assert.ok(v.$('#admin-auth').innerHTML.includes(headings[phase]), 'auth card must render requested phase, not previous state');
    }
  }
}

test('property: every authentication phase renders its own card independent of the previous phase', async () => {
  await phaseRule();
  await rejectMutant('e9d1d36', () => phaseRule({ id: 'e9d1d36', file: 'AdminApp.vue',
    before: '<component :is="cards[S.phase]"', after: '<component v-once :is="cards[S.phase]"' }), /requested phase/);
  console.log('mutant killed: e9d1d36 rendering the previous phase');
});

async function callbackRule(mutant) {
  const v = await views(mutant);
  v.useServerSettings({ loginMethods: {}, callbackUrl: 'https://trip.example.com/api/auth/oidc/callback', sso: {} });
  for (const custom of [true, false, true]) {
    v.S.drafts.sso.customCallback = custom;
    v.S.drafts.sso.callbackUrl = 'https://custom.example.test/callback';
    const html = v.html(v.SsoPanel);
    const input = /<input[^>]+id="sso-callback"[^>]*>/.exec(html)[0];
    assert.equal(/\breadonly\b/.test(input), !custom, 'a custom callback must be editable');
    const payload = v.ssoPayload(v.S.drafts.sso);
    assert.equal(payload.callbackUrl, custom ? 'https://custom.example.test/callback' : '', 'turning custom callback off must clear the stored value');
  }
  v.S.drafts.sso.customCallback = false;
  v.mount(v.SsoPanel);
  const [input, issuer, secret] = ['#sso-callback', '#sso-issuer', '#sso-client-secret'].map(v.$);
  await v.type('#sso-issuer', 'https://unsaved-idp.example.test');
  await v.type('#sso-client-secret', 'unsaved-secret');
  for (const checked of [true, false]) {
    await v.click('#sso-custom-callback');
    assert.equal(input.readOnly, !checked);
    assert.equal(issuer.value, 'https://unsaved-idp.example.test');
    assert.equal(secret.value, 'unsaved-secret');
    assert.deepEqual([input, issuer, secret].map((el) => el.isConnected), [true, true, true], 'changing callback mode must not replace unsaved inputs');
  }
}

test('property: custom callback toggles editability in place and clearing sends an explicit empty value', async () => {
  await callbackRule();
  await rejectMutant('03d408b-edit', () => callbackRule({ id: '03d408b-edit', file: 'settings/SsoPanel.vue',
    before: ':readonly="!draft.customCallback"', after: 'readonly' }), /custom callback must be editable/);
  await rejectMutant('03d408b-clear', () => callbackRule({ id: '03d408b-clear', file: 'settings/sso.js',
    before: "  else if (!draft.customCallback) body.callbackUrl = '';", after: '' }), /must clear/);
  console.log('mutant killed: 03d408b readonly callback and omitted clear value');
});
