'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const planning = require('../web/assets/planning');
const { loadApi } = require('./helpers/web-sandbox');

/**
 * 纯 JS 单元测试：与鸿蒙 App 的 Activity / TransportScheduleService / TripPlannerService 对齐。
 * 不连数据库，浏览器端由 web-sandbox 直接执行 web/assets/planning.js。
 */

function trip(extra = {}) {
  return {
    id: 'trip-1', userId: 'user-1', title: '京都', destination: '京都',
    startDate: '2026-03-01', endDate: '2026-03-04',
    note: '', budget: null,
    activities: [], todos: [], packing: [], expenses: [], bookings: [], journal: [], members: [],
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    ...extra,
  };
}

const act = (id, dayIndex, extra = {}) => ({
  id, dayIndex, title: '活动 ' + id, time: null, type: 'sightseeing', note: null, done: false, ...extra,
});

test('planning module exposes app activity types, location tags and labels', () => {
  assert.deepEqual(planning.ACTIVITY_TYPES,
    ['sightseeing', 'location', 'transport', 'food', 'hotel', 'shopping', 'free']);
  assert.deepEqual(planning.LOCATION_TAGS,
    ['highSpeedRail', 'railStation', 'metroStation', 'airport', 'busStop', 'coachStation', 'ferryTerminal', 'other']);
  assert.deepEqual({ ...planning.LOCATION_TAG_LABELS }, {
    highSpeedRail: '高铁站', railStation: '火车站', metroStation: '地铁站', airport: '机场',
    busStop: '公交站', coachStation: '客运站', ferryTerminal: '码头', other: '其他',
  });
  assert.equal(planning.addDaysISO('2026-02-27', 2), '2026-03-01');
  assert.equal(planning.addDaysISO('2026-03-01', -1), '2026-02-28');
  assert.equal(planning.addDaysISO('2024-02-28', 1), '2024-02-29');
  assert.equal(planning.addDaysISO('not-a-date', 1), null);
  assert.equal(planning.tripDayCount(trip()), 4);
  assert.equal(planning.tripDayCount(trip({ startDate: '2026-03-05' })), 0);
});

test('location activities keep a valid tag and reject unknown tags', () => {
  const base = { dayIndex: 1, title: ' 京都站 ', type: 'location', time: ' 09:00 ' };
  const ok = planning.normalizeActivityInput({ ...base, locationTag: 'highSpeedRail', address: ' 京都府京都市 ' });
  assert.equal(ok.error, undefined);
  assert.deepEqual(ok.value, {
    dayIndex: 1, title: '京都站', time: '09:00', type: 'location', note: null, done: false,
    locationTag: 'highSpeedRail', address: '京都府京都市',
  });
  // App 的 locationTagValue 也接受中文标签。
  assert.equal(planning.normalizeActivityInput({ ...base, locationTag: '机场' }).value.locationTag, 'airport');
  assert.deepEqual(planning.normalizeActivityInput({ ...base, locationTag: 'spaceport' }), { error: '地点标签无效' });
  assert.deepEqual(planning.normalizeActivityInput({ ...base, locationTag: 7 }), { error: '地点标签无效' });
  assert.equal('locationTag' in planning.normalizeActivityInput(base).value, false);
});

