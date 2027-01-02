'use strict';

const auth = require('../auth');
const db = require('../db');
const otaGateway = require('../ota');

const VALID_CHANNELS = new Set(['ctrip', 'fliggy', 'rail12306']);
const VALID_CLIENT_TYPES = new Set(['web', 'ios', 'android', 'harmonyos', 'app']);
const FORBIDDEN_COMMERCE_FIELDS = [
  'paymentMethod', 'cardNumber', 'cvv', 'payAmount', 'escrow', 'orderId', 'checkoutToken', 'idCard', 'passportNo',
];

function fail(ctx, status, error, message) {
  return ctx.json(status, { error, error_description: message });
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function parseDate(value, field) {
  if (value === undefined || value === null || value === '') return null;
  const text = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(Date.parse(`${text}T00:00:00Z`))) {
    const err = new Error(`${field} 需为 YYYY-MM-DD 格式的有效日期`);
    err.status = 400;
    err.code = 'invalid_request';
    throw err;
  }
  return text;
}

function getChannels(ctx) {
  return ctx.json(200, otaGateway.getChannels());
}

async function searchHotels(ctx) {
  const city = String(ctx.query.city || '').trim();
  if (!city || city.length > 60) {
    return fail(ctx, 400, 'invalid_request', '请提供有效的城市名称（1–60 个字符）');
  }
  const keyword = ctx.query.keyword ? String(ctx.query.keyword).trim() : '';
  if (keyword.length > 100) {
    return fail(ctx, 400, 'invalid_request', '关键词不能超过 100 个字符');
  }
  let checkIn = null;
  let checkOut = null;
  try {
    checkIn = parseDate(ctx.query.checkIn, 'checkIn');
    checkOut = parseDate(ctx.query.checkOut, 'checkOut');
  } catch (err) {
    return fail(ctx, err.status || 400, err.code || 'invalid_request', err.message);
  }
  if (checkIn && checkOut && checkOut <= checkIn) {
    return fail(ctx, 400, 'invalid_request', '离店日期必须晚于入住日期');
  }
  const limitRaw = ctx.query.limit === undefined ? 20 : Number(ctx.query.limit);
  if (!Number.isInteger(limitRaw) || limitRaw < 1 || limitRaw > 50) {
    return fail(ctx, 400, 'invalid_request', 'limit 需为 1–50 的整数');
  }
  let channels;
  if (ctx.query.channels) {
    channels = String(ctx.query.channels).split(',').map((item) => item.trim()).filter(Boolean);
    if (channels.some((ch) => !['ctrip', 'fliggy'].includes(ch))) {
      return fail(ctx, 400, 'invalid_request', 'channels 仅支持 ctrip、fliggy');
    }
  }

  const result = await otaGateway.searchHotels({
    city,
    keyword,
    checkIn,
    checkOut,
    limit: limitRaw,
    channels,
  });
  return ctx.json(200, result);
}

async function getHotelDetail(ctx) {
  const hotelId = String(ctx.params.hotelId || '').trim();
  if (!hotelId || hotelId.length > 128) {
    return fail(ctx, 400, 'invalid_request', '酒店标识无效');
  }
  let checkIn = null;
  let checkOut = null;
  try {
    checkIn = parseDate(ctx.query.checkIn, 'checkIn');
    checkOut = parseDate(ctx.query.checkOut, 'checkOut');
  } catch (err) {
    return fail(ctx, err.status || 400, err.code || 'invalid_request', err.message);
  }
  if (checkIn && checkOut && checkOut <= checkIn) {
    return fail(ctx, 400, 'invalid_request', '离店日期必须晚于入住日期');
  }
  const channel = ctx.query.channel ? String(ctx.query.channel).trim() : undefined;
  if (channel && !['ctrip', 'fliggy'].includes(channel)) {
    return fail(ctx, 400, 'invalid_request', 'channel 仅支持 ctrip 或 fliggy');
  }
  const result = await otaGateway.getHotelDetail(hotelId, {
    city: ctx.query.city ? String(ctx.query.city).trim() : '',
    checkIn,
    checkOut,
    channel,
    channelHotelId: ctx.query.channelHotelId ? String(ctx.query.channelHotelId).trim() : undefined,
  });
  if (!result) {
    return fail(ctx, 404, 'not_found', '未找到对应酒店信息');
  }
  return ctx.json(200, result);
}

