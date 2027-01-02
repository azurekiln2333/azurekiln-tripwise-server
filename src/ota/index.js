'use strict';

const crypto = require('crypto');
const appSettings = require('../app-settings');
const { LruCache, SingleFlight, CircuitBreaker } = require('./cache');
const { mergeHotelOffers, PRICE_DISCLAIMER } = require('./normalizer');
const ctrip = require('./adapters/ctrip');
const fliggy = require('./adapters/fliggy');
const rail12306 = require('./adapters/rail12306');

const HOTEL_ADAPTERS = { ctrip, fliggy };
const ALL_ADAPTERS = { ctrip, fliggy, rail12306 };

// 双层缓存：静态酒店详情 TTL 30 分钟，实时参考报价/搜索结果 TTL 3 分钟。
const DETAIL_TTL_MS = 30 * 60 * 1000;
const QUOTE_TTL_MS = 3 * 60 * 1000;

const detailCache = new LruCache({ maxEntries: 500, defaultTtlMs: DETAIL_TTL_MS });
const quoteCache = new LruCache({ maxEntries: 300, defaultTtlMs: QUOTE_TTL_MS });
const singleFlight = new SingleFlight();
const breakers = {
  ctrip: new CircuitBreaker({ failureThreshold: 3, cooldownMs: 30_000 }),
  fliggy: new CircuitBreaker({ failureThreshold: 3, cooldownMs: 30_000 }),
};

function getConfig(override) {
  return override || appSettings.ota();
}

function getChannels(overrideCfg) {
  const cfg = getConfig(overrideCfg);
  return {
    channels: [
      {
        channel: 'ctrip',
        name: '携程分销联盟',
        type: 'hotel',
        enabled: ctrip.isEnabled(cfg),
        configured: ctrip.isConfigured(cfg),
        mode: !ctrip.isEnabled(cfg) ? 'disabled'
          : ctrip.hasRealtimeApi(cfg) ? 'realtime_quote' : 'cps_redirect_only',
        circuitState: breakers.ctrip.state(),
      },
      {
        channel: 'fliggy',
        name: '飞猪 / 淘宝联盟',
        type: 'hotel',
        enabled: fliggy.isEnabled(cfg),
        configured: fliggy.isConfigured(cfg),
        mode: !fliggy.isEnabled(cfg) ? 'disabled'
          : fliggy.isConfigured(cfg) ? 'realtime_quote' : 'cps_redirect_only',
        circuitState: breakers.fliggy.state(),
      },
      {
        channel: 'rail12306',
        name: '中国铁路 12306',
        type: 'rail',
        enabled: rail12306.isEnabled(cfg),
        configured: true,
        mode: rail12306.isEnabled(cfg) ? 'neutral_redirect_only' : 'disabled',
        neutralRedirect: true,
        isAgency: false,
      },
    ],
    disclaimer: cfg.disclaimerText || PRICE_DISCLAIMER,
    disclaimerVersion: cfg.disclaimerVersion || 'v1',
    cache: {
      detail: detailCache.stats(),
      quote: quoteCache.stats(),
    },
  };
}

function searchCacheKey(params, activeChannels) {
  return JSON.stringify([
    'search',
    String(params.city || '').trim().toLowerCase(),
    String(params.keyword || '').trim().toLowerCase(),
    params.checkIn || '',
    params.checkOut || '',
    Number(params.limit || 20),
    [...activeChannels].sort(),
  ]);
}

async function queryChannelWithBreaker(adapter, params, cfg, options) {
  const breaker = breakers[adapter.channel];
  if (!breaker.canExecute()) {
    return {
      channel: adapter.channel,
      status: 'circuit_open',
      degraded: true,
      items: [],
    };
  }
  try {
    const result = await adapter.searchHotels(params, cfg, options);
    if (result.upstreamError) {
      breaker.recordFailure(result.degradedReason || 'upstream_error');
    } else {
      breaker.recordSuccess();
    }
    return {
      channel: adapter.channel,
      status: result.degraded ? 'degraded' : 'ok',
      mode: result.mode,
      degraded: Boolean(result.degraded),
      degradedReason: result.degradedReason || null,
      items: result.items || [],
    };
  } catch (err) {
    breaker.recordFailure(err.message || 'upstream_error');
    return {
      channel: adapter.channel,
      status: 'error',
      degraded: true,
      degradedReason: err.name === 'TimeoutError' ? 'timeout' : 'upstream_error',
      items: [],
    };
  }
}