test('activity basics keep legacy time text and apply field limits', () => {
  const legacy = planning.normalizeActivityInput({ dayIndex: 0, title: ' 洱海门 ', time: ' 上午 ', type: 'sightseeing' });
  assert.deepEqual(legacy.value, {
    dayIndex: 0, title: '洱海门', time: '上午', type: 'sightseeing', note: null, done: false,
  });
  assert.equal(planning.normalizeActivityInput({ dayIndex: 0, title: 'x', type: 'other' }).error, '安排类型无效');
  assert.equal(planning.normalizeActivityInput({ dayIndex: -1, title: 'x' }).error, 'dayIndex 无效');
  assert.equal(planning.normalizeActivityInput({ dayIndex: 0, title: '   ' }).error, '请填写安排内容');
  assert.equal(planning.normalizeActivityInput({ dayIndex: 0, title: 'x'.repeat(121) }).error, '安排内容不能超过 120 个字');
  assert.equal(planning.normalizeActivityInput({ dayIndex: 0, title: 'x', note: 'n'.repeat(501) }).error, '备注不能超过 500 个字');
  assert.equal(planning.normalizeActivityInput({ dayIndex: 0, title: 'x', address: 'a'.repeat(201) }).error, '地址不能超过 200 个字');
  assert.equal(planning.normalizeActivityInput({ dayIndex: 0, title: 'x', description: 'd'.repeat(1001) }).error, '描述不能超过 1000 个字');
  assert.equal(planning.normalizeActivityInput({ dayIndex: 0, title: 'x', vehicleNumber: 'v'.repeat(61) }).error, '车次/航班号不能超过 60 个字');
  assert.equal(planning.normalizeActivityInput({ dayIndex: 0, title: 'x', placeId: 'p'.repeat(81) }).error, '地点 ID 不能超过 80 个字');
  assert.equal(planning.normalizeActivityInput({ dayIndex: 0, title: 'x', fromLocation: 'f'.repeat(121) }).error, '起点不能超过 120 个字');
  assert.equal(planning.normalizeActivityInput({ dayIndex: 0, title: 'x', toLocation: 't'.repeat(121) }).error, '终点不能超过 120 个字');
  assert.equal(planning.normalizeActivityInput({ dayIndex: '2', title: 'x', done: 1 }).value.dayIndex, 2);
  assert.equal(planning.normalizeActivityInput({ dayIndex: 0, title: 'x', done: 1 }).value.done, true);
});

test('transport legs validate endpoints, vehicle numbers and cross-day timing', () => {
  const options = { tripStartDate: '2026-03-01' };
  const ok = planning.normalizeActivityInput({
    dayIndex: 0, title: ' 上海虹桥 → 京都 ', type: 'transport',
    fromLocation: ' 上海虹桥 ', toLocation: ' 京都站 ', vehicleNumber: ' G2 ',
    departureDate: '2026-03-01', arrivalDate: '2026-03-02',
    departureTime: '08:30', arrivalTime: '12:05', description: ' 二等座 ',
  }, options);
  assert.equal(ok.error, undefined);
  assert.deepEqual(ok.value, {
    dayIndex: 0, title: '上海虹桥 → 京都', time: null, type: 'transport', note: null, done: false,
    fromLocation: '上海虹桥', toLocation: '京都站', vehicleNumber: 'G2',
    departureDate: '2026-03-01', arrivalDate: '2026-03-02',
    departureTime: '08:30', arrivalTime: '12:05', description: '二等座',
  });
  // 同日到达早于出发、跨日期倒挂、非法时刻与日期分别报错。
  assert.equal(planning.normalizeActivityInput({
    dayIndex: 0, title: 'x', type: 'transport', departureTime: '10:00', arrivalTime: '09:59',
  }, options).error, '到达时间不能早于出发时间');
  assert.equal(planning.normalizeActivityInput({
    dayIndex: 0, title: 'x', type: 'transport', departureDate: '2026-03-02', arrivalDate: '2026-03-01',
  }, options).error, '到达时间不能早于出发时间');
  // 只给出发日期时，到达日期取当天；改到行程第一天之后即为倒挂。
  assert.equal(planning.normalizeActivityInput({
    dayIndex: 0, title: 'x', type: 'transport', departureDate: '2026-03-03',
  }, options).error, '到达时间不能早于出发时间');
  assert.equal(planning.normalizeActivityInput({
    dayIndex: 0, title: 'x', type: 'transport', departureDate: '2026-13-01',
  }, options).error, '出发日期无效');
  assert.equal(planning.normalizeActivityInput({
    dayIndex: 0, title: 'x', type: 'transport', arrivalDate: '2026-02-30',
  }, options).error, '到达日期无效');
  assert.equal(planning.normalizeActivityInput({
    dayIndex: 0, title: 'x', type: 'transport', departureTime: '8:30',
  }, options).error, '请输入有效时间，格式为 HH:mm');
  assert.equal(planning.normalizeActivityInput({
    dayIndex: 0, title: 'x', type: 'transport', arrivalTime: '24:00',
  }, options).error, '请输入有效时间，格式为 HH:mm');
  assert.equal(planning.normalizeActivityInput({
    dayIndex: 0, title: 'x', type: 'transport', departureTime: '08:30:00',
  }, options).error, '请输入有效时间，格式为 HH:mm');
  // 非交通类型不查跨字段先后（时刻本身合法即可）。
  assert.equal(planning.normalizeActivityInput({
    dayIndex: 0, title: 'x', type: 'sightseeing', departureTime: '10:00', arrivalTime: '09:00',
  }, options).error, undefined);
});

