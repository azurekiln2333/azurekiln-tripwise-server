'use strict';

const config = require('./config');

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

async function exchangeAuthorizationCode(code) {
  if (!config.huawei.clientId || !config.huawei.clientSecret) {
    throw new HuaweiError(501, '服务端未配置 Huawei Account Kit');
  }
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: config.huawei.clientId,
    client_secret: config.huawei.clientSecret,
    code,
  });
  const tokenResponse = await fetch(config.huawei.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const tokens = await readJson(tokenResponse);
  if (!tokenResponse.ok || !tokens.access_token) {
    throw new HuaweiError(502, tokens.error_description || 'Huawei 授权码兑换失败');
  }

  const userResponse = await fetch(config.huawei.userInfoUrl, {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  const profile = await readJson(userResponse);
  if (!userResponse.ok) {
    throw new HuaweiError(502, profile.error_description || 'Huawei 用户信息获取失败');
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
