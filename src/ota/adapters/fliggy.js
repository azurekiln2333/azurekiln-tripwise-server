'use strict';

const crypto = require('crypto');

/**
 * 淘宝联盟 / 阿里妈妈（飞猪酒店）官方签名请求与 CPS 转链适配器。
 * - 使用 Node.js >=22 原生 fetch 与 crypto（TOP MD5 签名规范），零第三方 SDK。
 * - 仅查询官方淘宝客物料/酒店参考信息并构造官方 CPS 跳转链接，严禁自营下单或爬虫抓取。
 */

const FLIGGY_H5_SEARCH = 'https://h5.m.taobao.com/trip/hotel/search/index.html';
const FLIGGY_H5_DETAIL = 'https://h5.m.taobao.com/trip/hotel/detail/detail.html';
const FLIGGY_APP_SCHEME = 'fliggy://hotel';
const DEFAULT_TIMEOUT_MS = 4500;

function isEnabled(cfg) {
  return Boolean(cfg && cfg.fliggyEnabled);
}

function isConfigured(cfg) {
  return Boolean(cfg && cfg.fliggyAppKey && cfg.fliggyAppSecret && cfg.fliggyAdzoneId);
}

function formatTopTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} `
    + `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** 淘宝开放平台（TOP）标准 MD5 签名：secret + sorted(k+v) + secret -> 大写十六进制。 */
function signTopParams(params, appSecret) {
  const keys = Object.keys(params)
    .filter((key) => key !== 'sign' && params[key] !== undefined && params[key] !== null && params[key] !== '')
    .sort();
  let joined = String(appSecret);
  for (const key of keys) {
    joined += `${key}${params[key]}`;
  }
  joined += String(appSecret);
  return crypto.createHash('md5').update(joined, 'utf8').digest('hex').toUpperCase();
}