test('hotel stays keep address and check-in / check-out clocks', () => {
  const ok = planning.normalizeActivityInput({
    dayIndex: 1, title: '祇园町屋', type: 'hotel', address: ' 东山区祇园町南侧 ', checkInTime: '15:00', checkOutTime: '11:00',
  });
  assert.deepEqual(ok.value, {
    dayIndex: 1, title: '祇园町屋', time: null, type: 'hotel', note: null, done: false,
    address: '东山区祇园町南侧', checkInTime: '15:00', checkOutTime: '11:00',
  });
  assert.equal(planning.normalizeActivityInput({
    dayIndex: 1, title: 'x', type: 'hotel', checkInTime: '3pm',
  }).error, '请输入有效时间，格式为 HH:mm');
  assert.equal(planning.normalizeActivityInput({
    dayIndex: 1, title: 'x', type: 'hotel', checkOutTime: '25:00',
  }).error, '请输入有效时间，格式为 HH:mm');
});

test('sightseeing tickets validate price, currency, validity and reservation days', () => {
  const ok = planning.normalizeActivityInput({
    dayIndex: 2, title: '清水寺', type: 'sightseeing', time: '16:30',
    ticketInfo: {
      price: 400, currency: ' jpy ', validFrom: '2026-03-02', validUntil: '2026-03-03',
      reservationRequired: true, reservationAdvanceDays: 7,
    },
  });
  assert.deepEqual(ok.value.ticketInfo, {
    price: 400, currency: 'JPY', validFrom: '2026-03-02', validUntil: '2026-03-03',
    reservationRequired: true, reservationAdvanceDays: 7,
  });
  // App 的 TicketInfo.toJson 总是写 currency，但全空且无需预约时整个 ticketInfo 省略。
  assert.equal('ticketInfo' in planning.normalizeActivityInput({
    dayIndex: 0, title: 'x', type: 'sightseeing', ticketInfo: { currency: 'CNY', reservationRequired: false },
  }).value, false);
  assert.equal(planning.normalizeActivityInput({
    dayIndex: 0, title: 'x', type: 'sightseeing', ticketInfo: { price: -1 },
  }).error, '请填写有效的非负门票价格');
  assert.equal(planning.normalizeActivityInput({
    dayIndex: 0, title: 'x', type: 'sightseeing', ticketInfo: { price: 'abc' },
  }).error, '请填写有效的非负门票价格');
  // 币种接受小写输入并统一大写；超过 8 位或非字母报错。
  assert.equal(planning.normalizeActivityInput({
    dayIndex: 0, title: 'x', type: 'sightseeing', ticketInfo: { price: 1, currency: 'usd' },
  }).value.ticketInfo.currency, 'USD');
  assert.equal(planning.normalizeActivityInput({
    dayIndex: 0, title: 'x', type: 'sightseeing', ticketInfo: { price: 1, currency: 'US DOLLAR' },
  }).error, '门票币种无效');
  assert.equal(planning.normalizeActivityInput({
    dayIndex: 0, title: 'x', type: 'sightseeing', ticketInfo: { price: 1, currency: 'ABCDEFGHI' },
  }).error, '门票币种无效');
  assert.equal(planning.normalizeActivityInput({
    dayIndex: 0, title: 'x', type: 'sightseeing', ticketInfo: { validFrom: '2026-03-03', validUntil: '2026-03-02' },
  }).error, '门票有效期无效');
  assert.equal(planning.normalizeActivityInput({
    dayIndex: 0, title: 'x', type: 'sightseeing', ticketInfo: { validFrom: '2026-02-30' },
  }).error, '门票有效期无效');
  assert.equal(planning.normalizeActivityInput({
    dayIndex: 0, title: 'x', type: 'sightseeing', ticketInfo: { reservationRequired: true },
  }).error, '请输入 1 至 365 的整数天数');
  assert.equal(planning.normalizeActivityInput({
    dayIndex: 0, title: 'x', type: 'sightseeing', ticketInfo: { reservationRequired: true, reservationAdvanceDays: 366 },
  }).error, '请输入 1 至 365 的整数天数');
  // 不需要预约时提前天数归零，不保留 7。
  assert.deepEqual(planning.normalizeActivityInput({
    dayIndex: 0, title: 'x', type: 'sightseeing', ticketInfo: { price: 0, reservationRequired: false, reservationAdvanceDays: 7 },
  }).value.ticketInfo, { price: 0, currency: 'CNY', reservationRequired: false, reservationAdvanceDays: 0 });
  assert.equal(planning.normalizeActivityInput({
    dayIndex: 0, title: 'x', type: 'sightseeing', ticketInfo: [],
  }).error, '门票信息无效');
});