async function searchHotels(params, overrideCfg, options = {}) {
  const cfg = getConfig(overrideCfg);
  const requested = Array.isArray(params.channels) && params.channels.length
    ? params.channels.filter((ch) => Object.hasOwn(HOTEL_ADAPTERS, ch))
    : Object.keys(HOTEL_ADAPTERS);
  const activeChannels = requested.filter((ch) => HOTEL_ADAPTERS[ch].isEnabled(cfg));

  const disclaimer = cfg.disclaimerText || PRICE_DISCLAIMER;
  const disclaimerVersion = cfg.disclaimerVersion || 'v1';

  if (!activeChannels.length) {
    return {
      hotels: [],
      channels: requested.map((ch) => ({ channel: ch, status: 'disabled', degraded: false })),
      meta: {
        cached: false,
        fetchedAt: new Date().toISOString(),
        disclaimer,
        disclaimerVersion,
      },
    };
  }

  const key = searchCacheKey(params, activeChannels);
  const cached = !options.bypassCache ? quoteCache.get(key) : null;
  if (cached) {
    return {
      ...cached,
      hotels: cached.hotels.map((hotel) => ({
        ...hotel,
        offers: hotel.offers.map((offer) => ({ ...offer, cached: true })),
      })),
      meta: { ...cached.meta, cached: true },
    };
  }

  return singleFlight.run(key, async () => {
    const settled = await Promise.all(
      activeChannels.map((ch) => queryChannelWithBreaker(HOTEL_ADAPTERS[ch], params, cfg, options)),
    );

    const allItems = [];
    const channelStatuses = settled.map((entry) => {
      allItems.push(...entry.items);
      return {
        channel: entry.channel,
        status: entry.status,
        mode: entry.mode || 'cps_redirect_only',
        degraded: entry.degraded,
        ...(entry.degradedReason ? { degradedReason: entry.degradedReason } : {}),
      };
    });

    const hotels = mergeHotelOffers(allItems, { disclaimer, disclaimerVersion })
      .slice(0, Math.max(1, Math.min(50, Number(params.limit) || 20)));

    // 同步填充静态酒店详情缓存层，支持后续 /api/ota/hotels/:hotelId 快速命中。
    for (const hotel of hotels) {
      detailCache.set(hotel.hotelId, hotel, options.detailTtlMs || DETAIL_TTL_MS);
    }

    const fetchedAt = new Date().toISOString();
    const payload = {
      hotels,
      channels: channelStatuses,
      meta: {
        cached: false,
        fetchedAt,
        disclaimer,
        disclaimerVersion,
      },
    };
    quoteCache.set(key, payload, options.quoteTtlMs || QUOTE_TTL_MS);
    return payload;
  });
}

