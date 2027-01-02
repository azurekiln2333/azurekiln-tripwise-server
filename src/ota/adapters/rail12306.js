'use strict';

/**
 * 12306 严格中性官方跳转适配器。
 * 合规护栏：零爬虫、零接口逆向、零余票抓取、零账号收集、非代购、非代理。
 * 仅根据站名与日期参数构造官方 H5 与 App 跳转链接，并强制返回合规免责声明。
 */

const RAIL_DISCLAIMER = '本平台仅提供中国铁路 12306 官方中性跳转入口，不提供代购、抢票、余票抓取或代理购票服务；车次、余票与票价请以 12306 官方平台实时页面为准。';
const OFFICIAL_H5_BASE = 'https://kyfw.12306.cn/otn/leftTicket/init';
const OFFICIAL_APP_BASE = 'cn.12306://ticket/query';

function sanitizeStation(value) {
  if (value === undefined || value === null) return '';
  const text = String(value).trim();
  if (!text) return '';
  // 仅保留中英文、数字、空格与连字符，防止注入非法字符。
  return text.replace(/[^\u4e00-\u9fffA-Za-z0-9\s-]/g, '').slice(0, 32).trim();
}

function sanitizeDate(value) {
  if (!value) return '';
  const text = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return '';
  const parsed = Date.parse(`${text}T00:00:00Z`);
  if (Number.isNaN(parsed)) return '';
  return text;
}

function isEnabled(cfg) {
  return Boolean(cfg && cfg.rail12306Enabled);
}

function isConfigured() {
  return true;
}

function buildOutboundLink({ from, to, date } = {}, cfg = {}) {
  const fromStation = sanitizeStation(from);
  const toStation = sanitizeStation(to);
  const travelDate = sanitizeDate(date);

  const h5 = new URL(OFFICIAL_H5_BASE);
  if (fromStation) h5.searchParams.set('from', fromStation);
  if (toStation) h5.searchParams.set('to', toStation);
  if (travelDate) h5.searchParams.set('date', travelDate);

  const appParams = new URLSearchParams();
  if (fromStation) appParams.set('from', fromStation);
  if (toStation) appParams.set('to', toStation);
  if (travelDate) appParams.set('date', travelDate);
  const appQuery = appParams.toString();

  return {
    channel: 'rail12306',
    neutralRedirect: true,
    isAgency: false,
    from: fromStation || null,
    to: toStation || null,
    date: travelDate || null,
    targetUrl: h5.toString(),
    appUrl: appQuery ? `${OFFICIAL_APP_BASE}?${appQuery}` : OFFICIAL_APP_BASE,
    disclaimer: RAIL_DISCLAIMER,
    disclaimerVersion: (cfg && cfg.disclaimerVersion) || 'v1',
  };
}

async function testConnection(cfg) {
  // 严格禁止对 12306 发起任何探测抓取请求，仅返回本地配置状态。
  return {
    channel: 'rail12306',
    ok: true,
    enabled: isEnabled(cfg),
    mode: 'neutral_redirect_only',
    message: isEnabled(cfg)
      ? '12306 中性官方跳转已启用（零抓取、纯官方链接拼装）'
      : '12306 中性官方跳转当前已关闭',
  };
}

module.exports = {
  channel: 'rail12306',
  RAIL_DISCLAIMER,
  OFFICIAL_H5_BASE,
  OFFICIAL_APP_BASE,
  isEnabled,
  isConfigured,
  buildOutboundLink,
  testConnection,
};