test('coordinates must be a finite pair inside valid ranges', () => {
  assert.deepEqual(
    (({ longitude, latitude }) => ({ longitude, latitude }))(planning.normalizeActivityInput({
      dayIndex: 0, title: 'x', longitude: 135.7681, latitude: 35.0116,
    }).value),
    { longitude: 135.7681, latitude: 35.0116 },
  );
  assert.equal(planning.normalizeActivityInput({ dayIndex: 0, title: 'x', longitude: 181, latitude: 35 }).error, '经纬度坐标无效');
  assert.equal(planning.normalizeActivityInput({ dayIndex: 0, title: 'x', longitude: 135, latitude: -91 }).error, '经纬度坐标无效');
  assert.equal(planning.normalizeActivityInput({ dayIndex: 0, title: 'x', longitude: 135 }).error, '经纬度坐标无效');
  assert.equal(planning.normalizeActivityInput({ dayIndex: 0, title: 'x', latitude: 35 }).error, '经纬度坐标无效');
  assert.equal(planning.normalizeActivityInput({ dayIndex: 0, title: 'x', longitude: 'NaN', latitude: 35 }).error, '经纬度坐标无效');
  assert.deepEqual(planning.normalizeActivityInput({ dayIndex: 0, title: 'x', longitude: null, latitude: null }).value.longitude, undefined);
});

test('applyActivityPatch merges partial updates, keeps ids and supports clearing', () => {
  const existing = {
    id: 'a-1', dayIndex: 0, title: '清水寺', time: '16:30', type: 'sightseeing', note: '傍晚', done: true,
    locationTag: 'other', address: '东山区', description: '红叶', placeId: 'p-1',
    longitude: 135.78, latitude: 34.99,
    ticketInfo: { price: 400, currency: 'JPY', reservationRequired: false, reservationAdvanceDays: 0 },
  };
  const moved = planning.applyActivityPatch(existing, { dayIndex: 2, title: ' 清水寺（第二天） ' });
  assert.equal(moved.error, undefined);
  assert.equal(moved.value.id, 'a-1');
  assert.equal(moved.value.dayIndex, 2);
  assert.equal(moved.value.title, '清水寺（第二天）');
  assert.equal(moved.value.time, '16:30');
  assert.equal(moved.value.done, true);
  assert.equal(moved.value.address, '东山区');

  const cleared = planning.applyActivityPatch(existing, {
    time: null, note: '', address: null, description: null, placeId: '', longitude: null, latitude: null, ticketInfo: null,
  });
  assert.equal(cleared.error, undefined);
  assert.equal(cleared.value.time, null);
  assert.equal(cleared.value.note, null);
  for (const key of ['address', 'description', 'placeId', 'longitude', 'latitude', 'ticketInfo']) {
    assert.equal(key in cleared.value, false, key);
  }
  // 保留原有字段不会被 patch 清掉。
  assert.equal(cleared.value.locationTag, 'other');
  assert.equal(cleared.value.title, '清水寺');
  assert.equal(cleared.value.done, true);

  assert.equal(planning.applyActivityPatch(existing, { title: '   ' }).error, '请填写安排内容');
  assert.equal(planning.applyActivityPatch(existing, { locationTag: 'moon' }).error, '地点标签无效');
  assert.equal(planning.applyActivityPatch(existing, { type: 'transport', departureTime: '9:00' }).error, '请输入有效时间，格式为 HH:mm');
});