async function railRedirect(ctx) {
  let date = null;
  try {
    date = parseDate(ctx.query.date, 'date');
  } catch (err) {
    return fail(ctx, err.status || 400, err.code || 'invalid_request', err.message);
  }
  const from = ctx.query.from ? String(ctx.query.from).trim() : '';
  const to = ctx.query.to ? String(ctx.query.to).trim() : '';
  if (from.length > 32 || to.length > 32) {
    return fail(ctx, 400, 'invalid_request', '出发站与到达站名称最多 32 个字符');
  }
  const clientType = ctx.query.clientType ? String(ctx.query.clientType).trim().toLowerCase() : 'web';
  if (!VALID_CLIENT_TYPES.has(clientType)) {
    return fail(ctx, 400, 'invalid_request', 'clientType 无效');
  }
  const sessionId = ctx.query.sessionId ? String(ctx.query.sessionId).trim().slice(0, 128) : null;

  let redirect;
  try {
    redirect = otaGateway.buildRailRedirect({ from, to, date });
  } catch (err) {
    return fail(ctx, err.status || 503, err.code || 'channel_disabled', err.message);
  }

  const identity = await auth.authenticate(ctx.req);
  const recorded = await db.recordOutboundClick({
    clickId: redirect.clickId,
    channel: 'rail12306',
    hotelId: `rail:${redirect.from || ''}->${redirect.to || ''}`,
    referencePrice: null,
    currency: 'CNY',
    clientType,
    userId: identity ? identity.sub : null,
    sessionId,
    disclaimerVersion: redirect.disclaimerVersion,
    targetUrl: redirect.targetUrl,
    meta: { from: redirect.from, to: redirect.to, date: redirect.date, neutralRedirect: true },
  });

  return ctx.json(200, {
    ...redirect,
    recordedAt: recorded.createdAt,
  });
}

async function recordClick(ctx) {
  const body = ctx.body;
  if (!isPlainObject(body)) {
    return fail(ctx, 400, 'invalid_request', '请求体必须是 JSON 对象');
  }
  for (const forbidden of FORBIDDEN_COMMERCE_FIELDS) {
    if (Object.hasOwn(body, forbidden)) {
      return fail(ctx, 400, 'invalid_request', '本平台不提供站内下单、支付结算或证件采集功能');
    }
  }
  const channel = String(body.channel || '').trim();
  if (!VALID_CHANNELS.has(channel)) {
    return fail(ctx, 400, 'invalid_request', 'channel 必须是 ctrip、fliggy 或 rail12306');
  }
  const hotelId = String(body.hotelId || '').trim();
  if (channel !== 'rail12306' && (!hotelId || hotelId.length > 128)) {
    return fail(ctx, 400, 'invalid_request', '请提供有效的 hotelId（1–128 个字符）');
  }
  const clientType = body.clientType ? String(body.clientType).trim().toLowerCase() : 'web';
  if (!VALID_CLIENT_TYPES.has(clientType)) {
    return fail(ctx, 400, 'invalid_request', 'clientType 必须是 web、ios、android、harmonyos 或 app');
  }
  let referencePrice = null;
  if (body.referencePrice !== undefined && body.referencePrice !== null && body.referencePrice !== '') {
    const parsed = Number(body.referencePrice);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1000000) {
      return fail(ctx, 400, 'invalid_request', 'referencePrice 需为有效的非负参考价格');
    }
    referencePrice = Number(parsed.toFixed(2));
  }
  const currency = body.currency ? String(body.currency).trim().toUpperCase().slice(0, 16) : 'CNY';
  const sessionId = body.sessionId ? String(body.sessionId).trim().slice(0, 128) : null;

  let checkIn = null;
  let checkOut = null;
  try {
    checkIn = parseDate(body.checkIn, 'checkIn');
    checkOut = parseDate(body.checkOut, 'checkOut');
  } catch (err) {
    return fail(ctx, err.status || 400, err.code || 'invalid_request', err.message);
  }
  if (checkIn && checkOut && checkOut <= checkIn) {
    return fail(ctx, 400, 'invalid_request', '离店日期必须晚于入住日期');
  }

  let redirect;
  try {
    redirect = otaGateway.buildOutboundRedirect({
      channel,
      hotelId,
      channelHotelId: body.channelHotelId ? String(body.channelHotelId).trim() : undefined,
      hotelName: body.hotelName ? String(body.hotelName).trim().slice(0, 120) : undefined,
      city: body.city ? String(body.city).trim().slice(0, 60) : undefined,
      keyword: body.keyword ? String(body.keyword).trim().slice(0, 100) : undefined,
      checkIn,
      checkOut,
      from: body.from ? String(body.from).trim().slice(0, 32) : undefined,
      to: body.to ? String(body.to).trim().slice(0, 32) : undefined,
      date: body.date ? String(body.date).trim() : undefined,
    });
  } catch (err) {
    return fail(ctx, err.status || 503, err.code || 'channel_disabled', err.message);
  }

  const identity = await auth.authenticate(ctx.req);
  const recorded = await db.recordOutboundClick({
    clickId: redirect.clickId,
    channel,
    hotelId: hotelId || `rail:${redirect.from || ''}->${redirect.to || ''}`,
    referencePrice,
    currency,
    clientType,
    userId: identity ? identity.sub : null,
    sessionId,
    disclaimerVersion: redirect.disclaimerVersion,
    targetUrl: redirect.targetUrl,
    meta: {
      channelHotelId: body.channelHotelId || null,
      city: body.city || null,
      checkIn,
      checkOut,
    },
  });

  return ctx.json(201, {
    ...redirect,
    recordedAt: recorded.createdAt,
  });
}

function registerRoutes(router) {
  router.get('/api/ota/channels', getChannels);
  router.get('/api/ota/hotels/search', searchHotels);
  router.get('/api/ota/hotels/:hotelId', getHotelDetail);
  router.get('/api/ota/rail/redirect', railRedirect);
  router.post('/api/ota/clicks', recordClick);
}

module.exports = { registerRoutes };
