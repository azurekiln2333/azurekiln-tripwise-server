'use strict';

const crypto = require('crypto');

/**
 * 携程分销联盟只读酒店信息/参考报价与 CPS 跳转适配器。
 * - 使用 Node.js >=22 原生 fetch 与 crypto（HMAC-SHA256 签名），零第三方 SDK。
 * - 权限分级：未开通实时价权限、未配置 API 密钥或上游限流（429）/超时时，自动降级为官方 CPS 跳转入口。
 */

const CTRIP_H5_SEARCH = 'https://m.ctrip.com/webapp/hotel/';
const CTRIP_H5_DETAIL = 'https://m.ctrip.com/webapp/hotel/hoteldetail/';
const CTRIP_APP_SCHEME = 'ctrip://wireless/hotel';
const DEFAULT_TIMEOUT_MS = 4500;

function isEnabled(cfg) {
  return Boolean(cfg && cfg.ctripEnabled);
}

function isConfigured(cfg) {
  return Boolean(cfg && cfg.ctripAllianceId && cfg.ctripSiteId);
}

function hasRealtimeApi(cfg) {
  return Boolean(isConfigured(cfg) && cfg.ctripRealtimePrice && cfg.ctripApiKey && cfg.ctripApiSecret);
}

function signRequest(params, apiSecret) {
  const canonical = Object.keys(params)
    .filter((key) => params[key] !== undefined && params[key] !== null && params[key] !== '')
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&');
  return crypto.createHmac('sha256', String(apiSecret)).update(canonical).digest('hex');
}

function buildOutboundLink({ channelHotelId, city, keyword, checkIn, checkOut, clickId } = {}, cfg = {}) {
  const h5 = channelHotelId
    ? new URL(`${encodeURIComponent(String(channelHotelId))}.html`, CTRIP_H5_DETAIL)
    : new URL(CTRIP_H5_SEARCH);

  if (cfg.ctripAllianceId) h5.searchParams.set('AllianceID', cfg.ctripAllianceId);
  if (cfg.ctripSiteId) h5.searchParams.set('SID', cfg.ctripSiteId);
  if (clickId) h5.searchParams.set('ouid', String(clickId));
  if (city) h5.searchParams.set('cityName', String(city));
  if (keyword) h5.searchParams.set('keyword', String(keyword));
  if (checkIn) h5.searchParams.set('checkIn', String(checkIn));
  if (checkOut) h5.searchParams.set('checkOut', String(checkOut));

  const appParams = new URLSearchParams();
  if (channelHotelId) appParams.set('hotelId', String(channelHotelId));
  if (city) appParams.set('cityName', String(city));
  if (checkIn) appParams.set('checkIn', String(checkIn));
  if (checkOut) appParams.set('checkOut', String(checkOut));
  if (cfg.ctripAllianceId) appParams.set('allianceid', cfg.ctripAllianceId);
  if (cfg.ctripSiteId) appParams.set('sid', cfg.ctripSiteId);
  if (clickId) appParams.set('ouid', String(clickId));

  return {
    channel: 'ctrip',
    targetUrl: h5.toString(),
    appUrl: `${CTRIP_APP_SCHEME}?${appParams.toString()}`,
  };
}

function buildFallbackItem({ city, keyword, checkIn, checkOut, channelHotelId, hotelName }, cfg, reason) {
  const link = buildOutboundLink({ channelHotelId, city, keyword: keyword || hotelName, checkIn, checkOut }, cfg);
  const label = hotelName || (keyword ? `${city} · ${keyword}` : `${city} 携程官方酒店列表`);
  return {
    channel: 'ctrip',
    channelHotelId: channelHotelId || `ctrip-search-${encodeURIComponent(String(city || 'cn'))}`,
    name: label,
    city: String(city || ''),
    address: '',
    starRating: null,
    score: null,
    latitude: null,
    longitude: null,
    coverImage: null,
    images: [],
    facilities: [],
    description: '当前展示携程官方直达入口，具体房型与实时价格请前往携程官方页面查看。',
    mode: 'cps_redirect_only',
    referencePrice: null,
    currency: 'CNY',
    fetchedAt: new Date().toISOString(),
    h5Url: link.targetUrl,
    deeplinkUrl: link.appUrl,
    degradedReason: reason,
  };
}

