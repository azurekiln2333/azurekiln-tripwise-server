'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { openViews } = require('./helpers/web-views');

const read = (name) => fs.readFileSync(path.resolve(__dirname, '../web', name), 'utf8').replace(/\r\n/g, '\n');
const user = { id: 'slim-user', account: 'user@example.test', nickname: '<旅人>', source: 'local', role: 'admin' };
const auth = { methods: { password: true, register: true, huawei: false, sso: false } };
const connection = (mode = 'remote', base = 'https://trip.example.test') => ({ mode, base, sameOrigin: true, explicitBase: false });
const clutter = /已连接服务|本地 JWT|运行正常|服务连接正常/;

const APP = `
  export { S } from './store.js';
  export { openAccount } from './overlays.js';
  export { reconnect } from './session.js';
  export { default as AccountDialog } from './dialogs/AccountDialog.vue';
  export { default as AccountMenu } from './components/AccountMenu.vue';
  export { default as App } from './App.vue';
  export { default as AppTopbar } from './components/AppTopbar.vue';
  export { default as ConnCard } from './components/ConnCard.vue';
  export { default as LoginView } from './views/LoginView.vue';
`;
const ADMIN = `
  export { S } from './store.js';
  export { useServerSettings } from './settings/load.js';
  export { default as ListView } from './views/ListView.vue';
  export { default as LoginPanel } from './settings/LoginPanel.vue';
  export { default as OverviewView } from './views/OverviewView.vue';
  export { default as SettingsView } from './views/SettingsView.vue';
  export { default as SsoGuide } from './settings/SsoGuide.vue';
`;

async function views(admin = false) {
  const v = await openViews(admin ? 'admin' : 'app', admin ? ADMIN : APP, { href: 'https://trip.example.test/' + (admin ? 'admin' : '') });
  v.S.conn = connection();
  v.S.auth = auth;
  if (!admin) v.S.user = { ...user };
  v.TW.authConfig = async () => auth;
  v.TW.session = () => null;
  return v;
}

async function settingsViews() {
  const v = await views(true);
  Object.assign(v.S, { phase: 'ready', view: 'settings', seq: 1, body: { state: 'ready' } });
  v.useServerSettings({
    loginMethods: { password: true, register: true, huawei: true },
    effectiveMethods: { password: true, register: true, huawei: true, sso: true },
    sso: { enabled: true, configured: true, issuer: 'https://idp.example.test', clientId: 'client', hasClientSecret: true },
    ai: { configured: true, hasApiKey: true, model: 'model' },
    huawei: { configured: true, hasClientSecret: true, clientId: 'client' }, access: {}, sessions: {},
  });
  v.S.ssoAdmins = { loading: false, count: 1 };
  return v;
}

