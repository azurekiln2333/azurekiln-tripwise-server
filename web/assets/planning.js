'use strict';

/**
 * 行程规划领域模型与纯计算逻辑（与鸿蒙 App 的 Activity / TransportScheduleService /
 * TripPlannerService 对齐）。
 *
 * 服务端 `src/routes/trips.js` 通过 require 读取本文件；浏览器以普通 <script>
 * 在 api.js 之前加载（挂到 window.TW_PLANNING），演示后端与视图共用同一份规则，
 * 因此不能依赖任何网络请求或 Node 专有模块。
 */
(function (root) {
  const ACTIVITY_TYPES = ['sightseeing', 'location', 'transport', 'food', 'hotel', 'shopping', 'free'];
  const LOCATION_TAGS = ['highSpeedRail', 'railStation', 'metroStation', 'airport', 'busStop', 'coachStation', 'ferryTerminal', 'other'];
  const LOCATION_TAG_LABELS = Object.freeze({
    highSpeedRail: '高铁站',
    railStation: '火车站',
    metroStation: '地铁站',
    airport: '机场',
    busStop: '公交站',
    coachStation: '客运站',
    ferryTerminal: '码头',
    other: '其他',
  });
  // 与 App 的 locationTagValue 一致：兼容中文标签输入。
  const LOCATION_TAG_ALIASES = { 高铁站: 'highSpeedRail', 火车站: 'railStation', 地铁站: 'metroStation', 机场: 'airport', 公交站: 'busStop', 客运站: 'coachStation', 码头: 'ferryTerminal', 其他: 'other' };

  const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
  const CLOCK_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
  const CURRENCY_RE = /^[A-Z]{1,8}$/;

  // ---------- 基础工具 ----------

  function isPlainObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }

  function trimmed(v) {
    return typeof v === 'string' ? v.trim() : '';
  }

  /** 可选字符串字段：null / 空串 / 空白都视为缺省，返回 null。 */
  function optionalText(v) {
    const s = trimmed(v);
    return s ? s : null;
  }

  /** 仅在显式给出值时才参与校验：undefined 表示未提供。 */
  function isProvided(v) {
    return v !== undefined;
  }

  const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

  function parseDateParts(s) {
    const m = DATE_RE.exec(String(s == null ? '' : s).trim());
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) return null;
    return { y, mo, d };
  }

  function validDate(s) {
    return parseDateParts(s) !== null;
  }

  function utcMs(y, mo, d) {
    return Date.UTC(y, mo - 1, d);
  }

  /** YYYY-MM-DD 加减天数（UTC 日历算术，避免时区与夏令时漂移）。 */
  function addDaysISO(dateStr, offset) {
    const p = parseDateParts(dateStr);
    if (!p) return null;
    const dt = new Date(utcMs(p.y, p.mo, p.d) + Math.trunc(Number(offset) || 0) * 86400000);
    return dt.toISOString().slice(0, 10);
  }

  /** 两个日期字符串（或 Date）之间的日历天数差：to - from。 */
  function dayOffset(from, to) {
    const a = dateOf(from);
    const b = dateOf(to);
    if (!a || !b) return 0;
    return Math.round((utcMs(b.y, b.mo, b.d) - utcMs(a.y, a.mo, a.d)) / 86400000);
  }

  /** 把 YYYY-MM-DD 或 Date 统一成 { y, mo, d }；非法返回 null。 */
  function dateOf(v) {
    if (v instanceof Date) {
      if (Number.isNaN(v.getTime())) return null;
      return { y: v.getUTCFullYear(), mo: v.getUTCMonth() + 1, d: v.getUTCDate() };
    }
    return parseDateParts(v);
  }

  function compareDateParts(a, b) {
    return utcMs(a.y, a.mo, a.d) - utcMs(b.y, b.mo, b.d);
  }

  function formatDateParts(p) {
    const pad = (n, w) => String(n).padStart(w, '0');
    return pad(p.y, 4) + '-' + pad(p.mo, 2) + '-' + pad(p.d, 2);
  }

  /** 严格 24 小时 HH:mm。 */
  function validClock(s) {
    return typeof s === 'string' && CLOCK_RE.test(s);
  }

  function clockMinutes(s) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(trimmed(s));
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h > 23 || min > 59) return null;
    return h * 60 + min;
  }

  function normalizeLocationTag(v) {
    if (v === undefined || v === null) return null;
    if (typeof v !== 'string') return { error: '地点标签无效' };
    const s = v.trim();
    if (!s) return null;
    const tag = Object.prototype.hasOwnProperty.call(LOCATION_TAG_ALIASES, s) ? LOCATION_TAG_ALIASES[s] : s;
    if (!LOCATION_TAGS.includes(tag)) return { error: '地点标签无效' };
    return tag;
  }

  // ---------- 行程基础 ----------

  function tripDayCount(trip) {
    if (!trip) return 0;
    const start = dateOf(trip.startDate);
    const end = dateOf(trip.endDate);
    if (!start || !end) return 0;
    const diff = compareDateParts(end, start);
    if (diff < 0) return 0;
    return Math.round(diff / 86400000) + 1;
  }

  /** 行程第 dayIndex 天的日期（YYYY-MM-DD）；越界或日期无效返回 null。 */
  function tripDayDate(trip, dayIndex) {
    if (!trip) return null;
    return addDaysISO(trip.startDate, dayIndex);
  }

  // ---------- 活动校验与规范化 ----------

  function normalizeTicketInfo(raw) {
    if (raw === undefined || raw === null) return { value: null };
    if (!isPlainObject(raw)) return { error: '门票信息无效' };
    const out = {};
    if (raw.price !== undefined && raw.price !== null && raw.price !== '') {
      const n = typeof raw.price === 'number' ? raw.price : Number(String(raw.price).trim());
      if (!Number.isFinite(n) || n < 0) return { error: '请填写有效的非负门票价格' };
      out.price = n;
    }
    let currency = 'CNY';
    if (raw.currency !== undefined && raw.currency !== null) {
      if (typeof raw.currency !== 'string') return { error: '门票币种无效' };
      const c = raw.currency.trim();
      if (c) {
        const upper = c.toUpperCase();
        if (!CURRENCY_RE.test(upper)) return { error: '门票币种无效' };
        currency = upper;
      }
    }
    const validFrom = raw.validFrom === undefined || raw.validFrom === null ? null : trimmed(raw.validFrom) || null;
    if (validFrom !== null && !validDate(validFrom)) return { error: '门票有效期无效' };
    const validUntil = raw.validUntil === undefined || raw.validUntil === null ? null : trimmed(raw.validUntil) || null;
    if (validUntil !== null && !validDate(validUntil)) return { error: '门票有效期无效' };
    if (validFrom && validUntil && compareDateParts(dateOf(validUntil), dateOf(validFrom)) < 0) {
      return { error: '门票有效期无效' };
    }
    const reservationRequired = raw.reservationRequired === undefined ? false : Boolean(raw.reservationRequired);
    let advance = 0;
    if (reservationRequired) {
      const n = raw.reservationAdvanceDays;
      const num = typeof n === 'number' ? n : (typeof n === 'string' && n.trim() !== '' ? Number(n.trim()) : NaN);
      if (!Number.isInteger(num) || num < 1 || num > 365) return { error: '请输入 1 至 365 的整数天数' };
      advance = num;
    }
    // 全空且不需要预约时不落库，避免污染旧结构。
    const empty = out.price === undefined && validFrom === null && validUntil === null && !reservationRequired && advance === 0;
    if (empty) return { value: null };
    out.currency = currency;
    if (validFrom !== null) out.validFrom = validFrom;
    if (validUntil !== null) out.validUntil = validUntil;
    out.reservationRequired = reservationRequired;
    out.reservationAdvanceDays = advance;
    return { value: out };
  }

  function normalizeActivityInput(raw, options) {
    if (!isPlainObject(raw)) return { error: '安排格式无效' };
    const opts = options || {};
    const tripStartDate = validDate(opts.tripStartDate) ? opts.tripStartDate : null;
    const input = raw;
    const errors = [];

    const dayIndex = typeof input.dayIndex === 'number' ? input.dayIndex : (typeof input.dayIndex === 'string' && input.dayIndex.trim() !== '' ? Number(input.dayIndex) : NaN);
    if (!Number.isInteger(dayIndex) || dayIndex < 0) errors.push('dayIndex 无效');

    const title = trimmed(input.title);
    if (!title) errors.push('请填写安排内容');
    else if (title.length > 120) errors.push('安排内容不能超过 120 个字');

    let type = 'sightseeing';
    if (input.type !== undefined && input.type !== null && input.type !== '') {
      if (typeof input.type !== 'string' || !ACTIVITY_TYPES.includes(input.type.trim())) errors.push('安排类型无效');
      else type = input.type.trim();
    }

    const time = input.time === undefined || input.time === null ? null : (trimmed(input.time) || null);
    const note = input.note === undefined || input.note === null ? null : (trimmed(input.note) || null);
    if (note !== null && note.length > 500) errors.push('备注不能超过 500 个字');
    const done = input.done === undefined ? false : Boolean(input.done);

    const out = { dayIndex, title, time, type, note, done };

    // locationTag：允许中文标签别名。
    if (input.locationTag !== undefined && input.locationTag !== null && input.locationTag !== '') {
      const tag = normalizeLocationTag(input.locationTag);
      if (tag && tag.error) errors.push(tag.error);
      else if (tag) out.locationTag = tag;
    }

    const textFields = [['address', 200, '地址'], ['description', 1000, '描述'], ['placeId', 80, '地点 ID '],
      ['fromLocation', 120, '起点'], ['toLocation', 120, '终点'], ['vehicleNumber', 60, '车次/航班号']];
    for (const [key, max, label] of textFields) {
      if (input[key] === undefined || input[key] === null) continue;
      const v = trimmed(input[key]);
      if (!v) continue;
      if (v.length > max) errors.push(label + '不能超过 ' + max + ' 个字');
      else out[key] = v;
    }

    const dateFields = [['departureDate', '出发日期无效'], ['arrivalDate', '到达日期无效']];
    for (const [key, message] of dateFields) {
      if (input[key] === undefined || input[key] === null || input[key] === '') continue;
      const v = trimmed(input[key]);
      if (!validDate(v)) errors.push(message);
      else out[key] = v;
    }

    const clockFields = ['departureTime', 'arrivalTime', 'checkInTime', 'checkOutTime'];
    for (const key of clockFields) {
      if (input[key] === undefined || input[key] === null || input[key] === '') continue;
      if (typeof input[key] !== 'string') errors.push('请输入有效时间，格式为 HH:mm');
      else {
        const v = input[key].trim();
        if (!v) continue;
        if (!validClock(v)) errors.push('请输入有效时间，格式为 HH:mm');
        else out[key] = v;
      }
    }

    // 经纬度：要么都缺省，要么都为有限数字且在范围内；只有其中一个视作无效。
    const hasLng = input.longitude !== undefined && input.longitude !== null && input.longitude !== '';
    const hasLat = input.latitude !== undefined && input.latitude !== null && input.latitude !== '';
    if (hasLng || hasLat) {
      const lng = hasLng ? (typeof input.longitude === 'number' ? input.longitude : Number(String(input.longitude).trim())) : NaN;
      const lat = hasLat ? (typeof input.latitude === 'number' ? input.latitude : Number(String(input.latitude).trim())) : NaN;
      if (!hasLng || !hasLat || !Number.isFinite(lng) || !Number.isFinite(lat)
        || lng < -180 || lng > 180 || lat < -90 || lat > 90) {
        errors.push('经纬度坐标无效');
      } else {
        out.longitude = lng;
        out.latitude = lat;
      }
    }

    if (input.ticketInfo !== undefined && input.ticketInfo !== null) {
      const t = normalizeTicketInfo(input.ticketInfo);
      if (t.error) errors.push(t.error);
      else if (t.value) out.ticketInfo = t.value;
    }

    // 跨日期/时间一致性：交通涉及出发/到达日期或时间时，用有效出发日期与有效到达日期对比。
    if (type === 'transport' && (out.departureDate || out.arrivalDate || out.departureTime || out.arrivalTime)) {
      const dayDate = tripStartDate !== null && Number.isInteger(dayIndex) && dayIndex >= 0
        ? addDaysISO(tripStartDate, dayIndex) : null;
      const depDate = out.departureDate || dayDate || out.arrivalDate;
      const arrDate = out.arrivalDate || dayDate || out.departureDate;
      if (depDate && arrDate) {
        const cmp = compareDateParts(dateOf(arrDate), dateOf(depDate));
        if (cmp < 0) errors.push('到达时间不能早于出发时间');
        else if (cmp === 0 && out.departureTime && out.arrivalTime && out.arrivalTime < out.departureTime) {
          errors.push('到达时间不能早于出发时间');
        }
      } else if (out.departureTime && out.arrivalTime && out.arrivalTime < out.departureTime) {
        errors.push('到达时间不能早于出发时间');
      }
    }

    if (errors.length) return { error: errors[0] };
    return { value: out };
  }

  // 活动上所有可被 patch 的可选字段（含布尔/数值）。
  const ACTIVITY_TEXT_FIELDS = ['title', 'time', 'note', 'type', 'locationTag', 'address', 'description', 'placeId',
    'fromLocation', 'toLocation', 'vehicleNumber', 'departureDate', 'arrivalDate', 'departureTime', 'arrivalTime',
    'checkInTime', 'checkOutTime'];
  const ACTIVITY_CLEARABLE = ['time', 'note', 'locationTag', 'address', 'description', 'placeId', 'fromLocation',
    'toLocation', 'vehicleNumber', 'departureDate', 'arrivalDate', 'departureTime', 'arrivalTime', 'checkInTime',
    'checkOutTime', 'longitude', 'latitude', 'ticketInfo'];

  function applyActivityPatch(existing, patch, options) {
    const base = isPlainObject(existing) ? existing : {};
    const p = isPlainObject(patch) ? patch : {};
    const merged = {
      dayIndex: base.dayIndex,
      title: base.title,
      time: base.time === undefined ? null : base.time,
      type: base.type === undefined ? 'sightseeing' : base.type,
      note: base.note === undefined ? null : base.note,
      done: base.done === undefined ? false : base.done,
    };
    for (const key of ['locationTag', 'address', 'description', 'placeId', 'fromLocation', 'toLocation', 'vehicleNumber',
      'departureDate', 'arrivalDate', 'departureTime', 'arrivalTime', 'checkInTime', 'checkOutTime',
      'longitude', 'latitude', 'ticketInfo']) {
      if (base[key] !== undefined) merged[key] = base[key];
    }

    const has = (key) => Object.prototype.hasOwnProperty.call(p, key);
    for (const key of ['dayIndex', 'title', 'type', 'done']) {
      if (has(key)) merged[key] = p[key];
    }
    for (const key of ['time', 'note']) {
      if (has(key)) merged[key] = p[key];
    }
    for (const key of ['locationTag', 'address', 'description', 'placeId', 'fromLocation', 'toLocation', 'vehicleNumber',
      'departureDate', 'arrivalDate', 'departureTime', 'arrivalTime', 'checkInTime', 'checkOutTime']) {
      if (!has(key)) continue;
      if (p[key] === null) delete merged[key];
      else merged[key] = p[key];
    }
    // 坐标：显式 null 清空；只改一侧时用另一侧兜底接受校验。
    if (has('longitude') || has('latitude')) {
      const lng = has('longitude') ? p.longitude : merged.longitude;
      const lat = has('latitude') ? p.latitude : merged.latitude;
      if (lng === null && lat === null) {
        delete merged.longitude;
        delete merged.latitude;
      } else {
        merged.longitude = lng === undefined ? null : lng;
        merged.latitude = lat === undefined ? null : lat;
      }
    }
    if (has('ticketInfo')) {
      if (p.ticketInfo === null) delete merged.ticketInfo;
      else merged.ticketInfo = p.ticketInfo;
    }

    const result = normalizeActivityInput(merged, options);
    if (result.error) return result;
    if (base.id !== undefined) result.value.id = base.id;
    return result;
  }

  // ---------- 排期 ----------

  function departureDate(trip, activity) {
    const d = activity && activity.departureDate ? dateOf(activity.departureDate) : null;
    return d || dateOf(tripDayDate(trip, activity.dayIndex));
  }

  function arrivalDate(trip, activity) {
    const d = activity && activity.arrivalDate ? dateOf(activity.arrivalDate) : null;
    return d || dateOf(tripDayDate(trip, activity.dayIndex));
  }

  function occursOnDay(trip, activity, dayIndex) {
    if (!activity) return false;
    if (activity.type !== 'transport') return activity.dayIndex === dayIndex;
    const dep = departureDate(trip, activity);
    const arr = arrivalDate(trip, activity);
    if (!dep || !arr) return activity.dayIndex === dayIndex;
    if (compareDateParts(arr, dep) < 0) return activity.dayIndex === dayIndex;
    const date = dateOf(tripDayDate(trip, dayIndex));
    if (!date) return false;
    return compareDateParts(date, dep) >= 0 && compareDateParts(date, arr) <= 0;
  }

  /** 该天展示的活动列表：叠加跨天交通联动，优先自定义顺序，未列入的按时间升序。 */
  function activitiesForDay(trip, dayIndex, options) {
    const opts = options || {};
    const includeOwned = Boolean(opts.includeOwned);
    const count = tripDayCount(trip);
    if (!trip || !Array.isArray(trip.activities) || !Number.isInteger(dayIndex) || dayIndex < 0 || dayIndex >= count) return [];
    const applicable = trip.activities.filter((a) => occursOnDay(trip, a, dayIndex) || (includeOwned && a.dayIndex === dayIndex));
    const orderMap = isPlainObject(trip.dayActivityOrder) ? trip.dayActivityOrder : {};
    const order = Array.isArray(orderMap[String(dayIndex)]) ? orderMap[String(dayIndex)] : [];
    const positions = new Map();
    order.forEach((id, index) => { if (!positions.has(id)) positions.set(id, index); });

    const sortKey = (a) => {
      const candidates = [a.time, a.departureTime, a.checkInTime];
      for (const c of candidates) {
        const m = clockMinutes(c);
        if (m !== null) return m;
      }
      return Infinity;
    };
    return applicable
      .map((a, index) => ({ a, index }))
      .sort((x, y) => {
        const px = positions.has(x.a.id) ? positions.get(x.a.id) : order.length;
        const py = positions.has(y.a.id) ? positions.get(y.a.id) : order.length;
        if (px !== py) return px - py;
        const mx = sortKey(x.a);
        const my = sortKey(y.a);
        if (mx !== my) return mx < my ? -1 : 1;
        return x.index - y.index;
      })
      .map((e) => e.a);
  }

  /** 交通在指定天的展示文案：对齐 App 的 TransportScheduleService.formatForDay。 */
  function formatTransportForDay(trip, activity, dayIndex) {
    const count = tripDayCount(trip);
    if (!activity || !Number.isInteger(dayIndex) || dayIndex < 0 || dayIndex >= count) return '';
    if (!occursOnDay(trip, activity, dayIndex)) return '';
    const trimmedTime = trimmed(activity.time);
    if (activity.type !== 'transport') return trimmedTime;
    const dep = departureDate(trip, activity);
    const arr = arrivalDate(trip, activity);
    if (!dep || !arr) return trimmedTime;
    if (compareDateParts(arr, dep) <= 0) {
      const timing = formatTransport(trip, activity);
      return timing || trimmedTime;
    }
    const date = dateOf(tripDayDate(trip, dayIndex));
    if (!date) return '';
    if (compareDateParts(date, dep) === 0) return '出发 ' + transportEndpoint(trip, activity, true);
    if (compareDateParts(date, arr) === 0) return '到达 ' + transportEndpoint(trip, activity, false);
    return '在途 · 00:00 - 24:00';
  }

  function transportEndpoint(trip, activity, departure) {
    const clock = trimmed(departure ? activity.departureTime : activity.arrivalTime);
    const dep = departureDate(trip, activity);
    const arr = arrivalDate(trip, activity);
    const date = departure ? dep : arr;
    const activityDay = dateOf(tripDayDate(trip, activity.dayIndex));
    const multiDay = dep && arr && compareDateParts(dep, arr) !== 0;
    const showDate = multiDay || (activityDay && date && compareDateParts(date, activityDay) !== 0);
    const parts = [];
    if (showDate && date) parts.push(formatDateParts(date));
    if (clock) parts.push(clock);
    return parts.join(' ');
  }

  function formatTransport(trip, activity) {
    return [transportEndpoint(trip, activity, true), transportEndpoint(trip, activity, false)]
      .filter((v) => v !== '')
      .join(' - ');
  }

  /** 当天精确 HH:mm 时间（time 或同日 departureTime）间隔 < 60 分钟的冲突对。 */
  function conflictsForDay(trip, dayIndex) {
    if (!trip || !Array.isArray(trip.activities) || !Number.isInteger(dayIndex) || dayIndex < 0) return [];
    const timed = trip.activities
      .filter((a) => a && a.dayIndex === dayIndex)
      .map((a) => {
        let m = clockMinutes(a.time);
        if (m === null && a.type === 'transport') {
          const dep = departureDate(trip, a);
          const arr = arrivalDate(trip, a);
          const sameDay = !dep || !arr || compareDateParts(dep, arr) === 0;
          if (sameDay) m = clockMinutes(a.departureTime);
        }
        return m === null ? null : { a, m };
      })
      .filter(Boolean)
      .sort((x, y) => x.m - y.m);
    const conflicts = [];
    for (let i = 1; i < timed.length; i++) {
      const previous = timed[i - 1];
      const current = timed[i];
      if (current.m < previous.m + 60) {
        conflicts.push({
          first: previous.a,
          second: current.a,
          message: '“' + previous.a.title + '”与“' + current.a.title + '”时间重叠',
        });
      }
    }
    return conflicts;
  }

  /** 行程内已添加的地点/酒店/景点/餐饮/购物名称 + 已填起终点，供起点终点快捷选择。 */
  function savedPlaceNames(trip) {
    const names = [];
    const seen = new Set();
    const add = (v) => {
      const s = trimmed(v);
      if (!s || seen.has(s)) return;
      seen.add(s);
      names.push(s);
    };
    if (!trip || !Array.isArray(trip.activities)) return names;
    for (const a of trip.activities) {
      if (!a) continue;
      if (['sightseeing', 'location', 'hotel', 'food', 'shopping'].includes(a.type)) add(a.title);
      add(a.fromLocation);
      add(a.toLocation);
    }
    return names;
  }

  /** 清理 dayActivityOrder：只保留当日实际展示（含包含 owned 的活动）的 id，去重，空列表删除该天。 */
  function cleanDayActivityOrder(trip) {
    if (!trip || !isPlainObject(trip.dayActivityOrder)) return;
    const next = {};
    for (const [key, list] of Object.entries(trip.dayActivityOrder)) {
      const day = Number(key);
      if (!Number.isInteger(day) || !Array.isArray(list)) continue;
      const applicable = new Set(activitiesForDay(trip, day, { includeOwned: true }).map((a) => a.id));
      const seen = new Set();
      const cleaned = list.filter((id) => {
        if (typeof id !== 'string' || !applicable.has(id) || seen.has(id)) return false;
        seen.add(id);
        return true;
      });
      if (cleaned.length) next[String(day)] = cleaned;
    }
    if (Object.keys(next).length) trip.dayActivityOrder = next;
    else delete trip.dayActivityOrder;
  }

  /** 平移交通活动的出发/到达日期（对齐 App _shiftTransportDates）。 */
  function shiftTransportDates(trip, dayOffsetValue) {
    if (!trip || !Array.isArray(trip.activities)) return trip;
    const days = Math.trunc(Number(dayOffsetValue) || 0);
    if (days === 0) return trip;
    for (const a of trip.activities) {
      if (!a || a.type !== 'transport') continue;
      if (typeof a.departureDate === 'string' && validDate(a.departureDate)) a.departureDate = addDaysISO(a.departureDate, days);
      if (typeof a.arrivalDate === 'string' && validDate(a.arrivalDate)) a.arrivalDate = addDaysISO(a.arrivalDate, days);
    }
    return trip;
  }

  /** 交换两天：活动 dayIndex 互换并同步平移交通日期，然后清理自定义顺序（对齐 App swapDayActivities）。 */
  function swapTripDays(trip, dayA, dayB) {
    if (!trip || !Array.isArray(trip.activities)) return trip;
    const count = tripDayCount(trip);
    if (!Number.isInteger(dayA) || !Number.isInteger(dayB) || dayA === dayB || dayA < 0 || dayB < 0 || dayA >= count || dayB >= count) return trip;
    for (const a of trip.activities) {
      if (!a) continue;
      if (a.dayIndex === dayA) {
        shiftTransportDates({ activities: [a] }, dayB - dayA);
        a.dayIndex = dayB;
      } else if (a.dayIndex === dayB) {
        shiftTransportDates({ activities: [a] }, dayA - dayB);
        a.dayIndex = dayA;
      }
    }
    if (isPlainObject(trip.dayActivityOrder)) {
      delete trip.dayActivityOrder[String(dayA)];
      delete trip.dayActivityOrder[String(dayB)];
    }
    cleanDayActivityOrder(trip);
    return trip;
  }

  const api = {
    ACTIVITY_TYPES,
    LOCATION_TAGS,
    LOCATION_TAG_LABELS,
    addDaysISO,
    dayOffset,
    tripDayCount,
    tripDayDate,
    validDate,
    validClock,
    normalizeActivityInput,
    applyActivityPatch,
    activitiesForDay,
    formatTransportForDay,
    conflictsForDay,
    savedPlaceNames,
    cleanDayActivityOrder,
    shiftTransportDates,
    swapTripDays,
  };

  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
    return;
  }
  root.TW_PLANNING = api;
})(typeof globalThis === 'object' ? globalThis : this);