function mapHotelRecord(raw, params, cfg, fetchedAt) {
  const channelHotelId = String(raw.hotelId || raw.id || '');
  const link = buildOutboundLink({
    channelHotelId,
    city: raw.city || params.city,
    checkIn: params.checkIn,
    checkOut: params.checkOut,
  }, cfg);
  const price = Number(raw.referencePrice ?? raw.minPrice ?? raw.price);
  const hasPrice = Number.isFinite(price) && price >= 0;
  return {
    channel: 'ctrip',
    channelHotelId,
    name: String(raw.name || raw.hotelName || '').trim(),
    city: String(raw.city || raw.cityName || params.city || '').trim(),
    address: String(raw.address || '').trim(),
    starRating: Number.isFinite(Number(raw.starRating ?? raw.star)) ? Number(raw.starRating ?? raw.star) : null,
    score: Number.isFinite(Number(raw.score ?? raw.rating)) ? Number(raw.score ?? raw.rating) : null,
    latitude: Number.isFinite(Number(raw.latitude ?? raw.lat)) ? Number(raw.latitude ?? raw.lat) : null,
    longitude: Number.isFinite(Number(raw.longitude ?? raw.lng)) ? Number(raw.longitude ?? raw.lng) : null,
    coverImage: typeof raw.coverImage === 'string' ? raw.coverImage : (typeof raw.imageUrl === 'string' ? raw.imageUrl : null),
    images: Array.isArray(raw.images) ? raw.images.filter((v) => typeof v === 'string') : [],
    facilities: Array.isArray(raw.facilities) ? raw.facilities.filter((v) => typeof v === 'string') : [],
    description: String(raw.description || '').trim(),
    mode: hasPrice ? 'realtime_quote' : 'cps_redirect_only',
    referencePrice: hasPrice ? price : null,
    currency: raw.currency || 'CNY',
    fetchedAt,
    h5Url: raw.h5Url || link.targetUrl,
    deeplinkUrl: raw.deeplinkUrl || link.appUrl,
  };
}

async function callAllianceApi(pathname, queryParams, cfg, { fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const payload = {
    allianceId: cfg.ctripAllianceId,
    siteId: cfg.ctripSiteId,
    apiKey: cfg.ctripApiKey,
    timestamp,
    ...queryParams,
  };
  const signature = signRequest(payload, cfg.ctripApiSecret);
  const endpoint = new URL(pathname, `${cfg.ctripApiBaseUrl.replace(/\/+$/, '')}/`);
  for (const [key, value] of Object.entries(queryParams)) {
    if (value !== undefined && value !== null && value !== '') {
      endpoint.searchParams.set(key, String(value));
    }
  }
  const response = await fetchImpl(endpoint.toString(), {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'X-Ctrip-Alliance-Id': cfg.ctripAllianceId,
      'X-Ctrip-Site-Id': cfg.ctripSiteId,
      'X-Ctrip-Api-Key': cfg.ctripApiKey,
      'X-Ctrip-Timestamp': timestamp,
      'X-Ctrip-Signature': signature,
    },
    signal: AbortSignal.timeout(timeoutMs),
    redirect: 'error',
  });
  return response;
}

