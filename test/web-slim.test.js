'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadApi } = require('./helpers/web-sandbox');

const read = (name) => fs.readFileSync(path.resolve(__dirname, '../web', name), 'utf8').replace(/\r\n/g, '\n');
const user = { id: 'slim-user', account: 'user@example.test', nickname: '<旅人>', source: 'local', role: 'admin' };
const auth = { methods: { password: true, register: true, huawei: false, sso: false } };
const connection = (mode = 'remote', base = 'https://trip.example.test') => ({ mode, base, sameOrigin: true, explicitBase: false });
const clutter = /已连接服务|本地 JWT|运行正常|服务连接正常/;

// 与现有视图测试相同：只在 vm 里暴露函数，不向生产页面增加测试入口。
function views(admin = false) {
  const api = loadApi({ href: 'https://trip.example.test/' + (admin ? 'admin' : '') });
  const nodes = new Map();
  const queries = [];
  function node(id) {
    if (nodes.has(id)) return nodes.get(id);
    const classes = new Set();
    const element = {
      id, innerHTML: '', outerHTML: '', textContent: '', hidden: false, open: false, value: '', dataset: {}, disabled: false,
      classList: { add: (name) => classes.add(name), remove: (name) => classes.delete(name), contains: (name) => classes.has(name), toggle() {} },
      setAttribute() {}, removeAttribute() {}, addEventListener() {}, closest: () => null,
      querySelector: () => null, matches: () => false, focus() {}, showModal() { this.open = true; }, close() { this.open = false; },
    };
    nodes.set(id, element);
    return element;
  }
  api.context.document = {
    body: node('body'), activeElement: null, documentElement: node('html'),
    querySelector(selector) { queries.push(selector); return /^#[\w-]+$/.test(selector) ? node(selector.slice(1)) : null; },
    querySelectorAll: () => [], getElementById: node, addEventListener() {},
  };
  api.context.requestAnimationFrame = (fn) => fn();
  api.context.addEventListener = () => {};
  api.context.setTimeout = () => 0;
  api.context.clearTimeout = () => {};
  const source = read('assets/' + (admin ? 'admin.js' : 'app.js'));
  const marker = admin
    ? "  document.addEventListener('DOMContentLoaded', () => { show('boot'); applyTheme(TW.store.get('tw.theme')); boot(); });"
    : '  boot();\n})();';
  assert.equal(source.split(marker).length, 2, 'startup marker is unique');
  const exports = admin
    ? 'S, settingsHTML, loginPanelHTML, ssoGuideHTML, ssoPanelHTML, appSettingsHTML, ssoDraftFrom, aiDraftFrom, huaweiDraftFrom, accessDraftFrom, sessionsDraftFrom, overviewHTML, aiTestHTML, ssoTestHTML, listHTML'
    : 'S, loginHTML, connCardHTML, menuHTML, renderChrome, openAccount, doReconnect';
  vm.runInContext(source.replace(marker, '  window.slimViews = { ' + exports + ' };' + (admin ? '' : '\n})();')), api.context);
  const v = api.context.slimViews;
  v.S.conn = connection();
  v.S.auth = auth;
  v.S.user = { ...user };
  api.TW.authConfig = async () => auth;
  api.TW.session = () => null;
  return { ...v, api, node, queries };
}

function settingsViews() {
  const v = views(true);
  v.S.settings = {
    loginMethods: { password: true, register: true, huawei: true },
    effectiveMethods: { password: true, register: true, huawei: true, sso: true },
    sso: { enabled: true, configured: true, issuer: 'https://idp.example.test', clientId: 'client', hasClientSecret: true },
    ai: { configured: true, hasApiKey: true, model: 'model' },
    huawei: { configured: true, hasClientSecret: true, clientId: 'client' }, access: {}, sessions: {},
  };
  v.S.loginDraft = { ...v.S.settings.loginMethods };
  v.S.ssoDraft = v.ssoDraftFrom(v.S.settings.sso);
  for (const group of ['ai', 'huawei', 'access', 'sessions']) v.S[group + 'Draft'] = v[group + 'DraftFrom'](v.S.settings[group]);
  v.S.ssoAdmins = { loading: false, count: 1, failed: false };
  return v;
}

test('remote login and chrome omit connection success text, dots and empty status cards', () => {
  const v = views();
  const html = v.loginHTML();
  assert.doesNotMatch(html, clutter);
  assert.doesNotMatch(html, /conn-card|class="dot/);
  assert.match(html, /id="lf-acc"/);
  assert.match(html, /id="lf-pw"/);
  assert.match(html, /data-act="auth-submit"/);
  assert.doesNotMatch(read('index.html'), /conn-chip/);
  v.renderChrome();
  assert.equal(v.queries.includes('#conn-chip'), false, 'rendering must not access the removed chip');
  assert.match(v.node('me-btn').innerHTML, /&lt;旅人&gt;/);
  const menu = v.menuHTML();
  assert.doesNotMatch(menu, clutter);
  assert.doesNotMatch(menu, /class="dot/);
  assert.match(menu, /data-act="reconnect"/, 'keep the reconnect action, not its status display');
  assert.match(menu, /href="\/admin"/);
});

test('offline and auth-config errors keep retry and explicit demo actions without decorative dots', () => {
  const v = views();
  v.S.conn = connection('offline');
  v.S.auth = null;
  const html = v.loginHTML();
  assert.match(html, /未连接服务/);
  assert.match(html, /请稍后重试/);
  assert.match(html, /data-act="reconnect-login"/);
  assert.match(html, /data-act="use-demo"/);
  assert.doesNotMatch(html, /class="dot/);
  v.S.conn = connection();
  v.S.loginNotice = '无法读取登录方式，请重新检测连接';
  assert.match(v.loginHTML(), /无法读取登录方式，请重新检测连接/);
  assert.match(v.loginHTML(), /data-act="reconnect-login"/);
  v.S.conn.explicitBase = true;
  v.S.connOpen = true;
  assert.match(v.connCardHTML(), /id="api-base"/);
  v.S.conn = connection('demo');
  v.S.auth = auth;
  assert.match(v.loginHTML(), /演示账号/);
  assert.match(v.connCardHTML(), /连接真实服务/);
});

test('account details keep identity and actionable errors without token status or introspection', async () => {
  const v = views();
  let introspections = 0;
  v.api.TW.me = async () => ({ ...user });
  v.api.TW.introspect = async () => { introspections++; return { active: true, exp: Date.now() / 1000 + 120 }; };
  await v.openAccount();
  const html = v.node('acct-body').innerHTML;
  assert.equal(introspections, 0, 'no request solely for a deleted token display');
  assert.doesNotMatch(html, /认证模式|访问令牌|有效|已失效/);
  assert.doesNotMatch(html, clutter);
  assert.match(html, /&lt;旅人&gt;/);
  assert.match(html, /用户 ID/);
  assert.match(html, /管理员/);
  v.api.TW.me = async () => { throw new Error('登录已过期，请重新登录'); };
  await v.openAccount();
  assert.match(v.node('acct-body').innerHTML, /登录已过期，请重新登录/);
});

for (const [fromLogin, nextMode, nextBase] of [[true, 'remote'], [false, 'remote'], [true, 'demo'], [false, 'remote', 'https://other.example.test']]) {
  test('connection changes stay quiet: ' + JSON.stringify({ fromLogin, nextMode, nextBase }), async () => {
    const v = views();
    const next = connection(nextMode, nextBase);
    v.api.TW.connect = async () => next;
    v.api.TW.useDemo = async () => next;
    await v.doReconnect(null, nextBase, fromLogin, nextMode === 'demo' ? 'demo' : undefined);
    assert.equal(v.node('toast').innerHTML, '', 'no connection-success or mode-switch toast');
    assert.equal(v.S.loginNotice, null, 'do not replace the login form with a connection-success notice');
  });
}

test('a failed reconnect still asks the user to retry', async () => {
  const v = views();
  v.api.TW.connect = async () => connection('offline');
  await v.doReconnect(null, null, true);
  assert.match(v.node('toast').innerHTML, /未连接服务，请稍后重试/);
  assert.match(v.node('login').innerHTML, /data-act="reconnect-login"/);
});

test('admin forms retain checked switches and secret controls without configuration or progress badges', () => {
  const v = settingsViews();
  for (const enabled of [true, false]) {
    v.S.ssoDraft.enabled = enabled;
    v.S.loginDraft.password = enabled;
    const html = v.settingsHTML();
    assert.doesNotMatch(html, /class="badge|实际生效|当前不生效|配置完成|已完成/);
    assert.match(html, new RegExp('id="sso-enabled"' + (enabled ? ' checked' : '>')));
    assert.match(html, new RegExp('id="login-password"' + (enabled ? ' checked' : '>')));
    assert.match(html, /已保存，留空不修改/);
    assert.match(html, /data-action="test-ai"/);
    assert.match(html, /data-action="test-sso"/);
    assert.match(html, /data-action="save-login-methods"/);
  }
  v.S.settings.huaweiConfigured = false;
  v.S.settings.effectiveMethods.huawei = false;
  assert.match(v.loginPanelHTML(), /未配置华为凭据/);
  v.S.loginError = '请先用 SSO 成功登录一个管理员账号';
  assert.match(v.loginPanelHTML(), /请先用 SSO 成功登录一个管理员账号/);
  v.S.ssoAdmins = { loading: false, count: 0 };
  assert.match(v.ssoGuideHTML(), /关闭账号密码会被服务端拒绝/);
});

test('admin overview omits healthy authentication rows but retains actionable warnings and resource filters', () => {
  const v = settingsViews();
  const data = { counts: {}, attention: { ssoEnabled: true, ssoConfigured: true, passwordLogin: true } };
  assert.doesNotMatch(v.overviewHTML(data), /已开启并配置完成|状态未知|运行正常/);
  data.attention.ssoConfigured = false;
  assert.match(v.overviewHTML(data), /请到接入设置确认至少一种可用登录方式/);
  v.S.view = 'users';
  v.S.list.filter = 'disabled';
  assert.match(v.listHTML(), /value="disabled" selected/);
  assert.match(v.listHTML(), /data-action="clear-filters"/);
});

test('user-requested connection tests keep success results and escaped errors', () => {
  const v = settingsViews();
  v.S.aiTest = { ok: true, model: 'test-model' };
  assert.match(v.aiTestHTML(), /连接成功：test-model/);
  v.S.ssoTest = { ok: false, error_description: '<provider-error>' };
  assert.match(v.ssoTestHTML(), /连接失败：&lt;provider-error&gt;/);
});
