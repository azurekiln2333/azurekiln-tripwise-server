'use strict';

const crypto = require('crypto');

const PRICE_DISCLAIMER = '价格及房态以官方平台实时页面为准';
const COORDINATE_TOLERANCE_METERS = 300;

function normalizeCity(city) {
  return String(city || '')
    .trim()
    .toLowerCase()
    .replace(/[省市自治区特别行政区]/g, '')
    .replace(/\s+/g, '');
}

function normalizeHotelName(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[()（）【】[\]·\-_,，。.'’"]/g, '')
    .replace(/\s+/g, '')
    .replace(/(国际大酒店|大酒店|精品酒店|度假酒店|主题酒店|酒店|大饭店|饭店|宾馆|客栈|民宿|hotel|resort|inn)+$/g, '');
}

function haversineMeters(lat1, lng1, lat2, lng2) {
  if (![lat1, lng1, lat2, lng2].every((v) => typeof v === 'number' && Number.isFinite(v))) {
    return Infinity;
  }
  const toRad = (deg) => (deg * Math.PI) / 180;
  const earthRadius = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * earthRadius * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function tokenSimilarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) {
    return Math.min(a.length, b.length) / Math.max(a.length, b.length);
  }
  const setA = new Set(a.split(''));
  const setB = new Set(b.split(''));
  let overlap = 0;
  for (const ch of setA) if (setB.has(ch)) overlap += 1;
  return overlap / Math.max(setA.size, setB.size);
}

function sameHotel(group, candidate) {
  if (group._cityKey && candidate._cityKey && group._cityKey !== candidate._cityKey) {
    return false;
  }
  if (group._nameKey && candidate._nameKey && group._nameKey === candidate._nameKey) {
    return true;
  }
  const distance = haversineMeters(group.latitude, group.longitude, candidate.latitude, candidate.longitude);
  if (distance <= COORDINATE_TOLERANCE_METERS && tokenSimilarity(group._nameKey, candidate._nameKey) >= 0.6) {
    return true;
  }
  return false;
}

function stableHotelId(cityKey, nameKey, fallbackChannel, fallbackId) {
  if (nameKey) {
    const hash = crypto.createHash('sha256').update(`${cityKey}|${nameKey}`).digest('hex').slice(0, 16);
    return `htl_${hash}`;
  }
  return `htl_${fallbackChannel}_${String(fallbackId || 'unknown').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32)}`;
}

function sanitizeOffer(item, { disclaimer = PRICE_DISCLAIMER } = {}) {
  const referencePrice = typeof item.referencePrice === 'number' && Number.isFinite(item.referencePrice) && item.referencePrice >= 0
    ? Number(item.referencePrice.toFixed(2))
    : null;
  return {
    channel: item.channel,
    channelHotelId: String(item.channelHotelId || ''),
    mode: item.mode || (referencePrice !== null ? 'realtime_quote' : 'cps_redirect_only'),
    referencePrice,
    currency: item.currency || 'CNY',
    fetchedAt: item.fetchedAt || new Date().toISOString(),
    cached: Boolean(item.cached),
    deeplinkUrl: item.deeplinkUrl || null,
    h5Url: item.h5Url || null,
    disclaimer,
  };
}

function mergeHotelOffers(rawItems, { disclaimer = PRICE_DISCLAIMER, disclaimerVersion = 'v1' } = {}) {
  const groups = [];
  for (const raw of rawItems || []) {
    if (!raw || !raw.channel) continue;
    const cityKey = normalizeCity(raw.city);
    const nameKey = normalizeHotelName(raw.name);
    const candidate = {
      _cityKey: cityKey,
      _nameKey: nameKey,
      latitude: typeof raw.latitude === 'number' && Number.isFinite(raw.latitude) ? raw.latitude : null,
      longitude: typeof raw.longitude === 'number' && Number.isFinite(raw.longitude) ? raw.longitude : null,
    };

    let target = groups.find((group) => sameHotel(group, candidate));
    const offer = sanitizeOffer(raw, { disclaimer });

    if (!target) {
      target = {
        _cityKey: cityKey,
        _nameKey: nameKey,
        hotelId: stableHotelId(cityKey, nameKey, raw.channel, raw.channelHotelId),
        name: String(raw.name || '').trim(),
        city: String(raw.city || '').trim(),
        address: String(raw.address || '').trim(),
        starRating: typeof raw.starRating === 'number' ? raw.starRating : null,
        score: typeof raw.score === 'number' ? raw.score : null,
        latitude: candidate.latitude,
        longitude: candidate.longitude,
        coverImage: raw.coverImage || null,
        images: Array.isArray(raw.images) ? [...new Set(raw.images.filter((u) => typeof u === 'string' && u))] : [],
        facilities: Array.isArray(raw.facilities) ? [...new Set(raw.facilities.filter((f) => typeof f === 'string' && f))] : [],
        description: String(raw.description || '').trim(),
        offers: [offer],
      };
      groups.push(target);
    } else {
      if (!target.address && raw.address) target.address = String(raw.address).trim();
      if (target.starRating == null && typeof raw.starRating === 'number') target.starRating = raw.starRating;
      if (target.score == null && typeof raw.score === 'number') target.score = raw.score;
      if (target.latitude == null && candidate.latitude != null) target.latitude = candidate.latitude;
      if (target.longitude == null && candidate.longitude != null) target.longitude = candidate.longitude;
      if (!target.coverImage && raw.coverImage) target.coverImage = raw.coverImage;
      if (Array.isArray(raw.images)) {
        for (const img of raw.images) {
          if (typeof img === 'string' && img && !target.images.includes(img)) target.images.push(img);
        }
      }
      if (Array.isArray(raw.facilities)) {
        for (const fac of raw.facilities) {
          if (typeof fac === 'string' && fac && !target.facilities.includes(fac)) target.facilities.push(fac);
        }
      }
      if (!target.description && raw.description) target.description = String(raw.description).trim();
      const existingIdx = target.offers.findIndex((o) => o.channel === offer.channel);
      if (existingIdx < 0) target.offers.push(offer);
      else if (offer.referencePrice !== null && (target.offers[existingIdx].referencePrice === null || offer.referencePrice < target.offers[existingIdx].referencePrice)) {
        target.offers[existingIdx] = offer;
      }
    }
  }

  return groups.map((group) => {
    const priced = group.offers
      .map((o) => o.referencePrice)
      .filter((p) => typeof p === 'number' && Number.isFinite(p));
    const lowestReferencePrice = priced.length ? Math.min(...priced) : null;
    return {
      hotelId: group.hotelId,
      name: group.name,
      city: group.city,
      address: group.address,
      starRating: group.starRating,
      score: group.score,
      latitude: group.latitude,
      longitude: group.longitude,
      coverImage: group.coverImage,
      images: group.images,
      facilities: group.facilities,
      description: group.description,
      lowestReferencePrice,
      currency: 'CNY',
      offers: group.offers,
      priceDisclaimer: disclaimer,
      disclaimerVersion,
    };
  });
}

module.exports = {
  PRICE_DISCLAIMER,
  COORDINATE_TOLERANCE_METERS,
  normalizeCity,
  normalizeHotelName,
  haversineMeters,
  mergeHotelOffers,
  stableHotelId,
};
