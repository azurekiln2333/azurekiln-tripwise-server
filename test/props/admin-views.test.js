'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadApi } = require('../helpers/web-sandbox');
const { rejectMutant, throwMutant } = require('./mutants');

function views(mutant) {
  const api = loadApi({ href: 'https://trip.example.com/admin' });
  const elements = new Map();
  const listeners = new Map();
  function element(id, value = '') {
    if (elements.has(id)) return elements.get(id);
    const node = { id, value, innerHTML: '', outerHTML: '', textContent: '', hidden: false, disabled: false,
      attrs: {}, classList: { add() {}, remove() {}, toggle() {} },
      setAttribute(key, val) { this.attrs[key] = val; }, removeAttribute(key) { delete this.attrs[key]; },
      focus() {}, addEventListener() {}, closest() { return null; } };
    elements.set(id, node);
    return node;
  }
  for (const id of ['admin-dialog', 'admin-auth', 'admin-boot', 'admin-shell', 'admin-me', 'admin-toast']) element(id);
  api.context.document = {
    querySelector(selector) { return selector.startsWith('#') ? elements.get(selector.slice(1)) || null : null; },
    querySelectorAll() { return []; }, addEventListener(name, handler) { listeners.set(name, handler); },
  };
  api.context.addEventListener = () => {};
  api.context.setTimeout = () => 0;
  api.context.clearTimeout = () => {};
  let source = fs.readFileSync(path.resolve(__dirname, '../../web/assets/admin.js'), 'utf8').replace(/\r\n/g, '\n');
  if (mutant) {
    assert.equal(source.split(mutant.before).length, 2, 'unique UI mutant anchor');
    source = source.replace(mutant.before, mutant.after);
  }
  const marker = "  document.addEventListener('DOMContentLoaded', () => { show('boot'); applyTheme(TW.store.get('tw.theme')); boot(); });";
  assert.equal(source.split(marker).length, 2);
  source = source.replace(marker, '  window.propertyViews = { S, renderAuth, signOut, ssoPanelHTML, ssoPayload, ssoDraftFrom };');
  vm.runInContext(source, api.context, { filename: 'admin.js' });
  return { ...api.context.propertyViews, api, element, listeners };
}

async function signOutRule(mutant) {
  for (const password of [true, false]) for (const sso of [true, false]) for (const huawei of [true, false]) {
    const v = views(mutant);
    v.S.phase = 'ready';
    v.S.conn = { mode: 'remote' };
    v.S.auth = { methods: { password: !password, sso: !sso, huawei: !huawei } };
    const requests = [];
    v.api.TW.logout = async () => {};
    v.api.TW.authConfig = async (options) => {
      requests.push(options);
      return { methods: { password, sso, huawei }, sso: { providerName: '测试 IdP' } };
    };
    await v.signOut();
    assert.equal(requests.length, 1, 'sign out must re-read live login methods');
    assert.equal(requests[0].force, true, 'sign out must bypass the auth-config cache');
    const html = v.element('admin-auth').innerHTML;
    assert.equal(html.includes('id="admin-pw"'), password);
    assert.equal(html.includes('data-action="login-sso"'), sso);
    assert.equal(html.includes('data-action="login-huawei"'), huawei);
    assert.equal(v.S.phase, 'login');
  }
}

test('property: sign-out reflects every combination of the latest login-method switches', async () => {
  await signOutRule();
  await rejectMutant('29472f1', () => signOutRule({
    before: '    try { S.auth = await TW.authConfig({ force: true }); } catch (_) { /* 保留旧快照，至少不阻断登录 */ }', after: '',
  }), /sign out must re-read/);
  console.log('mutant killed: 29472f1 cached login methods on sign out');
});

function phaseRule(mutant) {
  const v = views(mutant);
  const headings = { login: '管理后台登录', offline: '未连接服务', forbidden: '当前账号没有管理员权限' };
  for (const oldPhase of ['boot', 'ready', 'forbidden', 'offline', 'login']) {
    for (const phase of Object.keys(headings)) {
      v.S.phase = oldPhase;
      v.renderAuth(phase);
      assert.ok(v.element('admin-auth').innerHTML.includes(headings[phase]), 'auth card must render requested phase, not previous state');
    }
  }
}

test('property: every authentication phase renders its own card independent of the previous phase', async () => {
  phaseRule();
  await throwMutant('e9d1d36', () => phaseRule({ before: '    const state = phase || S.phase;', after: '    const state = S.phase;' }), /requested phase/);
  console.log('mutant killed: e9d1d36 rendering the previous phase');
});

function callbackRule(mutant) {
  const v = views(mutant);
  v.S.settings = { callbackUrl: 'https://trip.example.com/api/auth/oidc/callback', sso: {} };
  v.S.ssoDraft = v.ssoDraftFrom({});
  for (const custom of [true, false, true]) {
    v.S.ssoDraft.customCallback = custom;
    v.S.ssoDraft.callbackUrl = 'https://custom.example.test/callback';
    const html = v.ssoPanelHTML();
    const input = /<input[^>]+id="sso-callback"[^>]*>/.exec(html)[0];
    assert.equal(/\breadonly\b/.test(input), !custom, 'a custom callback must be editable');
    const payload = v.ssoPayload(v.S.ssoDraft);
    assert.equal(payload.callbackUrl, custom ? 'https://custom.example.test/callback' : '', 'turning custom callback off must clear the stored value');
  }
  v.S.phase = 'ready';
  v.S.view = 'settings';
  const input = v.element('sso-callback', 'https://unsaved.example.test/callback');
  const issuer = v.element('sso-issuer', 'https://unsaved-idp.example.test');
  const panel = v.element('settings-sso');
  for (const checked of [true, false]) {
    v.listeners.get('change')({ target: { id: 'sso-custom-callback', checked } });
    assert.equal(input.readOnly, !checked);
    assert.equal(issuer.value, 'https://unsaved-idp.example.test');
    assert.equal(panel.outerHTML, '', 'changing callback mode must not replace unsaved inputs');
  }
}

test('property: custom callback toggles editability in place and clearing sends an explicit empty value', async () => {
  callbackRule();
  await throwMutant('03d408b-edit', () => callbackRule({ before: "(S.ssoDraft.customCallback ? '' : ' readonly')", after: "' readonly'" }), /custom callback must be editable/);
  await throwMutant('03d408b-clear', () => callbackRule({ before: "    else if (!d.customCallback) body.callbackUrl = '';", after: '' }), /must clear/);
  console.log('mutant killed: 03d408b readonly callback and omitted clear value');
});
