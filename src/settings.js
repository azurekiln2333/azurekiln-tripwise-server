'use strict';

const config = require('./config');
const db = require('./db');
const auth = require('./auth');
const appSettings = require('./app-settings');
const oauth2 = require('./oauth2');

function getLoginMethods() {
  const stored = db.load().settings.loginMethods;
  return { ...stored, password: config.forcePasswordLogin || stored.password };
}

function getSsoStatus() {
  const sso = db.load().settings.sso;
  return {
    enabled: sso.enabled === true,
    configured: Boolean(String(sso.issuer || '').trim() && String(sso.clientId || '').trim()),
    providerName: sso.providerName || '统一身份认证',
  };
}

function getEffectiveMethods() {
  const methods = getLoginMethods();
  const sso = getSsoStatus();
  return {
    password: methods.password,
    register: methods.password && methods.register && (!oauth2.gatewayEnabled() || Boolean(config.oauth2.registerUrl)),
    huawei: methods.huawei && Boolean(appSettings.huawei()),
    sso: sso.enabled && sso.configured,
  };
}

function settingsError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function assertNotLockout({ password, ssoEnabled }) {
  const storedPassword = db.load().settings.loginMethods.password === true;
  if (password && !(config.forcePasswordLogin && !storedPassword && ssoEnabled === false)) return;
  const sso = getSsoStatus();
  const available = (ssoEnabled === undefined ? sso.enabled : ssoEnabled) && sso.configured;
  if (!available || !db.listUsers().some((user) => auth.isAdmin(user) && String(user.ssoSubject || '').trim())) {
    throw settingsError(409, 'lockout_risk', '请先用 SSO 成功登录一个管理员账号，再关闭账号密码登录');
  }
}

function updateLoginMethods(next, actor) {
  if (!next || ['password', 'register', 'huawei'].some((key) => typeof next[key] !== 'boolean')) {
    throw settingsError(400, 'invalid_request', 'password、register、huawei 必须是布尔值');
  }
  if (next.password === false) assertNotLockout({ password: false, ssoEnabled: getSsoStatus().enabled });
  db.load().settings.loginMethods = { password: next.password, register: next.register, huawei: next.huawei };
  db.scheduleSave();
  db.addEvent({
    actor, action: 'settings.login_methods', target: { type: 'settings', id: 'login-methods', label: '登录方式' },
    detail: '更新账号密码登录、注册与华为账号登录开关',
  });
  return { loginMethods: getLoginMethods(), effectiveMethods: getEffectiveMethods() };
}

function isPasswordLoginDisabled() {
  return db.load().settings.loginMethods.password === false;
}

module.exports = {
  getLoginMethods, getEffectiveMethods, getSsoStatus, assertNotLockout, updateLoginMethods,
  isPasswordLoginDisabled,
};