function buildOutboundLink({ channelHotelId, city, keyword, checkIn, checkOut, clickId, clickUrl } = {}, cfg = {}) {
  let target;
  if (clickUrl && /^https:\/\/[^/?#]+/i.test(clickUrl)) {
    target = new URL(clickUrl);
  } else {
    target = new URL(channelHotelId ? FLIGGY_H5_DETAIL : FLIGGY_H5_SEARCH);
    if (channelHotelId) target.searchParams.set('shid', String(channelHotelId));
    if (city) target.searchParams.set('cityName', String(city));
    if (keyword) target.searchParams.set('keyword', String(keyword));
    if (checkIn) target.searchParams.set('checkIn', String(checkIn));
    if (checkOut) target.searchParams.set('checkOut', String(checkOut));
  }
  if (cfg.fliggyAdzoneId && !target.searchParams.has('adzone_id')) {
    target.searchParams.set('adzone_id', cfg.fliggyAdzoneId);
  }
  if (clickId) target.searchParams.set('relation_id', String(clickId));

  const appParams = new URLSearchParams();
  if (channelHotelId) appParams.set('shid', String(channelHotelId));
  if (city) appParams.set('cityName', String(city));
  if (checkIn) appParams.set('checkIn', String(checkIn));
  if (checkOut) appParams.set('checkOut', String(checkOut));
  if (cfg.fliggyAdzoneId) appParams.set('adzone_id', cfg.fliggyAdzoneId);
  if (clickId) appParams.set('relation_id', String(clickId));

  return {
    channel: 'fliggy',
    targetUrl: target.toString(),
    appUrl: `${FLIGGY_APP_SCHEME}?${appParams.toString()}`,
  };
}

function buildFallbackItem({ city, keyword, checkIn, checkOut, channelHotelId, hotelName }, cfg, reason) {
  const link = buildOutboundLink({ channelHotelId, city, keyword: keyword || hotelName, checkIn, checkOut }, cfg);
  const label = hotelName || (keyword ? `${city} · ${keyword}` : `${city} 飞猪官方酒店列表`);
  return {
    channel: 'fliggy',
    channelHotelId: channelHotelId || `fliggy-search-${encodeURIComponent(String(city || 'cn'))}`,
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
    description: '当前展示飞猪官方直达入口，具体房型与实时价格请前往飞猪/淘宝官方页面查看。',
    mode: 'cps_redirect_only',
    referencePrice: null,
    currency: 'CNY',
    fetchedAt: new Date().toISOString(),
    h5Url: link.targetUrl,
    deeplinkUrl: link.appUrl,
    degradedReason: reason,
  };
}

function mapMaterialItem(raw, params, cfg, fetchedAt) {
  const channelHotelId = String(raw.item_id || raw.hotelId || raw.id || '');
  const clickUrl = raw.url || raw.click_url || raw.coupon_share_url || null;
  const link = buildOutboundLink({
    channelHotelId,
    city: raw.city || params.city,
    checkIn: params.checkIn,
    checkOut: params.checkOut,
    clickUrl: clickUrl && clickUrl.startsWith('//') ? `https:${clickUrl}` : clickUrl,
  }, cfg);
  const price = Number(raw.zk_final_price ?? raw.referencePrice ?? raw.reserve_price ?? raw.price);
  const hasPrice = Number.isFinite(price) && price >= 0;
  const coverImage = raw.pict_url || raw.coverImage || null;
  return {
    channel: 'fliggy',
    channelHotelId,
    name: String(raw.title || raw.name || '').trim(),
    city: String(raw.provcity || raw.city || params.city || '').trim(),
    address: String(raw.address || '').trim(),
    starRating: Number.isFinite(Number(raw.starRating)) ? Number(raw.starRating) : null,
    score: Number.isFinite(Number(raw.score)) ? Number(raw.score) : null,
    latitude: Number.isFinite(Number(raw.latitude ?? raw.lat)) ? Number(raw.latitude ?? raw.lat) : null,
    longitude: Number.isFinite(Number(raw.longitude ?? raw.lng)) ? Number(raw.longitude ?? raw.lng) : null,
    coverImage: coverImage && coverImage.startsWith('//') ? `https:${coverImage}` : coverImage,
    images: Array.isArray(raw.small_images && raw.small_images.string)
      ? raw.small_images.string.filter((v) => typeof v === 'string')
      : (Array.isArray(raw.images) ? raw.images.filter((v) => typeof v === 'string') : []),
    facilities: Array.isArray(raw.facilities) ? raw.facilities.filter((v) => typeof v === 'string') : [],
    description: String(raw.item_description || raw.description || '').trim(),
    mode: hasPrice ? 'realtime_quote' : 'cps_redirect_only',
    referencePrice: hasPrice ? price : null,
    currency: 'CNY',
    fetchedAt,
    h5Url: link.targetUrl,
    deeplinkUrl: link.appUrl,
  };
}

async function callTopApi(method, businessParams, cfg, { fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const params = {
    method,
    app_key: cfg.fliggyAppKey,
    sign_method: 'md5',
    timestamp: formatTopTimestamp(),
    format: 'json',
    v: '2.0',
    adzone_id: cfg.fliggyAdzoneId,
    ...businessParams,
  };
  params.sign = signTopParams(params, cfg.fliggyAppSecret);

  const form = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      form.set(key, String(value));
    }
  }

  return fetchImpl(cfg.fliggyApiBaseUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8',
      Accept: 'application/json',
    },
    body: form.toString(),
    signal: AbortSignal.timeout(timeoutMs),
    redirect: 'error',
  });
}