test('activitiesForDay follows custom order, then time, and includes cross-day transport', () => {
  const base = trip({
    activities: [
      act('c', 0, { time: '18:00' }),
      act('a', 0, { time: '08:00' }),
      act('b', 0, { time: null, type: 'location' }),
      act('t', 0, { type: 'transport', departureDate: '2026-03-01', arrivalDate: '2026-03-02', departureTime: '08:30', arrivalTime: '12:05' }),
      act('other', 1),
    ],
    dayActivityOrder: { 0: ['b', 'c'] },
  });
  // 已列入自定义顺序的按序号，其余按时间升序（无时间排最后），保持稳定。
  assert.deepEqual(planning.activitiesForDay(base, 0).map((a) => a.id), ['b', 'c', 'a', 't']);
  assert.deepEqual(planning.activitiesForDay(base, 1).map((a) => a.id), ['t', 'other']);
  assert.deepEqual(planning.activitiesForDay(base, 9), []);
  assert.deepEqual(base.activities[1], act('a', 0, { time: '08:00' }), 'must not mutate input');
  // includeOwned 让被挪进当天顺序、但 dayIndex 属于其它天的活动也能显示。
  const owned = trip({ activities: [act('x', 0), act('y', 1)], dayActivityOrder: { 1: ['y'] } });
  assert.deepEqual(planning.activitiesForDay(owned, 0, { includeOwned: true }).map((a) => a.id), ['x']);
  const crossDayOrder = trip({
    activities: [act('t', 0, { type: 'transport', departureDate: '2026-03-01', arrivalDate: '2026-03-02' }), act('d', 1)],
    dayActivityOrder: { 1: ['t', 'd'] },
  });
  assert.deepEqual(planning.activitiesForDay(crossDayOrder, 1).map((a) => a.id), ['t', 'd']);
});

test('formatTransportForDay mirrors app departure, arrival, in-transit and same-day text', () => {
  const t = trip({
    activities: [
      act('same', 0, { type: 'transport', departureTime: '08:00', arrivalTime: '12:30' }),
      act('multi', 0, { type: 'transport', departureDate: '2026-03-01', arrivalDate: '2026-03-03', departureTime: '22:00', arrivalTime: '06:10' }),
      act('plain', 1, { time: ' 09:30 ' }),
    ],
  });
  assert.equal(planning.formatTransportForDay(t, t.activities[0], 0), '08:00 - 12:30');
  assert.equal(planning.formatTransportForDay(t, t.activities[1], 0), '出发 2026-03-01 22:00');
  assert.equal(planning.formatTransportForDay(t, t.activities[1], 1), '在途 · 00:00 - 24:00');
  assert.equal(planning.formatTransportForDay(t, t.activities[1], 2), '到达 2026-03-03 06:10');
  assert.equal(planning.formatTransportForDay(t, t.activities[2], 1), '09:30');
  assert.equal(planning.formatTransportForDay(t, t.activities[2], 0), '');
  assert.equal(planning.formatTransportForDay(t, t.activities[1], 5), '');
  // 交通没有精确时刻时退回自由文案。
  const freeText = trip({ activities: [act('f', 0, { type: 'transport', time: '上午' })] });
  assert.equal(planning.formatTransportForDay(freeText, freeText.activities[0], 0), '上午');
});

test('conflictsForDay reports pairs closer than 60 exact minutes', () => {
  const t = trip({
    activities: [
      act('a', 0, { time: '09:00' }),
      act('b', 0, { time: '09:59' }),
      act('c', 0, { time: '10:00' }),
      act('d', 0, { type: 'transport', departureTime: '10:30', arrivalTime: '12:00' }),
      act('e', 0, { time: '上午' }),
      act('f', 1, { time: '10:15' }),
      act('g', 0, { type: 'transport', departureDate: '2026-03-01', arrivalDate: '2026-03-01', departureTime: '10:45' }),
    ],
  });
  const conflicts = planning.conflictsForDay(t, 0);
  assert.deepEqual(conflicts.map((c) => [c.first.id, c.second.id]), [['a', 'b'], ['b', 'c'], ['c', 'd'], ['d', 'g']]);
  assert.equal(conflicts[0].message, '“活动 a”与“活动 b”时间重叠');
  // 恰好 60 分钟不算冲突。
  const spaced = trip({ activities: [act('a', 0, { time: '09:00' }), act('b', 0, { time: '10:00' })] });
  assert.deepEqual(planning.conflictsForDay(spaced, 0), []);
  assert.deepEqual(planning.conflictsForDay(t, 2), []);
});