test('remote login and chrome omit connection success text, dots and empty status cards', async () => {
  const v = await views();
  const html = v.html(v.LoginView);
  assert.doesNotMatch(html, clutter);
  assert.doesNotMatch(html, /conn-card|class="dot/);
  assert.match(html, /id="lf-acc"/);
  assert.match(html, /id="lf-pw"/);
  assert.match(html, /data-act="auth-submit"/);
  assert.doesNotMatch(read('index.html'), /conn-chip/);
  const bar = v.html(v.AppTopbar);
  assert.doesNotMatch(bar, /conn-chip/, 'rendering must not bring back the removed chip');
  assert.match(bar, /&lt;旅人&gt;/);
  const menu = v.html(v.AccountMenu);
  assert.doesNotMatch(menu, clutter);
  assert.doesNotMatch(menu, /class="dot/);
  assert.match(menu, /data-act="reconnect"/, 'keep the reconnect action, not its status display');
  assert.match(menu, /href="\/admin"/);
});

test('offline and auth-config errors keep retry and explicit demo actions without decorative dots', async () => {
  const v = await views();
  v.S.conn = connection('offline');
  v.S.auth = null;
  const html = v.html(v.LoginView);
  assert.match(html, /未连接服务/);
  assert.match(html, /请稍后重试/);
  assert.match(html, /data-act="reconnect-login"/);
  assert.match(html, /data-act="use-demo"/);
  assert.doesNotMatch(html, /class="dot/);
  v.S.conn = connection();
  v.S.loginNotice = '无法读取登录方式，请重新检测连接';
  assert.match(v.html(v.LoginView), /无法读取登录方式，请重新检测连接/);
  assert.match(v.html(v.LoginView), /data-act="reconnect-login"/);
  v.S.conn.explicitBase = true;
  v.S.connOpen = true;
  assert.match(v.html(v.ConnCard), /id="api-base"/);
  v.S.conn = connection('demo');
  v.S.auth = auth;
  assert.match(v.html(v.LoginView), /演示账号/);
  assert.match(v.html(v.ConnCard), /连接真实服务/);
});

test('account details keep identity and actionable errors without token status or introspection', async () => {
  const v = await views();
  let introspections = 0;
  v.TW.me = async () => ({ ...user });
  v.TW.introspect = async () => { introspections++; return { active: true, exp: Date.now() / 1000 + 120 }; };
  await v.openAccount();
  const html = v.html(v.AccountDialog);
  assert.equal(introspections, 0, 'no request solely for a deleted token display');
  assert.doesNotMatch(html, /认证模式|访问令牌|有效|已失效/);
  assert.doesNotMatch(html, clutter);
  assert.match(html, /&lt;旅人&gt;/);
  assert.match(html, /用户 ID/);
  assert.match(html, /管理员/);
  v.TW.me = async () => { throw new Error('登录已过期，请重新登录'); };
  await v.openAccount();
  assert.match(v.html(v.AccountDialog), /登录已过期，请重新登录/);
});

for (const [fromLogin, nextMode, nextBase] of [[true, 'remote'], [false, 'remote'], [true, 'demo'], [false, 'remote', 'https://other.example.test']]) {
  test('connection changes stay quiet: ' + JSON.stringify({ fromLogin, nextMode, nextBase }), async () => {
    const v = await views();
    const next = connection(nextMode, nextBase);
    v.TW.connect = async () => next;
    v.TW.useDemo = async () => next;
    v.mount(v.App);
    await v.reconnect(nextMode === 'demo' ? 'demo' : nextBase, fromLogin);
    await v.settle();
    assert.equal(v.$('#toast').textContent, '', 'no connection-success or mode-switch toast');
    assert.equal(v.S.loginNotice, null, 'do not replace the login form with a connection-success notice');
  });
}

test('a failed reconnect still asks the user to retry', async () => {
  const v = await views();
  v.TW.connect = async () => connection('offline');
  v.mount(v.App);
  await v.reconnect(null, true);
  await v.settle();
  assert.match(v.$('#toast').textContent, /未连接服务，请稍后重试/);
  assert.match(v.$('#login').innerHTML, /data-act="reconnect-login"/);
});

test('admin forms retain checked switches and secret controls without configuration or progress badges', async () => {
  const v = await settingsViews();
  for (const enabled of [true, false]) {
    v.S.drafts.sso.enabled = enabled;
    v.S.drafts.login.password = enabled;
    const html = v.html(v.SettingsView);
    assert.doesNotMatch(html, /class="badge|实际生效|当前不生效|配置完成|已完成/);
    assert.match(html, new RegExp('id="sso-enabled" type="checkbox"' + (enabled ? ' checked' : '>')));
    assert.match(html, new RegExp('id="login-password" type="checkbox"' + (enabled ? ' checked' : '>')));
    assert.match(html, /已保存，留空不修改/);
    assert.match(html, /data-action="test-ai"/);
    assert.match(html, /data-action="test-sso"/);
    assert.match(html, /data-action="save-login-methods"/);
  }
  v.S.settings.huaweiConfigured = false;
  v.S.settings.effectiveMethods.huawei = false;
  assert.match(v.html(v.LoginPanel), /未配置华为凭据/);
  v.S.drafts.login.password = true;
  v.TW.admin = { settings: { updateLoginMethods: async () => { throw new Error('请先用 SSO 成功登录一个管理员账号'); } } };
  v.mount(v.LoginPanel);
  await v.click('[data-action="save-login-methods"]');
  assert.match(v.$('#login-method-error').textContent, /请先用 SSO 成功登录一个管理员账号/);
  v.S.ssoAdmins = { loading: false, count: 0 };
  assert.match(v.html(v.SsoGuide), /关闭账号密码会被服务端拒绝/);
});

test('admin overview omits healthy authentication rows but retains actionable warnings and resource filters', async () => {
  const v = await settingsViews();
  v.S.overview = { counts: {}, attention: { ssoEnabled: true, ssoConfigured: true, passwordLogin: true } };
  assert.doesNotMatch(v.html(v.OverviewView), /已开启并配置完成|状态未知|运行正常/);
  v.S.overview.attention.ssoConfigured = false;
  assert.match(v.html(v.OverviewView), /请到接入设置确认至少一种可用登录方式/);
  v.S.view = 'users';
  v.S.list.filter = 'disabled';
  assert.match(v.html(v.ListView), /value="disabled" selected/);
  assert.match(v.html(v.ListView), /data-action="clear-filters"/);
});

test('user-requested connection tests keep success results and escaped errors', async () => {
  const v = await settingsViews();
  v.TW.admin = { settings: {
    testAi: async () => ({ ok: true, model: 'test-model' }),
    testSso: async () => ({ ok: false, error_description: '<provider-error>' }),
  } };
  v.S.drafts.sso.providerName = '测试 IdP';
  v.mount(v.SettingsView);
  await v.click('[data-action="test-ai"]');
  assert.match(v.$('#ai-test-result').innerHTML, /连接成功：test-model/);
  await v.click('[data-action="test-sso"]');
  assert.match(v.$('#sso-test-result').innerHTML, /连接失败：&lt;provider-error&gt;/);
  assert.deepEqual(v.warnings, []);
});