async function searchHotels(params, cfg, options = {}) {
  if (!isEnabled(cfg)) return { items: [], mode: 'disabled', degraded: false };
  if (!isConfigured(cfg)) {
    if (cfg && cfg.fliggyAdzoneId) {
      return {
        items: [buildFallbackItem(params, cfg, 'api_not_configured')],
        mode: 'cps_redirect_only',
        degraded: true,
        degradedReason: 'api_not_configured',
      };
    }
    return { items: [], mode: 'not_configured', degraded: false };
  }

  try {
    const queryText = [params.city, params.keyword, '酒店'].filter(Boolean).join(' ');
    const response = await callTopApi('taobao.tbk.dg.material.optional', {
      q: queryText,
      page_size: params.limit || 20,
      page_no: 1,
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
      const err = new Error(`fliggy upstream status ${response.status}`);
      err.code = response.status === 401 || response.status === 403 ? 'signature_error' : 'upstream_error';
      throw err;
    }

    const data = await response.json();
    if (data && data.error_response) {
      const code = Number(data.error_response.code);
      const err = new Error(`fliggy top error ${code}`);
      err.code = [15, 25, 26, 27, 28, 29].includes(code) ? 'signature_error' : 'upstream_error';
      throw err;
    }

    const resultList = (data && data.tbk_dg_material_optional_response
      && data.tbk_dg_material_optional_response.result_list
      && data.tbk_dg_material_optional_response.result_list.map_data)
      || (data && data.hotels)
      || [];
    const fetchedAt = new Date().toISOString();
    return {
      items: (Array.isArray(resultList) ? resultList : []).map((raw) => mapMaterialItem(raw, params, cfg, fetchedAt)),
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
  const response = await callTopApi('taobao.tbk.item.info.get', {
    num_iids: String(channelHotelId),
  }, cfg, options);
  if (!response.ok) {
    if (response.body) await response.body.cancel().catch(() => {});
    throw new Error(`fliggy detail status ${response.status}`);
  }
  const data = await response.json();
  if (data && data.error_response) {
    throw new Error(`fliggy top error ${data.error_response.code}`);
  }
  const list = (data && data.tbk_item_info_get_response && data.tbk_item_info_get_response.results
    && data.tbk_item_info_get_response.results.n_tbk_item)
    || (data && data.hotel ? [data.hotel] : []);
  const raw = Array.isArray(list) ? list[0] : null;
  if (!raw) return null;
  return mapMaterialItem({ ...raw, item_id: raw.item_id || raw.num_iid || channelHotelId }, params, cfg, new Date().toISOString());
}

async function testConnection(cfg, options = {}) {
  if (!isConfigured(cfg)) {
    return {
      channel: 'fliggy',
      ok: false,
      error: 'not_configured',
      error_description: '请先配置淘宝联盟 AppKey、AppSecret 与 AdzoneId',
    };
  }
  try {
    const response = await callTopApi('taobao.tbk.dg.material.optional', {
      q: '酒店',
      page_size: 1,
      page_no: 1,
    }, cfg, { ...options, timeoutMs: options.timeoutMs || 5000 });
    if (response.status === 401 || response.status === 403) {
      if (response.body) await response.body.cancel().catch(() => {});
      return { channel: 'fliggy', ok: false, error: 'signature_error', error_description: '淘宝联盟签名或 AppKey 校验失败' };
    }
    if (!response.ok) {
      if (response.body) await response.body.cancel().catch(() => {});
      return { channel: 'fliggy', ok: false, error: 'connection_failed', error_description: '淘宝联盟服务返回异常，请检查配置与网络' };
    }
    const data = await response.json();
    if (data && data.error_response) {
      const code = Number(data.error_response.code);
      if ([15, 25, 26, 27, 28, 29].includes(code)) {
        return { channel: 'fliggy', ok: false, error: 'signature_error', error_description: '淘宝联盟签名或权限校验失败，请核对 AppKey/AppSecret' };
      }
      return { channel: 'fliggy', ok: false, error: 'upstream_error', error_description: '淘宝联盟接口返回业务错误，请检查 AdzoneId 与权限' };
    }
    return { channel: 'fliggy', ok: true, mode: 'realtime_quote', message: '淘宝联盟 / 飞猪接口连通正常' };
  } catch (err) {
    return {
      channel: 'fliggy',
      ok: false,
      error: err.name === 'TimeoutError' ? 'timeout' : 'connection_failed',
      error_description: '无法连接淘宝联盟服务，请检查网络与接口地址',
    };
  }
}

module.exports = {
  channel: 'fliggy',
  isEnabled,
  isConfigured,
  signTopParams,
  formatTopTimestamp,
  buildOutboundLink,
  searchHotels,
  getHotelDetail,
  testConnection,
};
