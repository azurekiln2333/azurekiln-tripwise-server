'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadApi } = require('./helpers/web-sandbox');

test('login artwork resolves relative to its stylesheet', () => {
  const stylesheet = path.resolve(__dirname, '../web/assets/style.css');
  const css = fs.readFileSync(stylesheet, 'utf8');
  const artwork = css.match(/url\("([^"]*login\.jpg)"\)/);
  assert.ok(artwork, 'login artwork must be declared');
  assert.ok(fs.existsSync(path.resolve(path.dirname(stylesheet), artwork[1])), 'login artwork must exist at the CSS-relative path');
});

function views() {
  const api = loadApi({ href: 'https://trip.example.com/' });
  // Expose view functions only inside this test; do not ship a testing global.
  const source = fs.readFileSync(path.resolve(__dirname, '../web/assets/app.js'), 'utf8').replace(/\r\n/g, '\n');
  const end = '  boot();\n})();';
  assert.ok(source.includes(end), 'app boot marker must stay unique');
  vm.runInContext(source.replace(end, '  window.views = { S, loginHTML, connCardHTML, menuHTML };\n})();'), api.context);
  const v = api.context.views;
  v.S.conn = { mode: 'remote', base: 'https://trip.example.com', sameOrigin: true, explicitBase: false, authMode: 'local' };
  return { ...v, api };
}

test('SSO-only login has one primary method, no credentials, register, separator or Huawei', () => {
  const { S, loginHTML } = views();
  S.auth = { methods: { password: false, register: false, huawei: false, sso: true }, sso: { providerName: '组织认证' } };
  const html = loginHTML();
  assert.match(html, /使用 组织认证 登录/);
  assert.match(html, /btn-primary btn-block" data-act="sso-login"/);
  for (const absent of ['id="lf-acc"', 'id="lf-pw"', 'data-mode="register"', 'class="or"', 'data-act="huawei"', '连接其他地址', '演示账号']) assert.ok(!html.includes(absent), absent);
  assert.equal((html.match(/data-act="sso-login"/g) || []).length, 1);
});

test('login methods exactly follow server flags and provider names are escaped', () => {
  const { S, loginHTML } = views();
  S.auth = { methods: { password: true, register: false, huawei: false, sso: true }, sso: { providerName: '<img src=x>' } };
  const html = loginHTML();
  assert.match(html, /id="lf-acc"/);
  assert.doesNotMatch(html, /data-mode="register"|data-act="huawei"|<img src=x>/);
  assert.match(html, /&lt;img src=x&gt;/);
  assert.match(html, /class="or"/);
  S.auth.methods = { password: false, register: true, huawei: false, sso: false };
  assert.match(loginHTML(), /当前没有可用的登录方式/);
  assert.doesNotMatch(loginHTML(), /id="lf-acc"|data-mode="register"/);
});

test('offline card offers retry and explicit demo without demo credentials or login methods', () => {
  const { S, loginHTML } = views();
  S.conn.mode = 'offline';
  S.auth = null;
  const html = loginHTML();
  assert.match(html, /未连接服务/);
  assert.match(html, /data-act="reconnect-login"/);
  assert.match(html, /data-act="use-demo"/);
  assert.doesNotMatch(html, /演示账号|13800138000|data-act="auth-submit"/);
});

test('demo credentials and address overrides only appear in the intended modes', () => {
  const { S, loginHTML, connCardHTML } = views();
  S.conn.mode = 'demo';
  S.auth = { methods: { password: true, register: true, huawei: false, sso: false } };
  assert.match(loginHTML(), /演示账号/);
  assert.match(connCardHTML(), /连接真实服务/);
  S.conn.mode = 'remote';
  S.conn.explicitBase = true;
  S.connOpen = true;
  assert.match(connCardHTML(), /id="api-base"/);
});

test('only administrators see the same-origin admin entry', () => {
  const { S, menuHTML } = views();
  S.user = { nickname: '旅人', account: 'user@example.com', role: 'user' };
  assert.doesNotMatch(menuHTML(), /管理后台/);
  S.user.role = 'admin';
  assert.match(menuHTML(), /href="\/admin"/);
  assert.match(menuHTML(), /管理后台/);
});