test('savedPlaceNames collects places plus transport endpoints without duplicates', () => {
  const t = trip({
    activities: [
      act('a', 0, { title: '清水寺', type: 'sightseeing' }),
      act('b', 0, { title: '祇园町屋', type: 'hotel' }),
      act('c', 1, { title: '锦市场', type: 'food' }),
      act('d', 1, { title: '京都站', type: 'location' }),
      act('e', 2, { title: '上海虹桥 → 京都', type: 'transport', fromLocation: '上海虹桥', toLocation: '京都站' }),
      act('f', 2, { title: '自由活动', type: 'free' }),
    ],
  });
  assert.deepEqual(planning.savedPlaceNames(t),
    ['清水寺', '祇园町屋', '锦市场', '京都站', '上海虹桥']);
  assert.deepEqual(planning.savedPlaceNames(null), []);
});

test('shiftTransportDates and swapTripDays keep transport dates aligned with days', () => {
  const t = trip({
    activities: [
      act('a', 0, { type: 'transport', departureDate: '2026-03-01', arrivalDate: '2026-03-02' }),
      act('b', 1, { type: 'sightseeing' }),
      act('c', 2, { type: 'transport', departureDate: '2026-03-03' }),
    ],
    dayActivityOrder: { 0: ['a', 'later'], 1: ['b', 'a'] },
  });
  planning.shiftTransportDates(t, 2);
  assert.equal(t.activities[0].departureDate, '2026-03-03');
  assert.equal(t.activities[0].arrivalDate, '2026-03-04');
  assert.equal(t.activities[2].departureDate, '2026-03-05');
  assert.equal(t.activities[1].departureDate, undefined);
  planning.shiftTransportDates(t, 0);
  assert.equal(t.activities[0].departureDate, '2026-03-03');

  const swapped = trip({
    activities: [
      act('a', 0, { type: 'transport', departureDate: '2026-03-01', arrivalDate: '2026-03-01', departureTime: '08:00' }),
      act('b', 0, { time: '10:00' }),
      act('c', 1, { time: '11:00' }),
    ],
    dayActivityOrder: { 0: ['a', 'b'], 1: ['c'] },
  });
  planning.swapTripDays(swapped, 0, 1);
  assert.deepEqual(swapped.activities.map((a) => [a.id, a.dayIndex]), [['a', 1], ['b', 1], ['c', 0]]);
  assert.equal(swapped.activities[0].departureDate, '2026-03-02');
  // 交换后旧顺序失效，清理成空并移除整个字段。
  assert.equal('dayActivityOrder' in swapped, false);
  // 跨天交通交换两天时，两天的自定义顺序均被清理，而无关天的自定义顺序保留。
  const crossSwapped = trip({
    activities: [
      act('tr', 0, { type: 'transport', departureDate: '2026-03-01', arrivalDate: '2026-03-02', departureTime: '22:00', arrivalTime: '06:00' }),
      act('d1', 1, { time: '10:00' }),
      act('d3', 3, { time: '09:00' }),
    ],
    dayActivityOrder: { 0: ['tr'], 1: ['tr', 'd1'], 3: ['d3'] },
  });
  planning.swapTripDays(crossSwapped, 0, 1);
  assert.deepEqual(crossSwapped.dayActivityOrder, { 3: ['d3'] });
  // 无 tripStartDate 且未填日期时，同日到达早于出发仍被拒绝；仅填 arrivalDate 早于当天也被拒绝。
  assert.equal(
    planning.normalizeActivityInput({ dayIndex: 0, title: '高铁', type: 'transport', departureTime: '14:00', arrivalTime: '10:00' }).error,
    '到达时间不能早于出发时间',
  );
  assert.equal(
    planning.normalizeActivityInput({ dayIndex: 1, title: '高铁', type: 'transport', arrivalDate: '2026-03-01' }, { tripStartDate: '2026-03-01' }).error,
    '到达时间不能早于出发时间',
  );
  planning.swapTripDays(swapped, 0, 0);
  planning.swapTripDays(swapped, 0, 9);
  assert.equal(swapped.activities[0].dayIndex, 1);
});