async function getHotelDetail(hotelId, params = {}, overrideCfg, options = {}) {
  const cfg = getConfig(overrideCfg);
  const disclaimer = cfg.disclaimerText || PRICE_DISCLAIMER;
  const disclaimerVersion = cfg.disclaimerVersion || 'v1';

  const cached = !options.bypassCache ? detailCache.get(hotelId) : null;
  if (cached) {
    return {
      hotel: {
        ...cached,
        offers: cached.offers.map((offer) => ({ ...offer, cached: true })),
        priceDisclaimer: disclaimer,
        disclaimerVersion,
      },
      meta: {
        cached: true,
        fetchedAt: (cached.offers[0] && cached.offers[0].fetchedAt) || new Date().toISOString(),
        disclaimer,
        disclaimerVersion,
      },
    };
  }

  const targetChannel = params.channel && Object.hasOwn(HOTEL_ADAPTERS, params.channel) ? params.channel : null;
  const channelHotelId = params.channelHotelId || hotelId;
  const candidates = targetChannel ? [targetChannel] : Object.keys(HOTEL_ADAPTERS).filter((ch) => HOTEL_ADAPTERS[ch].isEnabled(cfg));

  if (!candidates.length) return null;

  const flightKey = `detail:${hotelId}:${targetChannel || 'all'}:${params.checkIn || ''}:${params.checkOut || ''}`;
  return singleFlight.run(flightKey, async () => {
    const settled = await Promise.allSettled(
      candidates.map(async (ch) => {
        const adapter = HOTEL_ADAPTERS[ch];
        const breaker = breakers[ch];
        if (!adapter.isEnabled(cfg) || !breaker.canExecute()) return null;
        try {
          const item = await adapter.getHotelDetail(channelHotelId, params, cfg, options);
          breaker.recordSuccess();
          return item;
        } catch (err) {
          breaker.recordFailure(err.message || 'detail_error');
          return null;
        }
      }),
    );

    const items = settled
      .filter((r) => r.status === 'fulfilled' && r.value)
      .map((r) => r.value);
    if (!items.length) return null;

    const merged = mergeHotelOffers(items, { disclaimer, disclaimerVersion })[0];
    if (!merged) return null;
    merged.hotelId = hotelId;
    detailCache.set(hotelId, merged, options.detailTtlMs || DETAIL_TTL_MS);

    return {
      hotel: merged,
      meta: {
        cached: false,
        fetchedAt: new Date().toISOString(),
        disclaimer,
        disclaimerVersion,
      },
    };
  });
}

function buildRailRedirect(params, overrideCfg) {
  const cfg = getConfig(overrideCfg);
  if (!rail12306.isEnabled(cfg)) {
    const err = new Error('12306 中性跳转渠道未启用');
    err.status = 503;
    err.code = 'channel_disabled';
    throw err;
  }
  const clickId = crypto.randomUUID();
  const link = rail12306.buildOutboundLink(params, cfg);
  return { clickId, ...link };
}

function buildOutboundRedirect(params, overrideCfg) {
  const cfg = getConfig(overrideCfg);
  const channel = String(params.channel || '').trim();
  if (!Object.hasOwn(ALL_ADAPTERS, channel)) {
    const err = new Error('不支持的 OTA 渠道');
    err.status = 400;
    err.code = 'invalid_request';
    throw err;
  }
  const adapter = ALL_ADAPTERS[channel];
  if (!adapter.isEnabled(cfg)) {
    const err = new Error(`渠道 ${channel} 当前未启用`);
    err.status = 503;
    err.code = 'channel_disabled';
    throw err;
  }
  const clickId = crypto.randomUUID();
  if (channel === 'rail12306') {
    const link = rail12306.buildOutboundLink(params, cfg);
    return { clickId, ...link };
  }
  const link = adapter.buildOutboundLink({ ...params, clickId }, cfg);
  return {
    clickId,
    channel,
    targetUrl: link.targetUrl,
    appUrl: link.appUrl,
    disclaimer: cfg.disclaimerText || PRICE_DISCLAIMER,
    disclaimerVersion: cfg.disclaimerVersion || 'v1',
  };
}

async function testConnectivity(draftStored, channel = 'all', options = {}) {
  const cfg = appSettings.ota(draftStored);
  const targets = channel === 'all' || !channel
    ? ['ctrip', 'fliggy', 'rail12306']
    : (Object.hasOwn(ALL_ADAPTERS, channel) ? [channel] : null);
  if (!targets) {
    const err = new appSettings.SettingsError('channel', '测试渠道必须是 ctrip、fliggy、rail12306 或 all');
    throw err;
  }
  const results = {};
  for (const name of targets) {
    results[name] = await ALL_ADAPTERS[name].testConnection(cfg, options);
  }
  const ok = targets.every((name) => results[name].ok === true);
  return { ok, results };
}

function resetRuntimeState() {
  detailCache.clear();
  quoteCache.clear();
  singleFlight.clear();
  breakers.ctrip.reset();
  breakers.fliggy.reset();
}

module.exports = {
  getChannels,
  searchHotels,
  getHotelDetail,
  buildRailRedirect,
  buildOutboundRedirect,
  testConnectivity,
  resetRuntimeState,
  detailCache,
  quoteCache,
  breakers,
};
