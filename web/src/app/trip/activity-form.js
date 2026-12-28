import { required, useForm } from '../forms.js';
import { dayDate } from '../planning.js';

/** 一条安排的草稿：添加框（前缀 act）和编辑对话框（前缀 ea）共用。 */
export function activityDraft(day, a = {}) {
  const ticket = a.ticketInfo || {};
  return {
    title: a.title || '', time: a.time || '', address: a.address || '', desc: a.description || '', note: a.note || '',
    'loc-tag': a.locationTag || '',
    from: a.fromLocation || '', to: a.toLocation || '', vehicle: a.vehicleNumber || '',
    'dep-date': a.departureDate || dayDate(day), 'dep-time': a.departureTime || '',
    'arr-date': a.arrivalDate || dayDate(day), 'arr-time': a.arrivalTime || '',
    checkin: a.checkInTime || '', checkout: a.checkOutTime || '',
    'tk-price': ticket.price != null ? String(ticket.price) : '', 'tk-currency': ticket.currency || 'CNY',
    'tk-from': ticket.validFrom || '', 'tk-until': ticket.validUntil || '',
    'tk-req': Boolean(ticket.reservationRequired),
    'tk-days': ticket.reservationAdvanceDays != null ? String(ticket.reservationAdvanceDays) : '',
  };
}

export const useActivityForm = (prefix, day, activity) => useForm(prefix, activityDraft(day, activity), {
  rules: { title: required('请填写安排内容') },
});

/** 按类型取出要提交的字段；空值转为 null，服务端据此清空。 */
export function readActivity(type, values) {
  const v = (name) => String(values[name] || '').trim() || null;
  const out = { type, title: v('title') || '', description: v('desc'), note: v('note') };
  if (type === 'transport') {
    return { ...out, fromLocation: v('from'), toLocation: v('to'), vehicleNumber: v('vehicle'),
      departureDate: v('dep-date'), departureTime: v('dep-time'), arrivalDate: v('arr-date'), arrivalTime: v('arr-time'), time: v('dep-time') };
  }
  if (type === 'hotel') return { ...out, address: v('address'), checkInTime: v('checkin'), checkOutTime: v('checkout'), time: null };
  out.time = v('time');
  out.address = type === 'free' ? null : v('address');
  if (type === 'location') out.locationTag = v('loc-tag');
  if (type === 'sightseeing') {
    const reserve = values['tk-req'];
    const price = v('tk-price') === null ? null : Number(v('tk-price'));
    const has = price != null || v('tk-from') || v('tk-until') || reserve;
    out.ticketInfo = has ? {
      price, currency: v('tk-currency') || 'CNY', validFrom: v('tk-from'), validUntil: v('tk-until'),
      reservationRequired: reserve, reservationAdvanceDays: reserve && v('tk-days') !== null ? Number(v('tk-days')) : null,
    } : null;
  }
  return out;
}

/** 返回 [字段名, 提示] 列表；没有问题时为空。 */
export function activityErrors(type, values) {
  const errors = [];
  const title = values.title.trim();
  if (!title) errors.push(['title', '请填写' + (type === 'transport' ? '交通方式' : '名称')]);
  else if (title.length > 60) errors.push(['title', '名称不能超过 60 个字']);
  if (type === 'transport') {
    const { 'dep-date': depDate, 'dep-time': depTime, 'arr-date': arrDate, 'arr-time': arrTime } = values;
    if (depDate && arrDate && arrDate < depDate) errors.push(['arr-date', '到达日期不能早于出发日期']);
    else if (depDate && arrDate && depTime && arrTime && arrDate + 'T' + arrTime < depDate + 'T' + depTime) errors.push(['arr-date', '到达时间不能早于出发时间']);
  }
  if (type === 'sightseeing') {
    const price = values['tk-price'].trim();
    if (price !== '' && !(Number.isFinite(Number(price)) && Number(price) >= 0)) errors.push(['tk-price', '请填写有效的非负门票价格']);
    if (values['tk-req']) {
      const days = Number(values['tk-days'].trim());
      if (!Number.isInteger(days) || days < 1 || days > 365) errors.push(['tk-days', '需提前 1–365 天预约']);
    }
    if (values['tk-from'] && values['tk-until'] && values['tk-until'] < values['tk-from']) errors.push(['tk-until', '有效期止不能早于有效期起']);
  }
  return errors;
}

/** 校验并在字段旁显示错误，返回错误列表。 */
export function validateActivity(form, type) {
  const errors = activityErrors(type, form.values);
  Object.keys(form.errors).forEach((name) => { form.errors[name] = ''; });
  errors.forEach(([name, message]) => { form.errors[name] = message; });
  if (errors.length) form.focus(form.id(errors[0][0]));
  return errors;
}