test('cleanDayActivityOrder drops unknown ids, duplicates and empty days', () => {
  const t = trip({
    activities: [act('a', 0), act('b', 1)],
    dayActivityOrder: { 0: ['a', 'a', 'ghost'], 1: ['ghost'], 7: ['a'] },
  });
  planning.cleanDayActivityOrder(t);
  assert.deepEqual(t.dayActivityOrder, { 0: ['a'] });
  const empty = trip({ activities: [act('a', 0)], dayActivityOrder: { 0: ['ghost'], 1: ['a'] } });
  planning.cleanDayActivityOrder(empty);
  assert.equal('dayActivityOrder' in empty, false);
  const untouched = trip();
  planning.cleanDayActivityOrder(untouched);
  assert.equal('dayActivityOrder' in untouched, false);
});

/* ------------------------------------------------------------------ *
 * 演示后端一致性：api.js 的内部实现必须与 planning.js 给出同一结果。
 * ------------------------------------------------------------------ */

const plain = (value) => JSON.parse(JSON.stringify(value));

async function demoApi() {
  const api = loadApi({ href: 'https://trip.example.com/?demo=1' });
  await api.TW.connect();
  await api.TW.login(api.TW.DEMO_ACCOUNT.account, api.TW.DEMO_ACCOUNT.password);
  return api.TW;
}

async function newDemoTrip(TW) {
  const created = await TW.post('/api/trips', {
    title: '规划一致性', destination: '京都', startDate: '2026-03-01', endDate: '2026-03-04',
  });
  return plain(created.trip);
}

test('demo backend creates activities with the same normalized extension fields', async () => {
  const TW = await demoApi();
  const trip = await newDemoTrip(TW);
  const body = {
    dayIndex: 0, title: ' 上海虹桥 → 京都 ', type: 'transport',
    fromLocation: ' 上海虹桥 ', toLocation: ' 京都站 ', vehicleNumber: 'G2',
    departureDate: '2026-03-01', arrivalDate: '2026-03-02',
    departureTime: '08:30', arrivalTime: '12:05',
  };
  const expected = planning.normalizeActivityInput(body, { tripStartDate: trip.startDate }).value;
  const created = plain(await TW.post('/api/trips/' + trip.id + '/activities', body));
  const { id, ...rest } = created.activity;
  assert.match(id, /^[0-9a-f-]{36}$/);
  assert.deepEqual(rest, expected);
  const fetched = plain((await TW.get('/api/trips/' + trip.id)).trip);
  assert.deepEqual(fetched.activities.map((a) => a.id), [id]);

  for (const [bad, message] of [
    [{ dayIndex: 0, title: 'x', type: 'location', locationTag: 'spaceport' }, '地点标签无效'],
    [{ dayIndex: 0, title: 'x', type: 'hotel', checkInTime: '15:0' }, '请输入有效时间，格式为 HH:mm'],
    [{ dayIndex: 0, title: 'x', type: 'transport', departureDate: '2026-03-02', arrivalDate: '2026-03-01' }, '到达时间不能早于出发时间'],
    [{ dayIndex: 0, title: 'x', longitude: 200, latitude: 30 }, '经纬度坐标无效'],
  ]) {
    await assert.rejects(TW.post('/api/trips/' + trip.id + '/activities', bad),
      { status: 400, code: 'invalid_request', message });
  }
  assert.deepEqual(plain((await TW.get('/api/trips/' + trip.id)).trip).activities.map((a) => a.id), [id]);
});

