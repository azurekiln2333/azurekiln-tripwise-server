'use strict';

const appSettings = require('./app-settings');

class HuaweiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readJson(response) {
  const text = await response.text();
  try { return text ? JSON.parse(text) : {}; } catch (_) { return {}; }
}

async function providerResponse(url, options, message) {
  try {
    const response = await fetch(url, { ...options, redirect: 'error' });
    return { ok: response.ok, payload: await readJson(response) };
  } catch (_) { throw new HuaweiError(502, message); }
}

async function exchangeAuthorizationCode(code) {
  const huawei = appSettings.huawei();
  if (!huawei) {
    throw new HuaweiError(501, '服务端未配置 Huawei Account Kit');
  }
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: huawei.clientId,
    client_secret: huawei.clientSecret,
    code,
  });
  const tokenResponse = await providerResponse(huawei.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  }, 'Huawei 授权码兑换失败');
  const tokens = tokenResponse.payload;
  if (!tokenResponse.ok || !tokens.access_token) {
    throw new HuaweiError(502, 'Huawei 授权码兑换失败');
  }

  const userResponse = await providerResponse(huawei.userInfoUrl, {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  }, 'Huawei 用户信息获取失败');
  const profile = userResponse.payload;
  if (!userResponse.ok) {
    throw new HuaweiError(502, 'Huawei 用户信息获取失败');
  }
  const unionId = String(profile.union_id || profile.unionId || '').trim();
  const openId = String(profile.open_id || profile.openId || profile.sub || '').trim();
  if (!unionId && !openId) {
    throw new HuaweiError(502, 'Huawei 用户信息缺少稳定标识');
  }
  return {
    unionId: unionId || null,
    openId: openId || null,
    nickname: String(profile.display_name || profile.nickname || '华为用户').trim() || '华为用户',
  };
}

module.exports = { exchangeAuthorizationCode };