async function searchHotels(params, cfg, options = {}) {
  if (!isEnabled(cfg) || !isConfigured(cfg)) {
    return { items: [], mode: 'disabled', degraded: false };
  }
  if (!hasRealtimeApi(cfg)) {
    return {
      items: [buildFallbackItem(params, cfg, 'realtime_permission_disabled')],
      mode: 'cps_redirect_only',
      degraded: true,
      degradedReason: 'realtime_permission_disabled',
    };
  }
  try {
    const response = await callAllianceApi('alliance/hotel/search', {
      city: params.city,
      keyword: params.keyword,
      checkIn: params.checkIn,
      checkOut: params.checkOut,
      limit: params.limit || 20,
    }, cfg, options);

    if (response.status === 429) {
      if (response.body) await response.body.cancel().catch(() => {});
      return {
        items: [buildFallbackItem(params, cfg, 'rate_limited')],
        mode: 'cps_redirect_only',
        degraded: true,
        degradedReason: 'rate_limited',
      };
    }
    if (!response.ok) {
      if (response.body) await response.body.cancel().catch(() => {});
      const err = new Error(`ctrip upstream status ${response.status}`);
      err.code = response.status === 401 || response.status === 403 ? 'auth_error' : 'upstream_error';
      throw err;
    }
    const data = await response.json();
    const list = Array.isArray(data && data.hotels) ? data.hotels : (Array.isArray(data && data.items) ? data.items : []);
    const fetchedAt = new Date().toISOString();
    return {
      items: list.map((raw) => mapHotelRecord(raw, params, cfg, fetchedAt)),
      mode: 'realtime_quote',
      degraded: false,
    };
  } catch (err) {
    if (options.fallbackOnError !== false) {
      return {
        items: [buildFallbackItem(params, cfg, err.name === 'TimeoutError' ? 'timeout' : (err.code || 'upstream_error'))],
        mode: 'cps_redirect_only',
        degraded: true,
        degradedReason: err.name === 'TimeoutError' ? 'timeout' : (err.code || 'upstream_error'),
        upstreamError: err,
      };
    }
    throw err;
  }
}

async function getHotelDetail(channelHotelId, params, cfg, options = {}) {
  if (!isEnabled(cfg) || !isConfigured(cfg)) return null;
  if (!hasRealtimeApi(cfg)) {
    return buildFallbackItem({ ...params, channelHotelId }, cfg, 'realtime_permission_disabled');
  }
  const response = await callAllianceApi(`alliance/hotel/detail/${encodeURIComponent(String(channelHotelId))}`, {
    checkIn: params.checkIn,
    checkOut: params.checkOut,
  }, cfg, options);
  if (response.status === 404) {
    if (response.body) await response.body.cancel().catch(() => {});
    return null;
  }
  if (response.status === 429) {
    if (response.body) await response.body.cancel().catch(() => {});
    return buildFallbackItem({ ...params, channelHotelId }, cfg, 'rate_limited');
  }
  if (!response.ok) {
    if (response.body) await response.body.cancel().catch(() => {});
    throw new Error(`ctrip detail upstream status ${response.status}`);
  }
  const data = await response.json();
  const raw = (data && data.hotel) || data;
  if (!raw || typeof raw !== 'object') return null;
  return mapHotelRecord({ ...raw, hotelId: raw.hotelId || channelHotelId }, params, cfg, new Date().toISOString());
}

async function testConnection(cfg, options = {}) {
  if (!isConfigured(cfg)) {
    return { channel: 'ctrip', ok: false, error: 'not_configured', error_description: '请先配置携程 Alliance ID 与 Site ID' };
  }
  if (!cfg.ctripRealtimePrice || !cfg.ctripApiKey || !cfg.ctripApiSecret) {
    return {
      channel: 'ctrip',
      ok: true,
      mode: 'cps_redirect_only',
      message: '携程基础 CPS 归因参数有效（未开启实时报价 API，将使用官方 CPS 跳转）',
    };
  }
  try {
    const response = await callAllianceApi('alliance/ping', {}, cfg, { ...options, timeoutMs: options.timeoutMs || 5000 });
    if (response.body) await response.body.cancel().catch(() => {});
    if (response.status === 401 || response.status === 403) {
      return { channel: 'ctrip', ok: false, error: 'signature_error', error_description: '携程分销联盟凭据或签名校验失败' };
    }
    if (!response.ok) {
      return { channel: 'ctrip', ok: false, error: 'connection_failed', error_description: '携程分销联盟服务返回异常，请检查地址与权限' };
    }
    return { channel: 'ctrip', ok: true, mode: 'realtime_quote', message: '携程分销联盟接口连通正常' };
  } catch (err) {
    return {
      channel: 'ctrip',
      ok: false,
      error: err.name === 'TimeoutError' ? 'timeout' : 'connection_failed',
      error_description: '无法连接携程分销联盟服务，请检查网络与接口地址',
    };
  }
}

module.exports = {
  channel: 'ctrip',
  isEnabled,
  isConfigured,
  hasRealtimeApi,
  signRequest,
  buildOutboundLink,
  searchHotels,
  getHotelDetail,
  testConnection,
};