test('demo backend patches every field, moves days and prunes activity order', async () => {
  const TW = await demoApi();
  const trip = await newDemoTrip(TW);
  const first = plain((await TW.post('/api/trips/' + trip.id + '/activities',
    { dayIndex: 0, title: '清水寺', time: '16:30', type: 'sightseeing', ticketInfo: { price: 400, currency: 'JPY' } })).activity);
  const second = plain((await TW.post('/api/trips/' + trip.id + '/activities',
    { dayIndex: 0, title: '锦市场', time: '18:00', type: 'food', address: '中京区' })).activity);
  assert.deepEqual(plain((await TW.put('/api/trips/' + trip.id + '/days/0/order',
    { activityIds: [second.id, first.id] })).trip.dayActivityOrder), { 0: [second.id, first.id] });

  const moved = plain((await TW.put('/api/trips/' + trip.id + '/activities/' + first.id,
    { dayIndex: 2, title: '清水寺（改期）', address: ' 东山区 ', longitude: 135.78, latitude: 34.99 })).activity);
  assert.equal(moved.id, first.id);
  assert.equal(moved.dayIndex, 2);
  assert.equal(moved.time, '16:30', 'unpatched fields survive');
  assert.deepEqual(moved.ticketInfo, { price: 400, currency: 'JPY', reservationRequired: false, reservationAdvanceDays: 0 });
  assert.equal(moved.address, '东山区');
  assert.equal(moved.longitude, 135.78);
  const afterMove = plain((await TW.get('/api/trips/' + trip.id)).trip);
  assert.deepEqual(afterMove.dayActivityOrder, { 0: [second.id], 2: [first.id] });

  const cleared = plain((await TW.put('/api/trips/' + trip.id + '/activities/' + second.id,
    { address: '', ticketInfo: null })).activity);
  assert.equal('address' in cleared, false);
  assert.equal('ticketInfo' in cleared, false);

  await TW.del('/api/trips/' + trip.id + '/activities/' + first.id);
  const afterDelete = plain((await TW.get('/api/trips/' + trip.id)).trip);
  assert.equal(afterDelete.activities.some((a) => a.id === first.id), false);
  assert.deepEqual(afterDelete.dayActivityOrder, { 0: [second.id] });
  await TW.del('/api/trips/' + trip.id + '/activities/' + second.id);
  const afterDeleteAll = plain((await TW.get('/api/trips/' + trip.id)).trip);
  assert.equal('dayActivityOrder' in afterDeleteAll, false);
});

test('demo backend swaps days, shifts transport dates and validates order endpoints', async () => {
  const TW = await demoApi();
  const trip = await newDemoTrip(TW);
  const train = plain((await TW.post('/api/trips/' + trip.id + '/activities', {
    dayIndex: 0, title: '去程', type: 'transport',
    departureDate: '2026-03-01', arrivalDate: '2026-03-02', departureTime: '22:00', arrivalTime: '06:10',
  })).activity);
  await TW.post('/api/trips/' + trip.id + '/activities', { dayIndex: 1, title: '岚山', time: '09:00' });

  const swapped = plain(await TW.post('/api/trips/' + trip.id + '/days/swap', { dayA: 0, dayB: 1 }));
  const movedTrain = swapped.trip.activities.find((a) => a.id === train.id);
  assert.equal(movedTrain.dayIndex, 1);
  assert.equal(movedTrain.departureDate, '2026-03-02');
  assert.equal(movedTrain.arrivalDate, '2026-03-03');

  const shifted = plain((await TW.put('/api/trips/' + trip.id, { startDate: '2026-03-08', endDate: '2026-03-11' })).trip);
  assert.equal(shifted.startDate, '2026-03-08');
  assert.equal(shifted.endDate, '2026-03-11');
  const shiftedTrain = shifted.activities.find((a) => a.id === train.id);
  assert.equal(shiftedTrain.departureDate, '2026-03-09');
  assert.equal(shiftedTrain.arrivalDate, '2026-03-10');

  for (const [method, path, body, message] of [
    ['put', '/api/trips/' + trip.id + '/days/0/order', { activityIds: [1, 2] }, 'activityIds 必须是字符串数组'],
    ['put', '/api/trips/' + trip.id + '/days/0/order', {}, 'activityIds 必须是字符串数组'],
    ['put', '/api/trips/' + trip.id + '/days/4/order', { activityIds: [] }, 'dayIndex 无效'],
    ['post', '/api/trips/' + trip.id + '/days/swap', { dayA: 0, dayB: 0 }, 'dayB 无效'],
    ['post', '/api/trips/' + trip.id + '/days/swap', { dayA: 0, dayB: 9 }, 'dayB 无效'],
    ['post', '/api/trips/' + trip.id + '/days/swap', { dayA: '0', dayB: 1 }, 'dayA 无效'],
  ]) {
    await assert.rejects(TW[method](path, body), { status: 400, code: 'invalid_request', message });
  }

  // 演示后端只暴露同一份 planning 结果：ship 的 order 与纯函数一致。
  const order = plain(await TW.put('/api/trips/' + trip.id + '/days/1/order', { activityIds: [train.id] }));
  assert.deepEqual(order.trip.dayActivityOrder, { 1: [train.id] });
  assert.deepEqual(planning.activitiesForDay(order.trip, 1).map((a) => a.id), [train.id]);
});
