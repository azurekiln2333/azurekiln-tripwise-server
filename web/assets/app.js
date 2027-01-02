/* 行程有谱 · 页面与交互
 * 所有数据都经 window.TW(assets/api.js)读写；离线演示需要显式选择。
 */
(function () {
  'use strict';

  const TW = window.TW;

  // ============================ 常量 ============================
  const TYPE = {
    sightseeing: { label: '观光', icon: 'camera' },
    location: { label: '地点', icon: 'pin' },
    transport: { label: '交通', icon: 'route' },
    food: { label: '美食', icon: 'food' },
    hotel: { label: '住宿', icon: 'bed' },
    shopping: { label: '购物', icon: 'bag' },
    free: { label: '自由活动', icon: 'coffee' },
  };
  const ACT_TYPES = ['sightseeing', 'location', 'transport', 'food', 'hotel', 'shopping', 'free'];
  const LOC_TAGS = {
    highSpeedRail: '高铁站', railStation: '火车站', metroStation: '地铁站', airport: '机场',
    busStop: '公交站', coachStation: '客运站', ferryTerminal: '码头', other: '其他',
  };
  // 与 assets/planning.js 契约一致；未加载该脚本时使用同一套安全降级实现。
  const P = window.TW_PLANNING || {};
  const P_ACTIVITY_TYPES = Array.isArray(P.ACTIVITY_TYPES) && P.ACTIVITY_TYPES.length ? P.ACTIVITY_TYPES : ACT_TYPES;
  const P_LOC_TAGS = P.LOCATION_TAG_LABELS && typeof P.LOCATION_TAG_LABELS === 'object' ? P.LOCATION_TAG_LABELS : LOC_TAGS;
  function planningActTypes() {
    const seen = new Set();
    const out = [];
    P_ACTIVITY_TYPES.concat(ACT_TYPES).forEach((k) => { if (!seen.has(k) && TYPE[k]) { seen.add(k); out.push(k); } });
    return out;
  }
  function locLabel(tag) { return tag ? (P_LOC_TAGS[tag] || LOC_TAGS[tag] || tag) : ''; }
  function txn(a) {
    if (a && a.type === 'transport' && a.departureDate && a.arrivalDate && a.arrivalDate < a.departureDate) {
      return { from: String(a.toLocation || '').trim(), to: String(a.fromLocation || '').trim() };
    }
    return { from: String((a && a.fromLocation) || '').trim(), to: String((a && a.toLocation) || '').trim() };
  }
  function actsForDay(t, day, includeOwned) {
    if (day === 'out') return t.activities.filter((a) => a.dayIndex >= tripDays(t)).slice().sort(byTime);
    if (typeof P.activitiesForDay === 'function') {
      try { return P.activitiesForDay(t, day, { includeOwned: includeOwned !== false }) || []; } catch (e) { /* 降级 */ }
    }
    const owned = t.activities.filter((a) => a.dayIndex === day);
    const linked = t.activities.filter((a) => a.dayIndex !== day && occursOnDay(t, a, day));
    return owned.concat(linked).sort(byTime);
  }
  function occursOnDay(t, a, day) {
    if (a.type !== 'transport') return false;
    const start = a.departureDate ? TOC_DAY(t.startDate, a.departureDate) : a.dayIndex;
    const end = a.arrivalDate ? TOC_DAY(t.startDate, a.arrivalDate) : start;
    if (end < start) return a.dayIndex === day;
    return day >= start && day <= end;
  }
  function TOC_DAY(startDate, dateStr) { return Math.round((Date.parse(dateStr + 'T00:00:00Z') - Date.parse(startDate + 'T00:00:00Z')) / 864e5); }
  function transportForDay(t, a, day) {
    const effDay = typeof day === 'number' && Number.isInteger(day) ? day : a.dayIndex;
    if (typeof P.formatTransportForDay === 'function') {
      try { const s = P.formatTransportForDay(t, a, effDay); if (s) return Array.isArray(s) ? s.join(' · ') : String(s); } catch (e) { /* 降级 */ }
    }
    const depDay = a.departureDate ? diffDays(t.startDate, a.departureDate) : a.dayIndex;
    const arrDay = a.arrivalDate ? diffDays(t.startDate, a.arrivalDate) : depDay;
    const dep = a.departureTime ? (depDay !== effDay ? '第 ' + (depDay + 1) + ' 天 ' : '') + a.departureTime : '';
    const arr = a.arrivalTime ? (arrDay !== effDay ? '第 ' + (arrDay + 1) + ' 天 ' : '') + a.arrivalTime : '';
    if (dep && arr) return dep + ' – ' + arr;
    return dep ? dep + ' 出发' : arr ? arr + ' 到达' : '';
  }
  function conflictsForDay(t, day) {
    if (day === 'out') return [];
    if (typeof P.conflictsForDay === 'function') {
      try { const c = P.conflictsForDay(t, day); if (Array.isArray(c)) return c; } catch (e) { /* 降级 */ }
    }
    const timed = t.activities.filter((a) => a.dayIndex === day && /^\d{1,2}:\d{2}$/.test(String(a.time || '').trim()));
    timed.sort((a, b) => minuteOf(a.time) - minuteOf(b.time));
    const out = [];
    for (let i = 1; i < timed.length; i++) {
      if (minuteOf(timed[i].time) < minuteOf(timed[i - 1].time) + 60) out.push({ first: timed[i - 1], second: timed[i], message: '「' + timed[i - 1].title + '」与「' + timed[i].title + '」时间重叠' });
    }
    return out;
  }
  function minuteOf(s) { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '').trim()); return m ? Number(m[1]) * 60 + Number(m[2]) : null; }
  function savedPlaces(t) {
    const list = [];
    if (typeof P.savedPlaceNames === 'function') {
      try {
        const s = P.savedPlaceNames(t);
        if (Array.isArray(s)) s.forEach((x) => { const v = String(x || '').trim(); if (v) list.push(v); });
      } catch (e) { /* 降级 */ }
    } else {
      (t.activities || []).forEach((a) => {
        const type = a.type;
        if (type === 'transport') { const r = txn(a); if (r.from) list.push(r.from); if (r.to) list.push(r.to); }
        else if (type === 'location' || type === 'hotel' || type === 'sightseeing' || type === 'food' || type === 'shopping') { if (a.title) list.push(String(a.title).trim()); }
      });
    }
    const dest = String((t && t.destination) || '').trim();
    if (dest) list.unshift(dest);
    return Array.from(new Set(list));
  }
  const CAT = {
    transport: { label: '交通', icon: 'route' },
    hotel: { label: '住宿', icon: 'bed' },
    food: { label: '餐饮', icon: 'food' },
    ticket: { label: '门票', icon: 'ticket' },
    shopping: { label: '购物', icon: 'bag' },
    other: { label: '其他', icon: 'more' },
  };
  const BOOK = { flight: '机票', hotel: '酒店', train: '火车', other: '其他' };
  const BOOK_ICON = { flight: 'plane', hotel: 'bed', train: 'train', other: 'ticket' };
  const MOOD = { okay: '一般', fine: '还行', happy: '开心', surprised: '惊喜', unforgettable: '难忘' };
  const PACKING_TEMPLATE = [
    '身份证 / 护照', '充电器与充电宝', '换洗衣物', '舒适步行鞋', '洗漱包',
    '常用药', '防晒霜', '雨伞', '水杯', '相机 / 存储卡',
  ];
  const QUICK_TODOS = ['办理签证', '预订机票', '预订酒店', '兑换外币', '购买旅行保险', '下载离线地图'];
  const TIMES = ['09:00', '13:30', '18:30', '20:30'];
  const PHOTOS = {
    kyoto: { src: 'assets/stock/kyoto.jpg', w: 1280, h: 550, alt: '京都清水寺的朱红色三重塔与本堂' },
    dali: { src: 'assets/stock/dali.jpg', w: 1400, h: 788, alt: '大理洱海湖面上停歇的海鸥与远山' },
    chengdu: { src: 'assets/stock/chengdu.jpg', w: 1400, h: 933, alt: '成都的大熊猫在吃竹子' },
    chiangmai: { src: 'assets/stock/chiangmai.jpg', w: 1280, h: 853, alt: '清迈的金色佛塔寺庙' },
    iceland: { src: 'assets/stock/iceland.jpg', w: 1400, h: 933, alt: '冰岛斯科加瀑布与彩虹' },
    santorini: { src: 'assets/stock/santorini.jpg', w: 1400, h: 934, alt: '圣托里尼的蓝顶教堂与爱琴海' },
  };
  const PLACES = {
    kyoto: ['京都', 'kyoto', '关西'],
    dali: ['大理', 'dali', '洱海'],
    chengdu: ['成都', 'chengdu'],
    chiangmai: ['清迈', 'chiang mai', 'chiangmai'],
    iceland: ['冰岛', 'iceland', '雷克雅未克'],
    santorini: ['圣托里尼', 'santorini'],
  };
  const NAV = [
    { id: 'home', label: '首页', icon: 'home' },
    { id: 'trips', label: '行程', icon: 'suitcase' },
    { id: 'dests', label: '探索', icon: 'compass' },
    { id: 'profile', label: '我的', icon: 'user' },
  ];
  const NAV_OF = { home: 'home', trips: 'trips', trip: 'trips', dests: 'dests', dest: 'dests', hotels: 'dests', hotel: 'dests', profile: 'profile', ai: 'trips' };
  const TITLES = { home: '首页', trips: '我的行程', trip: '行程详情', dests: '探索', dest: '目的地', hotels: '酒店比价', hotel: '酒店详情', profile: '我的', ai: 'AI 助手' };
  const TABS = [
    { id: 'plan', label: '安排', icon: 'list' },
    { id: 'book', label: '预订', icon: 'ticket' },
    { id: 'checklist', label: '清单', icon: 'checks' },
    { id: 'budget', label: '预算', icon: 'wallet' },
    { id: 'memories', label: '回忆', icon: 'book' },
    { id: 'members', label: '同行', icon: 'users' },
  ];
  const DOC_CAT = { passport: '护照证件', visa: '签证', insurance: '旅行保险', ticket: '票务凭证', hotel: '住宿凭证', other: '其他文档' };
  const EXP_CURRENCIES = ['CNY', 'USD', 'JPY', 'EUR', 'HKD', 'GBP', 'THB'];
  const QUICK_PREP = ['检查护照有效期（6 个月以上）', '购买境外/国内旅行保险', '开通国际漫游或购买当地流量卡', '打印酒店与机票行程单', '核对目的地天气与穿衣'];
  const TAG_FILTERS = ['全部', '美食', '人文', '自然', '海岛', '慢生活', '古城', '夜市'];
  const AI_SUGGEST = [
    '京都 4 天,秋天看红叶,节奏慢一点',
    '大理 3 天,想骑行环洱海',
    '成都周末 3 天,主要为了吃',
    '冰岛 5 天自驾,冬天追极光',
  ];
  const CHAT_SUGGEST = ['第二天改成去博物馆', '第一天改成去咖啡馆', '加一天'];
  const PHONE_RE = /^1[3-9]\d{9}$/;
  const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

  const ICONS = {
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h5v-6h4v6h5V9.5"/>',
    suitcase: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M3 13h18"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    left: '<path d="M15 5l-7 7 7 7"/>',
    right: '<path d="m9 5 7 7-7 7"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    trash: '<path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/>',
    heart: '<path d="M12 20s-7-4.4-9-9a4.8 4.8 0 0 1 9-3 4.8 4.8 0 0 1 9 3c-2 4.6-9 9-9 9z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    pin: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
    plane: '<path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/>',
    bed: '<path d="M3 18V7"/><path d="M21 18v-5a3 3 0 0 0-3-3h-7v6"/><path d="M3 15h18"/><circle cx="7" cy="11.5" r="2"/>',
    train: '<rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14"/><path d="m8 21 2-4M16 21l-2-4"/><path d="M9 14h.01M15 14h.01"/>',
    ticket: '<path d="M4 6h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4z"/><path d="M14 6v2M14 11v2M14 16v2"/>',
    wallet: '<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18"/><path d="M16 15h2"/><path d="M6 6V5a2 2 0 0 1 2-2h9"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8"/><path d="M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/>',
    book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5"/><path d="M8 7h7"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
    checks: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
    luggage: '<rect x="6" y="7" width="12" height="13" rx="2"/><path d="M9 7V4h6v3"/><path d="M10 11v5M14 11v5"/><path d="M9 20v1M15 20v1"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
    monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    logout: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 17l-5-5 5-5"/><path d="M5 12h11"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.5 4.5L20 16"/><path d="M20 20v-4h-4"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    alert: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/>',
    send: '<path d="M4 12 20 4l-6 16-3-7z"/><path d="m11 13 9-9"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 10.5 6.8-4m-6.8 7 6.8 4"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    eyeoff: '<path d="M3 3l18 18"/><path d="M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3 3.9M6.5 6.6C3.8 8.4 2 12 2 12s3.5 7 10 7a9.6 9.6 0 0 0 4.9-1.3"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
    food: '<path d="M7 3v8a2 2 0 0 0 2 2v8"/><path d="M5 3v6a2 2 0 0 0 2 2M11 3v6a2 2 0 0 1-2 2"/><path d="M17 21V3c-2 1-3 4-3 8h3"/>',
    bag: '<path d="M6 8h12l-1 12H7z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
    coffee: '<path d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M17 11h1.5a2.5 2.5 0 0 1 0 5H17"/><path d="M8 3v3M12 3v3"/>',
    camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
    route: '<circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M8 19h8.5a3.5 3.5 0 0 0 0-7h-9a3.5 3.5 0 0 1 0-7H16"/>',
    more: '<path d="M6 12h.01M12 12h.01M18 12h.01"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  };
  const ic = (name) => '<svg class="od-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
  const LOGO = '<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="4" style="fill:var(--accent)"/><path d="M8 22.5c2.5-5 7-1.5 9.5-6S21 9 24 9.5" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="0.1 4.2"/><circle cx="8" cy="22.5" r="2.4" fill="#fff"/><path d="M24 6.5a3.2 3.2 0 0 1 3.2 3.2c0 2.4-3.2 5.3-3.2 5.3s-3.2-2.9-3.2-5.3A3.2 3.2 0 0 1 24 6.5z" fill="#fff"/></svg>';

  // ============================ 状态 ============================
  const S = {
    conn: null,
    auth: null,
    user: null,
    view: null,
    params: {},
    seq: 0,
    pushNav: false,
    scroll: {},
    catalog: null,
    favs: [],
    stats: null,
    upcoming: [],
    scope: 'upcoming',
    tripsData: [],
    trip: null,
    tab: 'plan',
    checklistSub: 'todo',
    memoriesSub: 'journal',
    day: null,
    actType: 'sightseeing',
    bkType: 'flight',
    jnMood: 'happy',
    dest: null,
    destQ: '',
    destTag: '全部',
    favOnly: false,
    hotelSearch: {
      city: '京都', checkIn: '', checkOut: '', guests: 2, keyword: '',
      channel: 'all', priceRange: 'all', star: 'all', sort: 'default',
      results: [], meta: null,
    },
    hotelDetail: null,
    hotelPhotoIdx: 0,
    profileTrips: [],
    ai: {
      status: null, prompt: '', locale: 'zh-CN', result: null, model: null,
      messages: [], sending: false, editing: false, from: 'home', pane: 'chat',
      request: 0, nextId: 0, owner: null, scrollTop: 0, atBottom: true,
    },
    authMode: 'login',
    lf: { nick: '', acc: '', pw: '' },
    loginNotice: null,
    connOpen: false,
    dlg: null,
    dlgReturn: null,
    dlgReturnKey: null,
    menuOpen: false,
    createOpen: false,
    createReturn: null,
    theme: 'system',
  };

  // ============================ 工具 ============================
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const esc = (v) => String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const val = (id) => { const el = document.getElementById(id); return el ? el.value : ''; };
  const pad = (n) => String(n).padStart(2, '0');
  const money = (n) => '¥' + Number(n || 0).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
  const sum = (arr, f) => arr.reduce((s, x) => s + (Number(f(x)) || 0), 0);
  const initial = (s) => String(s || '?').trim().charAt(0).toUpperCase() || '?';
  const hue = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };

  const WD = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  function localToday() {
    const d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function addDays(s, n) {
    const d = new Date(s + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  const diffDays = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
  const validDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));
  const validDT = (s) => !Number.isNaN(new Date(s).getTime());
  function md(s) { const p = s.split('-'); return Number(p[1]) + '月' + Number(p[2]) + '日'; }
  const wd = (s) => WD[new Date(s + 'T00:00:00Z').getUTCDay()];
  const dotDate = (s) => s.slice(5).replace('-', '.');
  function fmtRange(a, b) {
    const now = String(new Date().getFullYear());
    const pre = a.slice(0, 4) !== now ? a.slice(0, 4) + '年' : '';
    if (a === b) return pre + md(a);
    return pre + md(a) + ' – ' + (b.slice(0, 4) !== a.slice(0, 4) ? b.slice(0, 4) + '年' : '') + md(b);
  }
  function fmtDT(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  const tripDays = (t) => Math.max(1, diffDays(t.startDate, t.endDate) + 1);
  function statusOf(t) {
    const today = localToday();
    if (today < t.startDate) return { k: 'upcoming', n: diffDays(today, t.startDate) };
    if (today > t.endDate) return { k: 'past', n: diffDays(t.endDate, today) };
    return { k: 'ongoing', n: diffDays(t.startDate, today) + 1 };
  }
  function statusBadge(t, onPhoto) {
    const s = statusOf(t);
    if (s.k === 'ongoing') return '<span class="badge badge-accent">旅行中 · 第 ' + s.n + ' 天</span>';
    const cls = onPhoto ? 'badge badge-photo' : 'badge';
    if (s.k === 'upcoming') return '<span class="' + cls + '">' + (s.n === 1 ? '明天出发' : s.n + ' 天后出发') + '</span>';
    return '<span class="' + cls + '">已结束</span>';
  }

  function placeOf(text) {
    const t = String(text || '').toLowerCase();
    for (const id of Object.keys(PLACES)) if (PLACES[id].some((k) => t.indexOf(k) >= 0)) return id;
    return null;
  }
  const photoOf = (text) => { const id = placeOf(text); return id ? PHOTOS[id] : null; };
  function imgHTML(p, ratio, fallback) {
    if (!p) return '<span class="ph" style="aspect-ratio:' + ratio + '" aria-hidden="true">' + esc(initial(fallback)) + '</span>';
    return '<img class="od-media od-media-cover" style="--od-ratio:' + ratio + '" src="' + p.src + '" alt="' + esc(p.alt) + '" width="' + p.w + '" height="' + p.h + '" loading="lazy" decoding="async">';
  }
  const bgStyle = (p) => (p ? ' style="background-image:url(\'' + p.src + '\')"' : '');

  function guessType(title) {
    if (/市场|夜市|小吃|火锅|串串|晚餐|午餐|咖啡|茶社|烹饪|早市|汤豆腐/.test(title)) return 'food';
    if (/自驾|高铁|机场|航班|码头/.test(title)) return 'transport';
    if (/手工艺|购物|市集/.test(title)) return 'shopping';
    if (/温泉|按摩|日落|夜景|发呆|自由/.test(title)) return 'free';
    if (/入住|酒店|民宿|客栈/.test(title)) return 'hotel';
    return 'sightseeing';
  }

  // ============================ 反馈 ============================
  let toastTimer = null;
  function toast(msg, kind) {
    const t = $('#toast');
    t.className = 'toast is-on' + (kind === 'bad' ? ' is-bad' : '');
    t.innerHTML = ic(kind === 'bad' ? 'alert' : 'check') + '<span>' + esc(msg) + '</span>';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('is-on'), kind === 'bad' ? 4000 : 2600);
  }
  function handleError(e) {
    if (!e || e.code === 'session_expired') return;
    toast(e.message || '操作没有成功,请重试', 'bad');
  }

  const BUSY = new WeakMap();
  function busy(btn, on, label) {
    if (!btn) return;
    if (on) {
      if (!BUSY.has(btn)) BUSY.set(btn, btn.innerHTML);
      btn.setAttribute('aria-busy', 'true');
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner" aria-hidden="true"></span><span>' + esc(label || '处理中…') + '</span>';
    } else {
      if (BUSY.has(btn)) { btn.innerHTML = BUSY.get(btn); BUSY.delete(btn); }
      btn.removeAttribute('aria-busy');
      btn.disabled = false;
    }
  }

  // 删除类操作:第一次点击变成「确认删除」,3 秒内再点才执行
  const ARM = new WeakMap();
  let armedEl = null;
  let armTimer = null;
  function disarm() {
    clearTimeout(armTimer);
    const b = armedEl;
    armedEl = null;
    if (!b) return;
    const o = ARM.get(b);
    if (o) {
      b.innerHTML = o.html;
      if (o.label) b.setAttribute('aria-label', o.label);
      ARM.delete(b);
    }
    b.classList.remove('is-armed');
  }
  function armed(btn, text) {
    if (btn.classList.contains('is-armed')) {
      clearTimeout(armTimer);
      armedEl = null;
      return true;
    }
    disarm();
    ARM.set(btn, { html: btn.innerHTML, label: btn.getAttribute('aria-label') });
    btn.classList.add('is-armed');
    btn.innerHTML = ic('trash') + '<span>' + esc(text || '确认删除') + '</span>';
    if (btn.hasAttribute('aria-label')) btn.setAttribute('aria-label', '再次点击' + (text || '确认删除'));
    armedEl = btn;
    armTimer = setTimeout(disarm, 3000);
    return false;
  }

  // ============================ 表单校验 ============================
  const required = (msg) => (v) => (String(v).trim() ? '' : msg);
  const positive = (msg) => (v) => {
    const n = Number(String(v).trim());
    return String(v).trim() && Number.isFinite(n) && n > 0 ? '' : msg;
  };
  const V = {
    'lf-nick': (v) => (!v.trim() ? '请输入昵称' : v.trim().length > 20 ? '昵称不能超过 20 个字' : ''),
    'lf-acc': (v) => (!v.trim() ? '请输入账号' : !PHONE_RE.test(v.trim()) && !EMAIL_RE.test(v.trim()) ? '请输入正确的手机号或邮箱' : ''),
    'lf-pw': (v) => (v.length < 6 ? '密码至少 6 位' : ''),
    'api-base': (v) => (/^https?:\/\/[^\s/]+/i.test(v.trim()) ? '' : '请输入以 http:// 或 https:// 开头的地址'),
    'tf-title': required('请填写行程名称'),
    'tf-dest': required('请填写目的地'),
    'tf-start': (v) => (validDate(v) ? '' : '请选择出发日期'),
    'tf-end': (v) => {
      if (!validDate(v)) return '请选择返回日期';
      const s = val('tf-start');
      return validDate(s) && v < s ? '返回日期不能早于出发日期' : '';
    },
    'tf-budget': (v) => (!v.trim() || (Number.isFinite(Number(v)) && Number(v) > 0) ? '' : '预算需为大于 0 的数字'),
    'act-title': required('请填写安排内容'),
    'ea-title': required('请填写安排内容'),
    'td-title': required('请填写待办内容'),
    'pr-title': required('请填写行前准备内容'),
    'doc-title': required('请填写文档名称'),
    'pk-name': (v) => (!v.trim() ? '请填写行李名称' : S.trip && S.trip.packing.some((p) => p.name === v.trim()) ? '该行李已存在' : ''),
    'bd-amount': positive('预算需为大于 0 的数字'),
    'exp-title': required('请填写花费项目'),
    'exp-amount': positive('金额需为大于 0 的数字'),
    'bk-title': required('请填写预订标题'),
    'bk-start': (v) => (!v || validDT(v) ? '' : '开始时间无效'),
    'bk-end': (v) => {
      if (!v) return '';
      if (!validDT(v)) return '结束时间无效';
      const s = val('bk-start');
      return s && v < s ? '结束时间不能早于开始时间' : '';
    },
    'jn-text': required('日记内容不能为空'),
    'mb-name': (v) => (!v.trim() ? '请填写成员名字' : v.trim().length > 20 ? '名字不超过 20 个字'
      : S.trip && S.trip.members.indexOf(v.trim()) >= 0 ? '已经在同行名单里了' : ''),
    'chat-msg': (v) => (!v.trim() ? '先描述一下旅行想法或修改要求' : v.length > 4000 ? '最多 4000 字' : ''),
  };
  const LABELS = {
    'lf-nick': '昵称', 'lf-acc': '账号', 'lf-pw': '密码', 'tf-title': '行程名称', 'tf-dest': '目的地',
    'tf-start': '出发日期', 'tf-end': '返回日期', 'tf-budget': '预算', 'exp-title': '花费项目', 'exp-amount': '金额',
    'bk-title': '预订标题', 'bk-start': '开始时间', 'bk-end': '结束时间',
  };

  function setErr(id, msg) {
    const el = document.getElementById(id);
    const er = document.getElementById(id + '-err');
    if (!el) return;
    if (msg) {
      el.setAttribute('aria-invalid', 'true');
      if (er) { er.innerHTML = ic('alert') + '<span>' + esc(msg) + '</span>'; er.hidden = false; }
    } else {
      el.removeAttribute('aria-invalid');
      if (er) { er.hidden = true; er.innerHTML = ''; }
    }
  }
  function check(id) {
    const el = document.getElementById(id);
    if (!el || !V[id]) return '';
    const msg = V[id](el.value);
    setErr(id, msg);
    return msg;
  }
  function checkAll(ids, sumId) {
    const bad = [];
    ids.forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.dataset.dirty = '1';
      const m = check(id);
      if (m) bad.push({ id, m });
    });
    const sumEl = sumId && document.getElementById(sumId);
    if (sumEl) {
      if (bad.length >= 2) {
        sumEl.innerHTML = ic('alert') + '<div><strong>还有 ' + bad.length + ' 处需要修改</strong><ul>'
          + bad.map((b) => '<li><button type="button" class="link-btn" data-act="focus-field" data-id="' + b.id + '">'
            + esc((LABELS[b.id] || '') + (LABELS[b.id] ? ':' : '') + b.m) + '</button></li>').join('')
          + '</ul></div>';
        sumEl.hidden = false;
      } else {
        sumEl.hidden = true;
        sumEl.innerHTML = '';
      }
    }
    if (bad.length) {
      const first = document.getElementById(bad[0].id);
      if (first && bad.length < 2) first.focus();
      else if (sumEl) sumEl.focus && sumEl.setAttribute('tabindex', '-1'), sumEl && sumEl.focus();
      return false;
    }
    return true;
  }
  function showFormAlert(sumId, msg) {
    const el = document.getElementById(sumId);
    if (!el) { toast(msg, 'bad'); return; }
    el.innerHTML = ic('alert') + '<span>' + esc(msg) + '</span>';
    el.hidden = false;
  }

  function fieldHTML(o) {
    const id = o.id;
    const attrs = ' id="' + id + '" aria-describedby="' + id + '-err"' + (o.attrs ? ' ' + o.attrs : '');
    let control;
    if (o.tag === 'textarea') {
      control = '<textarea class="textarea"' + attrs + (o.placeholder ? ' placeholder="' + esc(o.placeholder) + '"' : '') + '>' + esc(o.value || '') + '</textarea>';
    } else if (o.tag === 'select') {
      control = '<select class="select"' + attrs + '>' + o.options.map((op) => '<option value="' + esc(op.value) + '"' + (String(op.value) === String(o.value) ? ' selected' : '') + '>' + esc(op.label) + '</option>').join('') + '</select>';
    } else {
      control = '<input class="input" type="' + (o.type || 'text') + '"' + attrs + ' value="' + esc(o.value == null ? '' : o.value) + '"' + (o.placeholder ? ' placeholder="' + esc(o.placeholder) + '"' : '') + '>';
    }
    return '<div class="field' + (o.cls ? ' ' + o.cls : '') + '">'
      + '<label for="' + id + '"' + (o.srLabel ? ' class="sr-only"' : '') + '>' + esc(o.label) + (o.opt ? ' <span class="opt">(选填)</span>' : '') + '</label>'
      + control
      + (o.hint ? '<p class="hint">' + esc(o.hint) + '</p>' : '')
      + '<p class="err" id="' + id + '-err" hidden></p></div>';
  }

  // ============================ 主题 ============================
  function applyTheme() {
    const root = document.documentElement;
    if (S.theme === 'light' || S.theme === 'dark') root.setAttribute('data-theme', S.theme);
    else root.removeAttribute('data-theme');
  }

  // ============================ 启动与登录 ============================
  async function boot() {
    S.theme = TW.store.get('tw.theme') || 'system';
    applyTheme();
    wire();
    TW.onAuthLost((error) => {
      resetAi();
      if (!S.user) return;
      S.user = null;
      S.loginNotice = error && error.message || '登录已过期，请重新登录';
      closeDialog();
      showLogin();
    });
    S.conn = await TW.connect();
    const returned = await TW.finishSsoReturn();
    await loadAuthConfig();
    if (returned && returned.ok) { S.user = returned.user; showApp(); return; }
    if (returned) S.loginNotice = returned.message;
    if (!returned && TW.session()) {
      try {
        S.user = await TW.me();
        showApp();
        return;
      } catch (e) {
        if (e.code !== 'session_expired') S.loginNotice = e.message;
      }
    }
    if (S.conn.mode === 'demo' && !S.lf.acc) S.lf = { nick: '', acc: TW.DEMO_ACCOUNT.account, pw: TW.DEMO_ACCOUNT.password };
    showLogin();
  }

  async function loadAuthConfig() {
    try { S.auth = await TW.authConfig(); }
    catch (e) { S.auth = null; if (S.conn.mode === 'remote') S.loginNotice = e.message; }
    if (!S.auth || !S.auth.methods.password || !S.auth.methods.register) S.authMode = 'login';
  }

  function showLogin() {
    ++S.seq;
    closeMenu();
    closeCreateMenu();
    $('#boot').hidden = true;
    $('#app').hidden = true;
    const el = $('#login');
    el.innerHTML = loginHTML();
    el.hidden = false;
    document.title = (S.authMode === 'register' ? '注册' : '登录') + ' · 行程有谱';
  }

  function loginHTML() {
    const methods = S.auth && S.auth.methods || {};
    const reg = S.authMode === 'register' && methods.password && methods.register;
    const demo = S.conn && S.conn.mode === 'demo';
    const other = methods.sso || methods.huawei;
    const connection = connCardHTML();
    return '<section class="login-art">'
      + '<span class="logo">' + LOGO + '行程有谱</span>'
      + '<div><h1>把旅行安排好。</h1>'
      + '<p>规划每天的安排，整理清单、预订和开销。</p></div>'
      + '</section>'
      + '<main class="login-main"><div class="login-card">'
      + '<div class="od-stack" style="--od-gap:6px"><h2 class="h2">' + (reg ? '创建账号' : '欢迎回来') + '</h2>'
      + '<p class="muted">' + (reg ? '注册后会自动登录' : '登录后继续规划你的旅程') + '</p></div>'
      + (S.loginNotice ? '<div class="alert alert-warn" role="status">' + ic('info') + '<span>' + esc(S.loginNotice) + '</span></div>' : '')
      + (methods.password && methods.register ? '<div class="seg" role="tablist" aria-label="登录或注册">'
      + '<button type="button" role="tab" aria-selected="' + !reg + '" tabindex="' + (reg ? -1 : 0) + '" data-act="auth-mode" data-mode="login">登录</button>'
      + '<button type="button" role="tab" aria-selected="' + reg + '" tabindex="' + (reg ? 0 : -1) + '" data-act="auth-mode" data-mode="register">注册</button></div>' : '')
      + (connection ? '<div class="conn-card" id="conn-card">' + connection + '</div>' : '')
      + (demo && !reg ? '<div class="demo-hint">' + ic('info') + '<span class="od-fill">演示账号 <span class="mono">' + TW.DEMO_ACCOUNT.account + '</span> / <span class="mono">' + TW.DEMO_ACCOUNT.password + '</span></span>'
        + '<button type="button" class="btn btn-ghost" data-act="fill-demo">一键填入</button></div>' : '')
      + (methods.password ? '<div class="od-stack" style="--od-gap:16px">'
      + '<div class="alert alert-bad" id="lf-sum" role="alert" hidden></div>'
      + (reg ? fieldHTML({ id: 'lf-nick', label: '昵称', value: S.lf.nick, placeholder: '旅伴们怎么称呼你', attrs: 'maxlength="20" autocomplete="nickname" data-enter="auth-submit"' }) : '')
      + fieldHTML({ id: 'lf-acc', label: '账号', value: S.lf.acc, placeholder: '手机号或邮箱', attrs: 'autocomplete="username" inputmode="email" data-enter="auth-submit"' })
      + '<div class="field"><label for="lf-pw">密码</label><div class="pw-wrap">'
      + '<input class="input" type="password" id="lf-pw" aria-describedby="lf-pw-err" value="' + esc(S.lf.pw) + '" placeholder="至少 6 位" autocomplete="' + (reg ? 'new-password' : 'current-password') + '" data-enter="auth-submit">'
      + '<button type="button" class="icon-btn" data-act="pw-toggle" aria-pressed="false" aria-label="显示密码">' + ic('eye') + '</button></div>'
      + '<p class="err" id="lf-pw-err" hidden></p></div>'
      + '<button type="button" class="btn btn-primary btn-block" data-act="auth-submit">' + (reg ? '注册并登录' : '登录') + '</button>'
      + '</div>' : '')
      + (methods.password && other ? '<div class="or">或</div>' : '')
      + (methods.sso ? '<button type="button" class="btn ' + (!methods.password ? 'btn-primary' : 'btn-ghost') + ' btn-block" data-act="sso-login">' + ic('key') + '<span>使用 ' + esc(S.auth.sso && S.auth.sso.providerName || '统一身份认证') + ' 登录</span></button>' : '')
      + (methods.huawei ? '<button type="button" class="btn btn-ghost btn-block" data-act="huawei">' + ic('user') + '<span>华为账号登录</span></button>'
        + '<p class="hint" id="huawei-note" hidden>华为账号登录需要在鸿蒙 App 内拉起授权，网页版暂不支持，请使用其他登录方式。</p>' : '')
      + (S.auth && !methods.password && !other ? '<p class="hint" role="status">当前没有可用的登录方式，请联系管理员</p>' : '')
      + '</div></main>';
  }

  function connCardHTML() {
    const c = S.conn || {};
    if (c.mode === 'remote' && c.sameOrigin && !c.explicitBase && S.auth) return '';
    const address = location.protocol === 'file:' || c.explicitBase;
    return (c.mode === 'offline' ? '<div class="conn-row"><span class="od-fill"><strong>未连接服务</strong><span class="sub">'
      + esc('无法连接 ' + c.base.replace(/^https?:\/\//, '') + '，请稍后重试') + '</span></span></div>' : '')
      + (c.mode === 'demo' ? '<p class="hint">演示数据只保存在当前浏览器，不会同步到服务端。</p>' : '')
      + '<button type="button" class="btn btn-ghost" data-act="reconnect-login">' + ic('refresh') + '<span>重新检测</span></button>'
      + (c.mode === 'offline' ? '<button type="button" class="btn btn-ghost" data-act="use-demo">使用离线演示</button>' : '')
      + (c.mode === 'demo' ? '<button type="button" class="btn btn-ghost" data-act="leave-demo">连接真实服务</button>' : '')
      + (address && S.connOpen
        ? '<div class="conn-base">' + fieldHTML({ id: 'api-base', label: '服务地址', srLabel: true, value: c.base || TW.DEFAULT_BASE, placeholder: TW.DEFAULT_BASE, attrs: 'inputmode="url" autocomplete="off" data-enter="connect-base"' })
          + '<button type="button" class="btn" data-act="connect-base">连接</button></div>'
        : address ? '<div><button type="button" class="link-btn" data-act="conn-open">连接其他地址' + ic('right') + '</button></div>' : '');
  }

  async function afterConnect(prevKey) {
    await loadAuthConfig();
    const key = S.conn.mode + '@' + S.conn.base;
    if (prevKey === key) return false;
    S.catalog = null;
    S.trip = null;
    S.favs = [];
    resetAi();
    S.ai.status = null;
    S.lf = { nick: '', acc: '', pw: '' };
    if (TW.session()) {
      try {
        S.user = await TW.me();
        showApp();
        return true;
      } catch (e) { /* 继续走登录 */ }
    }
    if (S.conn.mode === 'demo') S.lf = { nick: '', acc: TW.DEMO_ACCOUNT.account, pw: TW.DEMO_ACCOUNT.password };
    return false;
  }

  // ============================ 应用外壳 ============================
  function showApp() {
    $('#boot').hidden = true;
    $('#login').hidden = true;
    $('#login').innerHTML = '';
    $('#app').hidden = false;
    S.loginNotice = null;
    renderChrome();
    S.pushNav = true;
    route(parseHash());
  }

  function renderChrome() {
    renderNav();
    const nick = S.user ? S.user.nickname : '';
    const me = $('#me-btn');
    me.innerHTML = '<span class="avatar">' + esc(initial(nick)) + '</span><span class="name">' + esc(nick) + '</span>' + ic('down');
    me.setAttribute('aria-label', '账号菜单:' + nick);
    if (S.menuOpen) $('#me-menu').innerHTML = menuHTML();
  }

  function renderNav() {
    const cur = NAV_OF[S.view] || 'home';
    const html = NAV.map((n) => '<button type="button" data-go="' + n.id + '"' + (cur === n.id ? ' aria-current="page"' : '') + '>' + ic(n.icon) + '<span>' + n.label + '</span></button>').join('');
    $('#nav-top').innerHTML = html;
    $('#nav-bottom').innerHTML = html;
  }

  function menuHTML() {
    const u = S.user || {};
    const c = S.conn;
    const themeBtn = (k, label, icon) => '<button type="button" data-act="theme" data-theme="' + k + '" aria-pressed="' + (S.theme === k) + '">' + ic(icon) + '<span>' + label + '</span></button>';
    return '<div class="menu-head"><span class="avatar avatar-lg">' + esc(initial(u.nickname)) + '</span><div class="od-fill"><strong>' + esc(u.nickname) + '</strong><span>' + esc(u.account) + '</span></div></div>'
      + '<div class="menu-sep"></div>'
      + '<button type="button" class="menu-item" data-act="reconnect">' + ic('refresh') + '<span>重新检测连接</span></button>'
      + '<button type="button" class="menu-item" data-act="account">' + ic('key') + '<span>账号信息</span></button>'
      + '<button type="button" class="menu-item" data-act="open-chat">' + ic('chat') + '<span>旅行问答</span></button>'
      + (u.role === 'admin' ? '<a class="menu-item" href="/admin">' + ic('monitor') + '<span>管理后台</span></a>' : '')
      + '<div class="menu-sep"></div>'
      + '<div class="menu-label">外观</div>'
      + '<div class="seg" role="group" aria-label="主题">' + themeBtn('system', '跟随系统', 'monitor') + themeBtn('light', '浅色', 'sun') + themeBtn('dark', '深色', 'moon') + '</div>'
      + '<div class="menu-sep"></div>'
      + (c.mode === 'demo' ? '<button type="button" class="menu-item" data-act="reset-demo">' + ic('refresh') + '<span>重置演示数据</span></button>' : '')
      + '<button type="button" class="menu-item danger" data-act="logout">' + ic('logout') + '<span>退出登录</span></button>';
  }
  function openMenu() {
    S.menuOpen = true;
    const m = $('#me-menu');
    m.innerHTML = menuHTML();
    m.hidden = false;
    $('#me-btn').setAttribute('aria-expanded', 'true');
  }
  function closeMenu(refocus) {
    if (!S.menuOpen) return;
    S.menuOpen = false;
    $('#me-menu').hidden = true;
    $('#me-btn').setAttribute('aria-expanded', 'false');
    if (refocus) $('#me-btn').focus();
  }

  // ============================ 路由 ============================
  function closeCreateMenu(refocus) {
    const menu = $('#create-menu');
    const trigger = S.createReturn;
    if (menu) {
      if (typeof menu.hidePopover === 'function' && menu.matches(':popover-open')) menu.hidePopover();
      menu.hidden = true;
    }
    S.createOpen = false;
    S.createReturn = null;
    if (trigger && trigger.isConnected) {
      trigger.setAttribute('aria-expanded', 'false');
      if (refocus) trigger.focus({ preventScroll: true });
    }
  }
  function openCreateMenu(trigger) {
    if (S.createOpen && S.createReturn === trigger) { closeCreateMenu(true); return; }
    closeCreateMenu();
    closeMenu();
    const menu = $('#create-menu');
    S.createOpen = true;
    S.createReturn = trigger;
    trigger.setAttribute('aria-haspopup', 'menu');
    trigger.setAttribute('aria-controls', 'create-menu');
    trigger.setAttribute('aria-expanded', 'true');
    menu.hidden = false;
    if (typeof menu.showPopover === 'function') menu.showPopover();
    const bounds = trigger.getBoundingClientRect();
    const left = Math.max(16, Math.min(bounds.right - menu.offsetWidth, window.innerWidth - menu.offsetWidth - 16));
    const below = bounds.bottom + 8;
    const top = below + menu.offsetHeight <= window.innerHeight - 16 ? below : Math.max(16, bounds.top - menu.offsetHeight - 8);
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
    const first = menu.querySelector('button');
    if (first) first.focus({ preventScroll: true });
  }
  function parseHash() {
    try {
      const raw = location.hash.replace(/^#\/?/, '');
      const [pathPart, qsPart] = raw.split('?');
      const parts = pathPart.split('/');
      const view = parts[0];
      const id = parts[1] ? decodeURIComponent(parts[1]) : null;
      const query = {};
      if (qsPart) new URLSearchParams(qsPart).forEach((v, k) => { query[k] = v; });
      if ((view === 'trip' || view === 'dest' || view === 'hotel') && id) return { view, params: { id, ...query } };
      if (['home', 'trips', 'dests', 'hotels', 'profile', 'ai'].indexOf(view) >= 0) return { view, params: query };
    } catch (e) { /* 地址格式错误时仍可进入首页。 */ }
    return { view: 'home', params: {} };
  }
  const hashOf = (view, params) => '#/' + view + (params && params.id ? '/' + encodeURIComponent(params.id) : '');

  function go(view, params) {
    if (!LOADERS[view]) return Promise.resolve();
    if (view === 'ai' && S.view && S.view !== 'ai') S.ai.from = S.view === 'trips' ? 'trips' : 'home';
    const next = { view, params: params || {} };
    if (S.view) S.scroll[hashOf(S.view, S.params)] = window.scrollY;
    const returning = (S.view === 'trip' && view === 'trips') || (S.view === 'dest' && view === 'dests') || (S.view === 'hotel' && view === 'hotels');
    S.pushNav = !returning;
    const h = hashOf(view, next.params);
    try {
      if (location.hash !== h) window.history.pushState(null, '', h);
    } catch (e) { /* 内嵌预览可能限制地址更新，界面仍正常切换。 */ }
    return route(next);
  }

  const LOADERS = {
    home: loadHome,
    trips: loadTrips,
    trip: loadTrip,
    dests: loadDests,
    dest: loadDest,
    hotels: loadHotels,
    hotel: loadHotelDetail,
    profile: loadProfile,
    ai: loadAi,
  };

  async function route(next) {
    if (!S.user) return;
    const r = next || (S.view ? { view: S.view, params: S.params } : parseHash());
    const isPush = S.pushNav;
    S.pushNav = false;
    const seq = ++S.seq;
    if (r.view === 'trip' && (!S.trip || S.trip.id !== r.params.id)) {
      S.tab = 'plan';
      S.day = null;
    }
    S.view = r.view;
    S.params = r.params;
    closeMenu();
    closeCreateMenu();
    disarm();
    renderNav();
    const main = $('#main');
    main.setAttribute('aria-busy', 'true');
    const skelTimer = setTimeout(() => { if (seq === S.seq) main.innerHTML = skeleton(r.view); }, 300);
    let html;
    try {
      html = await LOADERS[r.view](r.params);
    } catch (e) {
      if (e.code === 'session_expired') { clearTimeout(skelTimer); return; }
      html = errorHTML(e);
    }
    clearTimeout(skelTimer);
    if (seq !== S.seq) return;
    main.removeAttribute('aria-busy');
    main.innerHTML = '<div class="view-enter">' + html + '</div>';
    document.title = (r.view === 'trip' && S.trip ? S.trip.title : r.view === 'dest' && S.dest ? S.dest.name : r.view === 'hotel' && S.hotelDetail ? S.hotelDetail.name : TITLES[r.view]) + ' · 行程有谱';
    const key = hashOf(r.view, r.params);
    if (!isPush && S.scroll[key] != null) {
      window.scrollTo(0, S.scroll[key]);
    } else {
      window.scrollTo(0, 0);
      if (isPush) main.focus({ preventScroll: true });
    }
  }

  function skeleton(view) {
    if (view === 'trip' || view === 'dest') {
      return '<div class="skel" style="height:320px;border-radius:0"></div><div class="wrap" style="padding-top:32px"><div class="od-stack" style="--od-gap:14px">'
        + '<div class="skel" style="height:64px"></div><div class="skel skel-line" style="width:60%"></div><div class="skel skel-line" style="width:40%"></div><div class="skel" style="height:200px"></div></div></div>';
    }
    return '<div class="wrap"><div class="od-stack" style="--od-gap:12px;padding-top:36px"><div class="skel skel-line" style="width:120px"></div><div class="skel" style="height:40px;width:min(420px,80%)"></div></div>'
      + '<div class="od-grid cards" style="margin-top:32px">' + '<div class="skel" style="height:300px"></div>'.repeat(3) + '</div></div>';
  }

  function errorHTML(e) {
    const nf = e && e.status === 404;
    return '<div class="wrap error-page"><div class="empty">' + ic('alert')
      + '<h2 class="h3">' + (nf ? '没有找到这个内容' : '加载失败') + '</h2>'
      + '<p>' + esc(e && e.message ? e.message : '请稍后再试') + '</p>'
      + '<div class="od-cluster" style="justify-content:center">'
      + (nf ? '' : '<button type="button" class="btn btn-primary" data-act="retry">' + ic('refresh') + '<span>重试</span></button>')
      + '<button type="button" class="btn btn-ghost" data-go="home">回到首页</button></div></div></div>';
  }

  async function catalog() {
    if (!S.catalog) S.catalog = (await TW.get('/api/destinations')).destinations;
    return S.catalog;
  }

  // ============================ 首页 ============================
  async function loadHome() {
    const res = await Promise.all([
      TW.get('/api/stats'),
      TW.get('/api/trips?scope=upcoming'),
      TW.get('/api/favorites'),
      catalog(),
    ]);
    S.stats = res[0].stats;
    S.upcoming = res[1].trips;
    S.favs = res[2].ids;
    return homeHTML();
  }

  function greeting() {
    const h = new Date().getHours();
    if (h < 6) return '夜深了';
    if (h < 11) return '早上好';
    if (h < 13) return '中午好';
    if (h < 18) return '下午好';
    return '晚上好';
  }

  function homeHTML() {
    const next = S.upcoming[0];
    const today = localToday();
    let line = '还没有计划中的旅程,挑一个目的地开始吧。';
    if (next) {
      const s = statusOf(next);
      line = s.k === 'ongoing' ? '「' + next.title + '」进行中,今天是第 ' + s.n + ' 天。' : '距离「' + next.title + '」出发还有 ' + s.n + ' 天。';
    }
    const st = S.stats || {};
    const stat = (icon, k, v, unit) => '<div class="stat"><span class="k">' + k + '</span><span class="v">' + v + (unit ? '<small>' + unit + '</small>' : '') + '</span></div>';
    const rest = S.upcoming.slice(1);
    const favDests = (S.catalog || []).filter((d) => S.favs.indexOf(d.id) >= 0);
    const tiles = favDests.length ? favDests : (S.catalog || []).slice(0, 3);
    return '<div class="wrap">'
      + '<section class="page-head"><div class="od-stack"><span class="eyebrow">' + md(today) + ' · ' + wd(today) + '</span>'
      + '<h1 class="h1">' + greeting() + ',' + esc(S.user.nickname) + '</h1><p class="lead">' + esc(line) + '</p></div>'
      + '<button type="button" class="btn btn-primary" data-act="new-trip" aria-haspopup="menu" aria-expanded="false">' + ic('plus') + '<span>创建行程</span></button></section>'
      + '<section class="section" aria-label="下一段旅程">' + passHTML(next) + '</section>'
      + '<section class="section" aria-labelledby="h-stats"><div class="section-head"><h2 class="h2" id="h-stats">旅行足迹</h2></div>'
      + '<div class="stats">'
      + stat('suitcase', '行程', st.trips || 0, '段')
      + stat('pin', '去过的目的地', st.visitedDestinations || 0, '个')
      + stat('calendar', '已旅行', st.traveledDays || 0, '天')
      + stat('checks', '未完成待办', st.openTodos || 0, '项')
      + stat('heart', '收藏', st.favorites || 0, '个')
      + stat('wallet', '累计花费', '<span class="od-nowrap">' + money(st.totalSpent) + '</span>', '')
      + '</div></section>'
      + (rest.length ? '<section class="section" aria-labelledby="h-next"><div class="section-head"><h2 class="h2" id="h-next">接下来</h2>'
        + '<button type="button" class="link-btn" data-go="trips">全部行程' + ic('right') + '</button></div>'
        + '<div class="card card-pad" style="padding-block:8px"><div class="row-list">' + rest.map(rowTripHTML).join('') + '</div></div></section>' : '')
      + '<section class="section" aria-labelledby="h-fav"><div class="section-head"><h2 class="h2" id="h-fav">' + (favDests.length ? '你收藏的目的地' : '热门目的地') + '</h2>'
      + '<button type="button" class="link-btn" data-go="dests">浏览全部' + ic('right') + '</button></div>'
      + '<div class="tiles od-rail">' + tiles.map(tileHTML).join('') + '</div></section>'
      + '</div>';
  }

  function passHTML(t) {
    if (!t) {
      return '<article class="pass pass-empty"><div class="pass-main"><span class="eyebrow">下一段旅程</span>'
        + '<h2 class="pass-title">还没有计划中的旅程</h2><p class="muted">从目的地挑一条推荐路线,或者让 AI 先帮你排一版。</p>'
        + '<div class="od-cluster"><button type="button" class="btn btn-primary" data-act="new-trip" aria-haspopup="menu" aria-expanded="false">' + ic('plus') + '<span>创建行程</span></button>'
        + '<button type="button" class="btn btn-ghost" data-go="dests">' + ic('compass') + '<span>看看目的地</span></button></div></div></article>';
    }
    const p = photoOf(t.destination);
    const s = statusOf(t);
    const doneTodos = t.todos.filter((x) => x.done).length;
    const donePack = t.packing.filter((x) => x.done).length;
    const spent = sum(t.expenses, (e) => e.amount);
    const prog = (label, a, b, over) => '<div class="od-cell"><span class="lbl"><span>' + label + '</span><b>' + a + '</b></span>'
      + '<span class="bar' + (over ? ' is-over' : '') + '"><i style="--p:' + (b ? Math.min(1, b).toFixed(3) : 0) + '"></i></span></div>';
    return '<article class="pass">'
      + '<div class="pass-photo"' + bgStyle(p) + (p ? ' role="img" aria-label="' + esc(p.alt) + '"' : '') + '>' + statusBadge(t, true) + '</div>'
      + '<div class="pass-main">'
      + '<div class="pass-route"><div class="od-cell"><span class="code">' + dotDate(t.startDate) + '</span><span class="city">出发 · ' + wd(t.startDate) + '</span></div>'

      + '<div class="od-cell" style="text-align:right"><span class="code">' + dotDate(t.endDate) + '</span><span class="city">返回 · ' + wd(t.endDate) + '</span></div></div>'
      + '<h2 class="pass-title">' + esc(t.title) + '</h2>'
      + '<div class="pass-meta"><div class="od-cell"><span>目的地</span><span class="od-truncate">' + esc(t.destination) + '</span></div>'
      + '<div class="od-cell"><span>天数</span><span>' + tripDays(t) + ' 天</span></div>'
      + '<div class="od-cell"><span>同行</span><span>' + (t.members.length ? t.members.length + ' 人' : '独自出发') + '</span></div></div>'
      + '<div class="pass-prog">'
      + prog('待办', doneTodos + '/' + t.todos.length, t.todos.length ? doneTodos / t.todos.length : 0)
      + prog('行李', donePack + '/' + t.packing.length, t.packing.length ? donePack / t.packing.length : 0)
      + prog('预算', t.budget ? Math.round((spent / t.budget) * 100) + '%' : '未设', t.budget ? spent / t.budget : 0, t.budget && spent > t.budget)
      + '</div></div>'
      + '<div class="pass-stub"><div class="countdown">'
      + (s.k === 'ongoing'
        ? '<span class="big">D' + s.n + '</span><span class="unit">旅行进行中</span>'
        : '<span class="big">' + s.n + '</span><span class="unit">' + (s.n === 1 ? '天后 · 明天出发' : '天后出发') + '</span>')
      + '</div>'
      + '<button type="button" class="btn btn-primary" data-go="trip" data-id="' + esc(t.id) + '"><span>查看行程</span>' + ic('arrow') + '</button></div>'
      + '</article>';
  }

  function rowTripHTML(t) {
    const p = photoOf(t.destination);
    return '<div class="row-item"><button type="button" class="row-link" data-go="trip" data-id="' + esc(t.id) + '">'
      + '<span class="thumb">' + (p ? '<img class="od-media od-media-cover" style="--od-ratio:1/1" src="' + p.src + '" alt="" width="64" height="64" loading="lazy">' : '<span class="ph" style="width:100%;height:100%">' + esc(initial(t.destination)) + '</span>') + '</span>'
      + '<span class="od-fill"><b class="od-truncate">' + esc(t.title) + '</b><span class="muted small od-truncate">' + esc(t.destination) + ' · ' + fmtRange(t.startDate, t.endDate) + ' · ' + tripDays(t) + ' 天</span></span>'
      + statusBadge(t, false) + '</button></div>';
  }

  function tileHTML(d) {
    return '<button type="button" class="tile" data-go="dest" data-id="' + esc(d.id) + '">'
      + imgHTML(PHOTOS[d.id], '4/3', d.name)
      + '<span class="cap"><b>' + esc(d.name) + '</b><span>' + esc(d.region) + ' · 建议 ' + d.suggestedDays + ' 天</span></span></button>';
  }

  // ============================ 行程列表 ============================
  async function fetchTrips() {
    const d = await TW.get('/api/trips' + (S.scope === 'all' ? '' : '?scope=' + S.scope));
    let trips = d.trips;
    if (S.scope === 'all') trips = trips.slice().sort((a, b) => b.startDate.localeCompare(a.startDate));
    S.tripsData = trips;
  }
  async function loadTrips() {
    await fetchTrips();
    return tripsHTML();
  }
  function tripsHTML() {
    const scopeBtn = (k, label) => '<button type="button" data-act="scope" data-scope="' + k + '" aria-pressed="' + (S.scope === k) + '">' + label + '</button>';
    return '<div class="wrap"><section class="page-head"><div class="od-stack"><span class="eyebrow">我的行程</span><h1 class="h1">我的行程</h1></div>'
      + '<button type="button" class="btn btn-primary" data-act="new-trip" aria-haspopup="menu" aria-expanded="false">' + ic('plus') + '<span>创建行程</span></button></section>'
      + '<div style="margin-top:24px"><div class="seg" role="group" aria-label="筛选行程">' + scopeBtn('upcoming', '即将出发') + scopeBtn('past', '已结束') + scopeBtn('all', '全部') + '</div></div>'
      + '<div id="trips-body" style="margin-top:24px" aria-live="polite">' + tripsBody() + '</div></div>';
  }
  function tripsBody() {
    const list = S.tripsData;
    if (!list.length) {
      const msg = S.scope === 'past' ? ['还没有已结束的行程', '旅行回来后,行程会出现在这里。'] : ['还没有计划中的行程', '新建一个,或者从目的地的推荐路线开始。'];
      return '<div class="empty">' + ic('suitcase') + '<h2 class="h3">' + msg[0] + '</h2><p>' + msg[1] + '</p>'
        + '<div class="od-cluster" style="justify-content:center"><button type="button" class="btn btn-primary" data-act="new-trip" aria-haspopup="menu" aria-expanded="false">' + ic('plus') + '<span>创建行程</span></button>'
        + '<button type="button" class="btn btn-ghost" data-go="dests">看看目的地</button></div></div>';
    }
    return '<div class="od-grid cards">' + list.map(tripCard).join('')
      + (S.scope !== 'past' ? '<button type="button" class="trip-card-new" data-act="new-trip" aria-haspopup="menu" aria-expanded="false">' + ic('plus') + '<span>创建行程</span></button>' : '')
      + '</div>';
  }
  function tripCard(t) {
    const p = photoOf(t.destination);
    const spent = sum(t.expenses, (e) => e.amount);
    return '<button type="button" class="card trip-card hover-lift" data-go="trip" data-id="' + esc(t.id) + '">'
      + '<span class="media">' + imgHTML(p, '16/10', t.destination) + statusBadge(t, true) + '</span>'
      + '<span class="body"><span class="title od-clamp-2">' + esc(t.title) + '</span>'
      + '<span class="sub">' + ic('pin') + '<span class="od-truncate">' + esc(t.destination) + '</span></span>'
      + '<span class="sub">' + ic('calendar') + '<span>' + fmtRange(t.startDate, t.endDate) + ' · ' + tripDays(t) + ' 天</span></span>'
      + '<span class="foot"><span>' + ic('list') + t.activities.length + ' 项安排</span>'
      + (t.members.length ? '<span>' + ic('users') + t.members.length + ' 人</span>' : '')
      + (spent ? '<span>' + ic('wallet') + money(spent) + '</span>' : '')
      + '</span></span></button>';
  }

  // ============================ 行程详情 ============================
  async function loadTrip(params) {
    const res = await Promise.all([TW.get('/api/trips/' + encodeURIComponent(params.id)), catalog().catch(() => null)]);
    S.trip = res[0].trip;
    return tripHTML();
  }
  const tp = (sub) => '/api/trips/' + encodeURIComponent(S.trip.id) + (sub || '');

  function tripHTML() {
    const t = S.trip;
    const p = photoOf(t.destination);
    const sel = TABS.find((x) => x.id === S.tab) || TABS[0];
    return '<section class="hero trip-hero"' + bgStyle(p) + '><div class="wrap">'
      + '<div class="hero-top"><button type="button" class="back-btn" data-go="trips">' + ic('left') + '<span>我的行程</span></button>'
      + '<div class="hero-actions"><button type="button" class="btn btn-on-photo" data-act="share-trip">' + ic('share') + '<span>分享</span></button><button type="button" class="btn btn-on-photo" data-act="edit-trip">' + ic('edit') + '<span>编辑</span></button>'
      + '<button type="button" class="btn btn-on-photo btn-icon" data-act="delete-trip" aria-label="删除行程">' + ic('trash') + '</button></div></div>'
      + '<div id="trip-hero-meta">' + heroMetaHTML() + '</div></div></section>'
      + '<div class="wrap"><div class="trip-summary" id="trip-summary">' + summaryHTML() + '</div></div>'
      + '<div class="tabs"><div class="wrap"><div class="od-rail" role="tablist" aria-label="行程内容" id="trip-tabs">' + tabsHTML() + '</div></div></div>'
      + '<div class="wrap"><section class="panel" id="trip-panel" role="tabpanel" aria-labelledby="tab-' + sel.id + '">' + panelHTML() + '</section></div>';
  }

  function heroMetaHTML() {
    const t = S.trip;
    return statusBadge(t, true)
      + '<h1 style="margin-top:12px">' + esc(t.title) + '</h1>'
      + '<div class="meta"><span>' + ic('pin') + esc(t.destination) + '</span><span>' + ic('calendar') + fmtRange(t.startDate, t.endDate) + '</span>'
      + '<span>' + ic('clock') + tripDays(t) + ' 天</span>' + (t.members.length ? '<span>' + ic('users') + esc(t.members.join('、')) + '</span>' : '') + '</div>'
      + (t.note ? '<p class="note">' + esc(t.note) + '</p>' : '');
  }

  function counts() {
    const t = S.trip;
    const prepCnt = Array.isArray(t.prep) ? t.prep.filter((x) => !x.done).length : 0;
    const docCnt = Array.isArray(t.documents) ? t.documents.length : 0;
    return {
      plan: t.activities.length,
      book: t.bookings.length,
      checklist: t.todos.filter((x) => !x.done).length + t.packing.length + prepCnt + docCnt,
      budget: t.expenses.length,
      memories: t.journal.length,
      members: t.members.length,
    };
  }
  function tabsHTML() {
    const c = counts();
    return TABS.map((x) => '<button type="button" class="tab" role="tab" id="tab-' + x.id + '" aria-controls="trip-panel" aria-selected="' + (S.tab === x.id) + '" tabindex="' + (S.tab === x.id ? 0 : -1) + '" data-act="tab" data-tab="' + x.id + '">'
      + ic(x.icon) + '<span>' + x.label + '</span>' + (c[x.id] ? '<span class="cnt" data-cnt="' + x.id + '">' + c[x.id] + '</span>' : '<span class="cnt" data-cnt="' + x.id + '" hidden></span>') + '</button>').join('');
  }

  function summaryHTML() {
    const t = S.trip;
    const doneA = t.activities.filter((x) => x.done).length;
    const doneT = t.todos.filter((x) => x.done).length;
    const doneP = t.packing.filter((x) => x.done).length;
    const spent = sum(t.expenses, (e) => e.amount);
    const card = (tab, sub, k, v, p, over) => '<button type="button" class="sum-card" data-act="tab" data-tab="' + tab + '"' + (sub ? ' data-sub="' + sub + '"' : '') + '><span class="k">' + k + '</span>'
      + '<span class="v">' + v + '</span><span class="bar' + (over ? ' is-over' : '') + '"><i style="--p:' + Math.min(1, p || 0).toFixed(3) + '"></i></span></button>';
    return card('plan', '', '安排完成', doneA + '<small> / ' + t.activities.length + '</small>', t.activities.length ? doneA / t.activities.length : 0)
      + card('checklist', 'todo', '待办', doneT + '<small> / ' + t.todos.length + '</small>', t.todos.length ? doneT / t.todos.length : 0)
      + card('checklist', 'pack', '行李', doneP + '<small> / ' + t.packing.length + '</small>', t.packing.length ? doneP / t.packing.length : 0)
      + card('budget', '', '花费', '<span class="od-nowrap">' + money(spent) + '</span>' + (t.budget ? '<small> / ' + money(t.budget) + '</small>' : '<small> 未设预算</small>'),
        t.budget ? spent / t.budget : 0, t.budget && spent > t.budget);
  }

  function panelHTML() {
    switch (S.tab) {
      case 'book': return bookPanel();
      case 'checklist': return checklistPanel();
      case 'todo': S.tab = 'checklist'; S.checklistSub = 'todo'; return checklistPanel();
      case 'pack': S.tab = 'checklist'; S.checklistSub = 'pack'; return checklistPanel();
      case 'budget': return budgetPanel();
      case 'memories': return memoriesPanel();
      case 'journal': S.tab = 'memories'; S.memoriesSub = 'journal'; return memoriesPanel();
      case 'members': return membersPanel();
      default: return planPanel();
    }
  }

  function focusKey(el) {
    if (!el || el === document.body || !el.closest) return null;
    if (el.id) return '#' + CSS.escape(el.id);
    if (el.dataset && el.dataset.act) {
      let k = '[data-act="' + el.dataset.act + '"]';
      ['id', 'tab', 'day', 'i', 'mood', 'type'].forEach((a) => { if (el.dataset[a] != null) k += '[data-' + a + '="' + CSS.escape(el.dataset[a]) + '"]'; });
      return k;
    }
    return null;
  }

  function refreshTrip(opts) {
    opts = opts || {};
    if (S.view !== 'trip' || !S.trip) return;
    const panel = $('#trip-panel');
    if (!panel) return;
    const vals = {};
    $$('input, textarea, select', panel).forEach((i) => { if (i.id) vals[i.id] = i.value; });
    const fk = opts.focus || focusKey(document.activeElement);
    $('#trip-summary').innerHTML = summaryHTML();
    $('#trip-hero-meta').innerHTML = heroMetaHTML();
    const c = counts();
    $$('[data-cnt]').forEach((el) => { const n = c[el.dataset.cnt]; el.textContent = n || ''; el.hidden = !n; });
    panel.innerHTML = panelHTML();
    const clear = opts.clear || [];
    Object.keys(vals).forEach((id) => {
      if (clear.indexOf(id) >= 0) return;
      const i = document.getElementById(id);
      if (i) i.value = vals[id];
    });
    if (fk) {
      const t = document.querySelector(fk);
      if (t) t.focus({ preventScroll: true });
    }
  }

  function switchTab(tab, sub) {
    if (tab === 'todo' || tab === 'pack') { sub = tab; tab = 'checklist'; }
    else if (tab === 'journal') { sub = 'journal'; tab = 'memories'; }
    if (!TABS.some((x) => x.id === tab)) return;
    disarm();
    S.tab = tab;
    if (tab === 'checklist' && sub) S.checklistSub = sub;
    if (tab === 'memories' && sub) S.memoriesSub = sub;
    $$('#trip-tabs .tab').forEach((b) => {
      const on = b.dataset.tab === tab;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    const panel = $('#trip-panel');
    panel.setAttribute('aria-labelledby', 'tab-' + tab);
    panel.innerHTML = panelHTML();
    const sumEl = $('#trip-summary');
    const topH = $('.topbar').offsetHeight;
    const anchor = sumEl.getBoundingClientRect().bottom + window.scrollY - topH + 8;
    if (window.scrollY > anchor) window.scrollTo(0, anchor);
    const btn = $('#tab-' + tab);
    if (btn) btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  const emptySm = (icon, title, text) => '<div class="empty empty-sm">' + ic(icon) + '<p class="h3">' + title + '</p>' + (text ? '<p class="small">' + text + '</p>' : '') + '</div>';
  const checkHTML = (on, act, id, label) => '<button type="button" class="check" role="checkbox" aria-checked="' + Boolean(on) + '" data-act="' + act + '" data-id="' + esc(id) + '" aria-label="' + esc(label) + '"><span class="box">' + ic('check') + '</span></button>';
  const delBtn = (act, id, label) => '<button type="button" class="icon-btn" data-act="' + act + '" data-id="' + esc(id) + '" aria-label="' + esc(label) + '">' + ic('trash') + '</button>';
  const progressHead = (label, a, b) => '<div class="progress-head"><span class="label">' + label + '</span><span class="num">' + a + '<small> / ' + b + '</small></span></div>'
    + '<span class="bar" style="margin-bottom:20px"><i style="--p:' + (b ? (a / b).toFixed(3) : 0) + '"></i></span>';

  // ---------- 安排 ----------
  function curDay() {
    const t = S.trip;
    const n = tripDays(t);
    if (S.day === 'out') return t.activities.some((a) => a.dayIndex >= n) ? 'out' : 0;
    if (S.day == null) {
      const s = statusOf(t);
      S.day = s.k === 'ongoing' ? Math.min(n - 1, s.n - 1) : 0;
    }
    return Math.min(Math.max(0, S.day), n - 1);
  }
  const byTime = (a, b) => {
    const at = String(a.time || '99:99'), bt = String(b.time || '99:99');
    return at === bt ? 0 : at.localeCompare(bt);
  };
  const dayDate = (day) => (S.trip && typeof day === 'number' && day >= 0 ? addDays(S.trip.startDate, day) : localToday());

  function planPanel() {
    const t = S.trip;
    const n = tripDays(t);
    const day = curDay();
    S.day = day;
    const outside = t.activities.filter((a) => a.dayIndex >= n);
    let chips = '';
    for (let i = 0; i < n; i++) {
      const date = addDays(t.startDate, i);
      const cnt = actsForDay(t, i, true).filter((a) => a.dayIndex === i).length;
      chips += '<button type="button" class="day-chip" data-act="day" data-day="' + i + '" aria-pressed="' + (day === i) + '"><b>D' + (i + 1) + '</b><span>' + dotDate(date) + ' ' + wd(date) + (cnt ? ' · ' + cnt + ' 项' : '') + '</span></button>';
    }
    if (outside.length) chips += '<button type="button" class="day-chip" data-act="day" data-day="out" aria-pressed="' + (day === 'out') + '"><b>日期外</b><span>' + outside.length + ' 项</span></button>';

    const list = day === 'out' ? actsForDay(t, day, true) : orderedForDay(t, day);
    const own = day === 'out' ? list : list.filter((a) => a.dayIndex === day);
    const done = list.filter((a) => a.done).length;
    const date = day === 'out' ? null : addDays(t.startDate, day);
    const conflicts = conflictsForDay(t, day);
    const items = list.map((a, idx) => timelineItemHTML(t, a, day, own, idx)).join('');

    const swap = day !== 'out' && n > 1 ? daySwapHTML(day, n) : '';
    const main = '<div class="section-head"><div><h2 class="h2">' + (day === 'out' ? '日期范围外的安排' : '第 ' + (day + 1) + ' 天') + '</h2>'
      + '<p class="muted small">' + (date ? md(date) + ' ' + wd(date) : '这些安排的天数超出了当前行程日期,可以编辑行程把日期放宽') + '</p></div>'
      + '<div class="od-cluster" style="--od-gap:8px;align-items:center">' + swap
      + (list.length ? '<span class="badge' + (done === list.length ? ' badge-ok' : '') + '">' + done + '/' + list.length + ' 已完成</span>' : '') + '</div></div>'
      + conflictBannerHTML(conflicts)
      + (list.length ? '<div class="timeline">' + items + '</div>' : emptySm('list', '这一天还空着', '在右侧添加安排,或者点推荐路线里的地点。'));

    let aside = '';
    if (day !== 'out') {
      aside = '<div class="add-box"><h3 class="h3">添加到第 ' + (day + 1) + ' 天</h3>'
        + '<div class="node-types od-cluster" role="group" aria-label="路线点类型">'
        + planningActTypes().map((k) => '<button type="button" class="chip" data-act="act-type" data-type="' + k + '" aria-pressed="' + (S.actType === k) + '">' + ic(TYPE[k].icon) + TYPE[k].label + '</button>').join('')
        + '</div>'
        + '<div class="alert alert-bad" id="act-sum" role="alert" hidden></div>'
        + '<div id="act-fields">' + activityFieldsHTML('act', S.actType, day, null) + '</div>'
        + '<button type="button" class="btn btn-primary btn-block" data-act="add-activity">' + ic('plus') + '<span>添加安排</span></button></div>'
        + suggestHTML(day);
    }
    return '<div class="days od-rail" aria-label="选择第几天">' + chips + '</div>'
      + '<datalist id="dl-trip-places">' + savedPlaces(t).map((n) => '<option value="' + esc(n) + '"></option>').join('') + '</datalist>'
      + '<div class="panel-grid"><div>' + main + '</div><aside>' + aside + '</aside></div>';
  }

  function daySwapHTML(day, n) {
    const opts = [];
    for (let i = 0; i < n; i++) if (i !== day) opts.push('<option value="' + i + '">第 ' + (i + 1) + ' 天</option>');
    return '<div class="day-swap"><label class="sr-only" for="day-swap-target">交换到哪一天</label>'
      + '<select class="select" id="day-swap-target" aria-label="交换到哪一天">' + opts.join('') + '</select>'
      + '<button type="button" class="btn btn-ghost" data-act="swap-day" data-day="' + day + '">与所选日交换</button></div>';
  }

  function conflictBannerHTML(conflicts) {
    if (!conflicts.length) return '';
    return '<div class="conflict-banner" role="status">' + ic('alert')
      + '<div><strong>有 ' + conflicts.length + ' 处时间可能重叠</strong><ul>'
      + conflicts.map((c) => '<li>' + esc(c.message || ('「' + (c.first && c.first.title || '') + '」与「' + (c.second && c.second.title || '') + '」时间重叠')) + '</li>').join('')
      + '</ul></div></div>';
  }

  function ticketSummaryHTML(info) {
    if (!info) return '';
    const parts = [];
    if (info.price != null && String(info.price) !== '') parts.push('<span>' + ic('ticket') + esc((info.currency || 'CNY') + ' ' + info.price) + '</span>');
    if (info.validFrom || info.validUntil) {
      const from = info.validFrom ? md(String(info.validFrom).slice(0, 10)) : '不限';
      const until = info.validUntil ? md(String(info.validUntil).slice(0, 10)) : '不限';
      parts.push('<span>' + ic('calendar') + '有效期 ' + esc(from) + ' – ' + esc(until) + '</span>');
    }
    if (info.reservationRequired) parts.push('<span>' + ic('clock') + '需提前 ' + esc(info.reservationAdvanceDays || 1) + ' 天预约</span>');
    return parts.join('');
  }

  function timelineItemHTML(t, a, day, own, index) {
    const type = TYPE[a.type] ? a.type : 'sightseeing';
    const linked = day !== 'out' && a.dayIndex !== day;
    const ownIdx = own.indexOf(a);
    const canMove = day !== 'out' && ownIdx >= 0;
    const moveBtns = canMove && !linked
      ? '<button type="button" class="icon-btn" data-act="move-act-up" data-id="' + esc(a.id) + '"' + (ownIdx === 0 ? ' disabled' : '') + ' aria-label="上移:' + esc(a.title) + '">' + ic('left') + '</button>'
        + '<button type="button" class="icon-btn" data-act="move-act-down" data-id="' + esc(a.id) + '"' + (ownIdx === own.length - 1 ? ' disabled' : '') + ' aria-label="下移:' + esc(a.title) + '">' + ic('right') + '</button>'
      : '';

    const linkTag = linked ? '<span class="tag is-linked-tag">' + ic('route') + '来自第 ' + (a.dayIndex + 1) + ' 天</span>' : '';
    const gotoBtn = linked
      ? '<button type="button" class="icon-btn" data-act="day" data-day="' + a.dayIndex + '" aria-label="跳转到第 ' + (a.dayIndex + 1) + ' 天">' + ic('arrow') + '</button>'
      : '';

    let meta = '';
    if (type === 'location') {
      meta = '<div class="tl-sub-tags">' + (a.locationTag ? '<span class="tag" style="--dot:var(--t-location)">' + ic('pin') + esc(locLabel(a.locationTag)) + '</span>' : '')
        + (a.address ? '<span>' + ic('pin') + esc(a.address) + '</span>' : '') + '</div>';
    } else if (type === 'transport') {
      const r = txn(a);
      const timing = transportForDay(t, a, day);
      const isRail = typeof P.isRailActivity === 'function' && P.isRailActivity(a);
      const copyText = isRail && typeof P.railCopyText === 'function' ? P.railCopyText(t, a) : '';
      const railUrl = P.RAIL_OFFICIAL_URL || 'https://www.12306.cn/';
      const railDisclaimer = P.RAIL_DISCLAIMER || '时刻与车次信息由用户手动录入，仅供参考，请以中国铁路 12306 官方发布为准。本平台仅提供中立官方跳转，不提供代购、抢票、数据抓取或账号代登服务。';
      const railCard = isRail
        ? '<div class="rail-12306-card" role="region" aria-label="12306 官方中立跳转">'
          + '<div class="rail-12306-head">' + ic('train') + '<strong>中国铁路 12306 官方购票引导</strong></div>'
          + '<div class="rail-12306-actions">'
          + '<button type="button" class="btn btn-ghost" data-act="copy-rail" data-text="' + esc(copyText) + '">' + ic('copy') + '<span>复制站名与车次</span></button>'
          + '<a class="btn btn-primary" href="' + esc(railUrl) + '" target="_blank" rel="noopener noreferrer">' + ic('arrow') + '<span>前往 12306 官方购票</span></a>'
          + '</div>'
          + '<p class="rail-12306-disclaimer">' + esc(railDisclaimer) + '</p>'
          + '</div>'
        : '';
      meta = '<div class="tl-route">'
        + (r.from ? '<span class="endpoint">' + esc(r.from) + '</span><span class="leg">' + ic('arrow') + '</span>' : '')
        + (r.to ? '<span class="endpoint">' + esc(r.to) + '</span>' : '')
        + (a.vehicleNumber ? '<span class="leg">' + ic('train') + esc(a.vehicleNumber) + '</span>' : '') + '</div>'
        + (timing ? '<div class="tl-meta"><span>' + ic('clock') + esc(timing) + '</span></div>' : '')
        + railCard;
    } else if (type === 'hotel') {
      meta = '<div class="tl-meta">'
        + (a.address ? '<span>' + ic('pin') + esc(a.address) + '</span>' : '')
        + (a.checkInTime ? '<span>' + ic('clock') + '入住 ' + esc(a.checkInTime) + '</span>' : '')
        + (a.checkOutTime ? '<span>退房 ' + esc(a.checkOutTime) + '</span>' : '') + '</div>';
    } else if (type === 'sightseeing') {
      const tk = ticketSummaryHTML(a.ticketInfo);
      meta = (a.address ? '<div class="tl-meta"><span>' + ic('pin') + esc(a.address) + '</span></div>' : '')
        + (tk ? '<details class="ticket-box"><summary>' + ic('ticket') + '门票信息</summary><div class="ticket-body"><span>' + tk + '</span></div></details>' : '');
    } else {
      meta = a.address ? '<div class="tl-meta"><span>' + ic('pin') + esc(a.address) + '</span></div>' : '';
    }

    return '<div class="tl-item' + (a.done ? ' is-done' : '') + (linked ? ' is-linked' : '') + '" style="--dot:var(--t-' + type + ')" data-activity-id="' + esc(a.id) + '">'
      + '<span class="time' + (a.time ? '' : ' none') + '">' + (a.time ? esc(a.time) : '待定') + '</span><span class="rail"><i></i></span>'
      + '<div class="tl-card">' + checkHTML(a.done, 'toggle-activity', a.id, '标记完成:' + a.title)
      + '<div class="od-fill"><p class="item-title">' + esc(a.title) + '</p>'
      + (a.description ? '<p class="tl-desc">' + esc(a.description) + '</p>' : '')
      + meta
      + (a.note ? '<p class="item-note">' + esc(a.note) + '</p>' : '')
      + '<span class="tl-sub-tags"><span class="tag tag-dot" style="--dot:var(--t-' + type + ')">' + TYPE[type].label + '</span>'
      + (day === 'out' ? '<span class="tag">第 ' + (a.dayIndex + 1) + ' 天</span>' : '') + linkTag + '</span></div>'
      + '<div class="tl-card-actions">' + moveBtns + gotoBtn
      + '<button type="button" class="icon-btn" data-act="edit-activity" data-id="' + esc(a.id) + '" aria-label="编辑:' + esc(a.title) + '">' + ic('edit') + '</button>'
      + (linked ? '' : delBtn('del-activity', a.id, '删除:' + a.title)) + '</div></div></div>';
  }

  // 根据节点类型渲染添加/编辑表单字段；prefix 为 act-* 或 ea-*
  function activityFieldsHTML(prefix, type, day, a) {
    const v = a || {};
    const f = (o) => fieldHTML(o);
    const enterAct = prefix === 'act' ? 'add-activity' : 'ea-save';
    const out = [];
    if (type === 'transport') {
      out.push(f({ id: prefix + '-title', label: '交通方式', value: v.title || '', placeholder: '例如:高铁 / 航班 / 机场大巴', attrs: 'maxlength="60" list="dl-transport-modes" data-enter="' + enterAct + '" data-f="title"' }));
      out.push('<datalist id="dl-transport-modes"><option value="高铁"></option><option value="飞机"></option><option value="机场大巴"></option><option value="地铁"></option><option value="火车"></option><option value="轮船"></option><option value="自驾"></option></datalist>');
      out.push('<div class="form-grid">' + f({ id: prefix + '-from', label: '起点', value: v.fromLocation || '', placeholder: '例如:上海虹桥', attrs: 'maxlength="60" list="dl-trip-places"' })
        + f({ id: prefix + '-to', label: '终点', value: v.toLocation || '', placeholder: '例如:杭州东', attrs: 'maxlength="60" list="dl-trip-places"' }) + '</div>');
      out.push(f({ id: prefix + '-vehicle', label: '车次 / 线路', opt: true, value: v.vehicleNumber || '', placeholder: '例如:G103、地铁 2 号线', attrs: 'maxlength="40"' }));
      out.push('<div class="form-grid">' + f({ id: prefix + '-dep-date', label: '出发日期', type: 'date', value: v.departureDate || dayDate(day) })
        + f({ id: prefix + '-dep-time', label: '出发时间', type: 'time', opt: true, value: v.departureTime || '' }) + '</div>');
      out.push('<div class="form-grid">' + f({ id: prefix + '-arr-date', label: '到达日期', type: 'date', value: v.arrivalDate || dayDate(day) })
        + f({ id: prefix + '-arr-time', label: '到达时间', type: 'time', opt: true, value: v.arrivalTime || '' }) + '</div>');
      out.push(f({ id: prefix + '-desc', label: '乘车说明', tag: 'textarea', opt: true, value: v.description || '', attrs: 'maxlength="300" rows="2"' }));
      out.push('<p class="rail-form-hint">' + ic('info') + '<span>' + esc(P.RAIL_DISCLAIMER || '时刻与车次信息由用户手动录入，仅供参考，请以中国铁路 12306 官方发布为准。本平台仅提供中立官方跳转，不提供代购、抢票、数据抓取或账号代登服务。') + '</span></p>');
    } else {
      const label = type === 'hotel' ? '住宿名称' : '地点名称';
      out.push(f({ id: prefix + '-title', label, value: v.title || '', placeholder: type === 'location' ? '例如:杭州东站' : type === 'hotel' ? '例如:祇园町屋民宿' : '例如:清水寺', attrs: 'maxlength="60" data-enter="' + enterAct + '" data-f="title"' }));
      if (type === 'location') {
        out.push(f({ id: prefix + '-loc-tag', label: '地点标签', tag: 'select', value: v.locationTag || '', options: [{ value: '', label: '未设置' }].concat(Object.keys(LOC_TAGS).map((k) => ({ value: k, label: locLabel(k) }))) }));
      }
      if (type !== 'free') {
        out.push(f({ id: prefix + '-address', label: '地址', opt: true, value: v.address || '', placeholder: type === 'hotel' ? '例如:上海市黄浦区南京东路 100 号' : '例如:北京市故宫博物院', attrs: 'maxlength="120"' }));
      }
      if (type === 'hotel') {
        out.push('<div class="form-grid">' + f({ id: prefix + '-checkin', label: '入住时间', type: 'time', opt: true, value: v.checkInTime || '' })
          + f({ id: prefix + '-checkout', label: '退房时间', type: 'time', opt: true, value: v.checkOutTime || '' }) + '</div>');
      } else {
        out.push(f({ id: prefix + '-time', label: '时间', type: 'time', opt: true, value: v.time || '' }));
      }
      if (type === 'sightseeing') {
        const tk = v.ticketInfo || {};
        out.push('<details class="ticket-box"' + (tk.price != null || tk.validFrom || tk.validUntil || tk.reservationRequired || !a ? ' open' : '') + '><summary>' + ic('ticket') + '门票信息（选填）</summary><div class="ticket-body">'
          + '<div class="form-grid">' + f({ id: prefix + '-tk-price', label: '票价', type: 'number', opt: true, value: tk.price != null ? tk.price : '', placeholder: '0', attrs: 'min="0" step="0.01" inputmode="decimal"' })
          + f({ id: prefix + '-tk-currency', label: '币种', value: tk.currency || 'CNY', attrs: 'maxlength="8" autocapitalize="characters"' }) + '</div>'
          + '<div class="form-grid">' + f({ id: prefix + '-tk-from', label: '有效期起', type: 'date', opt: true, value: tk.validFrom || '' })
          + f({ id: prefix + '-tk-until', label: '有效期止', type: 'date', opt: true, value: tk.validUntil || '' }) + '</div>'
          + '<div class="ticket-box check-row"><input type="checkbox" id="' + prefix + '-tk-req"' + (tk.reservationRequired ? ' checked' : '') + '><label for="' + prefix + '-tk-req">需提前预约</label></div>'
          + f({ id: prefix + '-tk-days', label: '提前天数', type: 'number', opt: true, value: tk.reservationAdvanceDays != null ? tk.reservationAdvanceDays : '', placeholder: '例如:7', attrs: 'min="1" max="365" step="1" inputmode="numeric"' })
          + '</div></details>');
      }
      out.push(f({ id: prefix + '-desc', label: '描述', tag: 'textarea', opt: true, value: v.description || '', attrs: 'maxlength="1000" rows="3"' }));
    }
    out.push(f({ id: prefix + '-note', label: '备注', opt: true, value: v.note || '', placeholder: '例如:早去人少', attrs: 'maxlength="300" data-enter="' + enterAct + '" data-f="note"' }));
    return out.join('');
  }

  // 按类型读取表单字段，只用契约内字段；空值转为 null 以便服务端清空
  function readActivityFields(prefix, type) {
    const v = (k) => { const el = document.getElementById(prefix + '-' + k); return el ? String(el.value || '').trim() : ''; };
    const raw = (k) => { const el = document.getElementById(prefix + '-' + k); return el ? el.value : ''; };
    const out = { type };
    const title = v('title');
    if (title) out.title = title;
    if (type === 'transport') {
      out.fromLocation = v('from') || null;
      out.toLocation = v('to') || null;
      out.vehicleNumber = v('vehicle') || null;
      out.departureDate = v('dep-date') || null;
      out.departureTime = v('dep-time') || null;
      out.arrivalDate = v('arr-date') || null;
      out.arrivalTime = v('arr-time') || null;
      out.description = v('desc') || null;
      out.time = out.departureTime;
    } else if (type === 'location') {
      out.locationTag = v('loc-tag') || null;
      out.address = v('address') || null;
      out.time = v('time') || null;
      out.description = v('desc') || null;
    } else if (type === 'hotel') {
      out.address = v('address') || null;
      out.checkInTime = v('checkin') || null;
      out.checkOutTime = v('checkout') || null;
      out.time = v('time') || null;
      out.description = v('desc') || null;
    } else if (type === 'sightseeing') {
      out.address = v('address') || null;
      out.time = v('time') || null;
      out.description = v('desc') || null;
      const priceRaw = v('tk-price');
      const reqEl = document.getElementById(prefix + '-tk-req');
      const required = Boolean(reqEl && reqEl.checked);
      const price = priceRaw === '' ? null : Number(priceRaw);
      const days = v('tk-days') === '' ? null : Number(v('tk-days'));
      const currency = v('tk-currency') || 'CNY';
      const from = v('tk-from') || null;
      const until = v('tk-until') || null;
      const hasAny = price != null || from || until || required;
      out.ticketInfo = hasAny ? { price, currency: currency || 'CNY', validFrom: from, validUntil: until, reservationRequired: required, reservationAdvanceDays: required ? days : null } : null;
    } else {
      out.address = v('address') || null;
      out.time = v('time') || null;
      out.description = v('desc') || null;
    }
    out.note = v('note') || null;
    return out;
  }

  function validateActivityFields(prefix, type) {
    const errs = [];
    const title = String(val(prefix + '-title') || '').trim();
    if (!title) errs.push(['title', '请填写' + (type === 'transport' ? '交通方式' : '名称')]);
    else if (title.length > 60) errs.push(['title', '名称不能超过 60 个字']);
    if (type === 'transport') {
      const depD = val(prefix + '-dep-date'), depT = val(prefix + '-dep-time');
      const arrD = val(prefix + '-arr-date'), arrT = val(prefix + '-arr-time');
      if (depD && arrD && arrD < depD) errs.push(['arr-date', '到达日期不能早于出发日期']);
      else if (depD && arrD && depT && arrT && (arrD + 'T' + arrT) < (depD + 'T' + depT)) errs.push(['arr-date', '到达时间不能早于出发时间']);
    }
    if (type === 'sightseeing') {
      const priceRaw = String(val(prefix + '-tk-price') || '').trim();
      if (priceRaw !== '') {
        const n = Number(priceRaw);
        if (!Number.isFinite(n) || n < 0) errs.push(['tk-price', '请填写有效的非负门票价格']);
      }
      const reqEl = document.getElementById(prefix + '-tk-req');
      if (reqEl && reqEl.checked) {
        const d = Number(String(val(prefix + '-tk-days') || '').trim());
        if (!Number.isInteger(d) || d < 1 || d > 365) errs.push(['tk-days', '需提前 1–365 天预约']);
      }
      const from = val(prefix + '-tk-from'), until = val(prefix + '-tk-until');
      if (from && until && until < from) errs.push(['tk-until', '有效期止不能早于有效期起']);
    }
    return errs;
  }

  function suggestHTML(day) {
    const id = placeOf(S.trip.destination);
    const dest = id && S.catalog ? S.catalog.find((d) => d.id === id) : null;
    if (!dest) return '';
    const have = new Set(S.trip.activities.map((a) => a.title));
    const pool = (dest.dailyPlan[day] || dest.highlights).filter((x) => !have.has(x));
    if (!pool.length) return '';
    return '<div class="card card-pad suggest"><h3 class="h3">' + esc(dest.name) + '推荐 · ' + (dest.dailyPlan[day] ? '第 ' + (day + 1) + ' 天路线' : '必去亮点') + '</h3>'
      + '<p class="muted small">点一下就加进这一天</p><div class="od-cluster">'
      + pool.map((x, i) => '<button type="button" class="chip" data-act="add-suggest" data-title="' + esc(x) + '" data-i="' + i + '">' + ic('plus') + esc(x) + '</button>').join('')
      + '</div></div>';
  }

  // ---------- 清单（待办 / 行李 / 行前准备 / 文档） ----------
  function checklistPanel() {
    const t = S.trip;
    const sub = ['todo', 'pack', 'prep', 'docs'].indexOf(S.checklistSub) >= 0 ? S.checklistSub : 'todo';
    S.checklistSub = sub;
    const prepList = Array.isArray(t.prep) ? t.prep : [];
    const docList = Array.isArray(t.documents) ? t.documents : [];
    const segBtn = (k, label, cnt) => '<button type="button" data-act="checklist-sub" data-sub="' + k + '" aria-pressed="' + (sub === k) + '">'
      + label + (cnt ? '<span class="sub-cnt">' + cnt + '</span>' : '') + '</button>';
    const seg = '<div class="sub-seg seg" role="group" aria-label="清单分类">'
      + segBtn('todo', '待办', t.todos.filter((x) => !x.done).length)
      + segBtn('pack', '行李', t.packing.length)
      + segBtn('prep', '行前准备', prepList.filter((x) => !x.done).length)
      + segBtn('docs', '文档', docList.length)
      + '</div>';
    const inner = sub === 'pack' ? packPanel() : sub === 'prep' ? prepPanel() : sub === 'docs' ? docsPanel() : todoPanel();
    return seg + inner;
  }

  function prepPanel() {
    const t = S.trip;
    const items = Array.isArray(t.prep) ? t.prep : [];
    const done = items.filter((x) => x.done).length;
    const have = new Set(items.map((x) => x.title));
    const quick = QUICK_PREP.filter((x) => !have.has(x));
    const list = items.length
      ? '<div class="card list-card">' + items.map((x) => '<div class="li' + (x.done ? ' is-done' : '') + '">'
        + checkHTML(x.done, 'toggle-prep', x.id, '完成:' + x.title)
        + '<span class="od-fill"><span class="item-title">' + esc(x.title) + '</span>'
        + (x.dueDate ? '<span class="muted small">截止 ' + esc(md(x.dueDate)) + '</span>' : '') + '</span>'
        + delBtn('del-prep', x.id, '删除行前准备:' + x.title) + '</div>').join('') + '</div>'
      : emptySm('checks', '把行前重要事项列出来', '签证、漫游、离线地图、保险……出发前逐项确认。');
    return '<div class="panel-grid"><div>' + (items.length ? progressHead('行前准备', done, items.length) : '') + list + '</div>'
      + '<aside><div class="add-box"><h3 class="h3">新增行前准备</h3>'
      + fieldHTML({ id: 'pr-title', label: '准备事项', srLabel: true, placeholder: '例如:办理旅游保险', attrs: 'maxlength="80" data-enter="add-prep"' })
      + fieldHTML({ id: 'pr-due', label: '建议完成日期', type: 'date', opt: true })
      + '<button type="button" class="btn btn-primary btn-block" data-act="add-prep">' + ic('plus') + '<span>添加</span></button>'
      + (quick.length ? '<div class="od-stack"><span class="label">常用行前项</span><div class="od-cluster">' + quick.map((x) => '<button type="button" class="chip" data-act="add-prep-quick" data-title="' + esc(x) + '">' + ic('plus') + esc(x) + '</button>').join('') + '</div></div>' : '')
      + '</div></aside></div>';
  }

  function docsPanel() {
    const t = S.trip;
    const docs = Array.isArray(t.documents) ? t.documents : [];
    const list = docs.length
      ? '<div class="card list-card">' + docs.map((d) => '<div class="li doc-item">'
        + '<span class="tag">' + esc(DOC_CAT[d.category] || '其他') + '</span>'
        + '<span class="od-fill"><b class="item-title">' + esc(d.title) + '</b>'
        + (d.docNo ? '<span class="muted small">编号：' + esc(d.docNo) + '</span>' : '')
        + (d.note ? '<span class="muted small">' + esc(d.note) + '</span>' : '')
        + '</span>'
        + (d.docNo ? '<button type="button" class="icon-btn" data-act="copy" data-text="' + esc(d.docNo) + '" aria-label="复制编号">' + ic('copy') + '</button>' : '')
        + delBtn('del-doc', d.id, '删除文档:' + d.title) + '</div>').join('') + '</div>'
      : emptySm('ticket', '集中存放行程证件与确认单', '护照号、电子签、保险单号、行程单备忘，出发时随时查看。');
    return '<div class="panel-grid"><div>' + list + '</div>'
      + '<aside><div class="add-box"><h3 class="h3">添加行程文档</h3>'
      + fieldHTML({ id: 'doc-title', label: '文档名称', placeholder: '例如:日本电子签确认函', attrs: 'maxlength="80" data-enter="add-doc"' })
      + fieldHTML({ id: 'doc-cat', label: '类型', tag: 'select', value: 'ticket', options: Object.keys(DOC_CAT).map((k) => ({ value: k, label: DOC_CAT[k] })) })
      + fieldHTML({ id: 'doc-ref', label: '证件 / 单据编号', opt: true, placeholder: '例如:E12345678', attrs: 'maxlength="80"' })
      + fieldHTML({ id: 'doc-note', label: '备注', opt: true, placeholder: '例如:已保存 PDF 到手机相册', attrs: 'maxlength="200"' })
      + '<button type="button" class="btn btn-primary btn-block" data-act="add-doc">' + ic('plus') + '<span>保存文档</span></button></div></aside></div>';
  }

  // ---------- 待办 ----------
  function todoPanel() {
    const t = S.trip;
    const done = t.todos.filter((x) => x.done).length;
    const have = new Set(t.todos.map((x) => x.title));
    const quick = QUICK_TODOS.filter((x) => !have.has(x));
    const list = t.todos.length
      ? '<div class="card list-card">' + t.todos.map((x) => '<div class="li' + (x.done ? ' is-done' : '') + '">' + checkHTML(x.done, 'toggle-todo', x.id, '完成:' + x.title)
        + '<span class="item-title">' + esc(x.title) + '</span>' + delBtn('del-todo', x.id, '删除待办:' + x.title) + '</div>').join('') + '</div>'
      : emptySm('checks', '出发前要做的事,都记在这里', '签证、换汇、订票……做完一项勾一项。');
    return '<div class="panel-grid"><div>' + (t.todos.length ? progressHead('出发前准备', done, t.todos.length) : '') + list + '</div>'
      + '<aside><div class="add-box"><h3 class="h3">新增待办</h3>'
      + fieldHTML({ id: 'td-title', label: '要做什么', srLabel: true, placeholder: '例如:兑换外币', attrs: 'maxlength="60" data-enter="add-todo"' })
      + '<button type="button" class="btn btn-primary btn-block" data-act="add-todo">' + ic('plus') + '<span>添加</span></button>'
      + (quick.length ? '<div class="od-stack"><span class="label">常用</span><div class="od-cluster">' + quick.map((x) => '<button type="button" class="chip" data-act="add-todo-quick" data-title="' + esc(x) + '">' + ic('plus') + esc(x) + '</button>').join('') + '</div></div>' : '')
      + '</div></aside></div>';
  }

  // ---------- 行李 ----------
  function packPanel() {
    const t = S.trip;
    const done = t.packing.filter((x) => x.done).length;
    const have = new Set(t.packing.map((x) => x.name));
    const missing = PACKING_TEMPLATE.filter((x) => !have.has(x)).length;
    const list = t.packing.length
      ? '<div class="card list-card"><div class="pack-grid">' + t.packing.map((x) => '<div class="li' + (x.done ? ' is-done' : '') + '">' + checkHTML(x.done, 'toggle-pack', x.id, '已装好:' + x.name)
        + '<span class="item-title">' + esc(x.name) + '</span>' + delBtn('del-pack', x.id, '删除行李:' + x.name) + '</div>').join('') + '</div></div>'
      : '<div class="empty empty-sm">' + ic('luggage') + '<p class="h3">行李清单还是空的</p><p class="small">先用常用模板补齐 10 件必带物品,再按需增减。</p>'
        + '<button type="button" class="btn btn-primary" data-act="pack-template">' + ic('checks') + '<span>按模板补齐</span></button></div>';
    return '<div class="panel-grid"><div>' + (t.packing.length ? progressHead('已装箱', done, t.packing.length) : '') + list + '</div>'
      + '<aside><div class="add-box"><h3 class="h3">加一件行李</h3>'
      + fieldHTML({ id: 'pk-name', label: '物品名称', srLabel: true, placeholder: '例如:转换插头', attrs: 'maxlength="40" data-enter="add-pack"' })
      + '<button type="button" class="btn btn-primary btn-block" data-act="add-pack">' + ic('plus') + '<span>添加</span></button></div>'
      + (t.packing.length ? '<div class="card card-pad od-stack" style="--od-gap:10px"><h3 class="h3">常用模板</h3><p class="muted small">'
        + (missing ? '还差 ' + missing + ' 件常用物品,一键补上,已有的不会重复。' : '常用的 10 件都已在清单里了。') + '</p>'
        + '<button type="button" class="btn btn-ghost" data-act="pack-template"' + (missing ? '' : ' disabled') + '>' + ic('checks') + '<span>按模板补齐</span></button></div>' : '')
      + '</aside></div>';
  }

  // ---------- 预算与 AA 分账 ----------
  function fmtCents(cents) {
    const abs = (Math.abs(cents) / 100).toLocaleString('zh-CN', { minimumFractionDigits: cents % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 });
    return (cents < 0 ? '-¥' : '¥') + abs;
  }
  function fmtExpAmount(e) {
    const cur = String((e && e.currency) || 'CNY').toUpperCase();
    const num = Number(e && e.amount) || 0;
    const formatted = num.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
    return cur === 'CNY' ? '¥' + formatted : cur + ' ' + formatted;
  }

  function budgetPanel() {
    const t = S.trip;
    const spent = sum(t.expenses, (e) => e.amount);
    const over = t.budget && spent > t.budget;
    const byCat = Object.keys(CAT).map((k) => ({ k, amt: sum(t.expenses.filter((e) => e.category === k), (e) => e.amount) })).filter((x) => x.amt > 0).sort((a, b) => b.amt - a.amt);
    let status = '还没有设置预算,设一个总额,超支时会提醒你。';
    if (t.budget) status = over ? '已超支 ' + money(spent - t.budget) : '还剩 ' + money(t.budget - spent) + ',已用 ' + Math.round((spent / t.budget) * 100) + '%';
    const perHead = t.members.length > 1 && spent ? '<span class="badge">' + ic('users') + '人均 ' + money(spent / t.members.length) + ' · ' + t.members.length + ' 人</span>' : '';
    const top = '<div class="card card-pad budget-top"><span class="eyebrow">已花费</span>'
      + '<div class="budget-figure"><span class="num">' + money(spent) + '</span>' + (t.budget ? '<span class="of">/ 预算 ' + money(t.budget) + '</span>' : '') + '</div>'
      + (t.budget ? '<span class="bar' + (over ? ' is-over' : '') + '"><i style="--p:' + Math.min(1, spent / t.budget).toFixed(3) + '"></i></span>' : '')
      + '<div class="od-cluster"><span class="' + (over ? 'badge badge-warn' : 'muted small') + '">' + status + '</span>' + perHead + '</div>'
      + '<div class="inline-form">' + fieldHTML({ id: 'bd-amount', label: t.budget ? '调整预算(元)' : '设置预算(元)', type: 'number', placeholder: t.budget ? String(t.budget) : '例如:8000', attrs: 'min="1" step="100" inputmode="decimal" data-enter="set-budget"' })
      + '<button type="button" class="btn btn-primary" data-act="set-budget" style="margin-top:26px">保存预算</button>'
      + (t.budget ? '<button type="button" class="btn btn-quiet" data-act="clear-budget" style="margin-top:26px">清除预算</button>' : '') + '</div></div>';

    // AA 分账与结算建议（与 App TripFinanceService 整数分算法完全一致）
    let aaCard = '';
    if (typeof P.calculateExpenseBalances === 'function' && t.expenses.length > 0 && (t.members.length > 0 || t.expenses.some((e) => e.payer || (Array.isArray(e.participants) && e.participants.length)))) {
      const fin = P.calculateExpenseBalances(t, S.user && S.user.nickname);
      const balancesMap = fin.balancesCny || {};
      const people = Object.keys(balancesMap);
      const settlements = fin.settlements || [];
      const foreignCurrencies = Object.keys(fin.totalByCurrency || {}).filter((c) => c !== 'CNY');
      if (people.length) {
        aaCard = '<div class="card card-pad aa-split-card" style="margin-top:16px">'
          + '<div class="section-head"><h3 class="h3">AA 分账与结算</h3><span class="muted small">按人民币整数分精确平摊</span></div>'
          + '<div class="aa-balances">'
          + people.map((member) => {
            const paidCents = (fin.paidCny && fin.paidCny[member]) || 0;
            const shareCents = (fin.owedCny && fin.owedCny[member]) || 0;
            const netCents = balancesMap[member] || 0;
            return '<div class="aa-balance-row">'
              + '<span class="avatar" style="--h:' + hue(member) + '">' + esc(initial(member)) + '</span>'
              + '<div class="od-fill"><b>' + esc(member) + '</b><span class="muted small">实付 ' + fmtCents(paidCents) + ' · 应付 ' + fmtCents(shareCents) + '</span></div>'
              + '<span class="aa-net ' + (netCents > 0 ? 'is-pos' : netCents < 0 ? 'is-neg' : '') + '">'
              + (netCents > 0 ? '应收 ' + fmtCents(netCents) : netCents < 0 ? '应付 ' + fmtCents(-netCents) : '已结清')
              + '</span></div>';
          }).join('')
          + '</div>'
          + '<div class="aa-settlements">'
          + (settlements.length
            ? '<span class="label">结算建议</span><ul class="aa-settle-list">'
              + settlements.map((s) => '<li><span><b>' + esc(s.from) + '</b> ' + ic('arrow') + ' <b>' + esc(s.to) + '</b></span><strong>' + fmtCents(s.amountCents) + '</strong></li>').join('')
              + '</ul>'
            : '<p class="muted small">当前同行成员账目已结清，无需互相转账。</p>')
          + (foreignCurrencies.length ? '<p class="muted small">外币花费（' + esc(foreignCurrencies.join(' / ')) + '）按各自币种独立记录，暂未换算计入人民币 AA 结算。</p>' : '')
          + '</div></div>';
      }
    }

    const breakdown = byCat.length ? '<div class="card card-pad od-stack" style="--od-gap:14px;margin-top:16px"><h3 class="h3">花在哪儿</h3>'
      + '<div class="stack" role="img" aria-label="各分类花费占比">' + byCat.map((x) => '<i style="--c:var(--c-' + x.k + ');flex:' + x.amt + ' 1 0"></i>').join('') + '</div>'
      + '<ul class="legend">' + byCat.map((x) => '<li style="--c:var(--c-' + x.k + ')"><span class="sw"></span><span>' + CAT[x.k].label + '</span><span class="amt">' + money(x.amt) + '</span><span class="pct">' + Math.round((x.amt / spent) * 100) + '%</span></li>').join('') + '</ul></div>' : '';

    const list = t.expenses.length
      ? '<div class="card" style="margin-top:16px;padding:6px 8px">' + t.expenses.map((e) => {
          const metaParts = [CAT[e.category] ? CAT[e.category].label : e.category];
          if (e.payer) metaParts.push('付款人：' + e.payer);
          if (Array.isArray(e.participants) && e.participants.length) metaParts.push('分摊：' + e.participants.join('、'));
          return '<div class="exp-row" style="--c:var(--c-' + e.category + ')"><span class="cat-ic">' + ic(CAT[e.category] ? CAT[e.category].icon : 'more') + '</span>'
            + '<span class="od-fill"><b class="od-truncate">' + esc(e.title) + '</b><span class="muted small">' + esc(metaParts.join(' · ')) + '</span></span>'
            + '<span class="amt">' + esc(fmtExpAmount(e)) + '</span>' + delBtn('del-expense', e.id, '删除花费:' + e.title) + '</div>';
        }).join('') + '</div>'
      : '<div style="margin-top:16px">' + emptySm('wallet', '还没有记账', '机票、住宿、吃饭……花一笔记一笔。') + '</div>';

    const payerOpts = [{ value: '', label: '默认（未指定）' }].concat(t.members.map((m) => ({ value: m, label: m })));
    const curOpts = EXP_CURRENCIES.map((c) => ({ value: c, label: c }));
    return '<div class="panel-grid"><div>' + top + aaCard + breakdown + list + '</div>'
      + '<aside><div class="add-box"><h3 class="h3">记一笔</h3>'
      + '<div class="alert alert-bad" id="exp-sum" role="alert" hidden></div>'
      + fieldHTML({ id: 'exp-title', label: '花费项目', placeholder: '例如:往返机票', attrs: 'maxlength="40" data-enter="add-expense"' })
      + '<div class="form-grid">' + fieldHTML({ id: 'exp-amount', label: '金额', type: 'number', placeholder: '0', attrs: 'min="0.01" step="0.01" inputmode="decimal" data-enter="add-expense"' })
      + fieldHTML({ id: 'exp-currency', label: '币种', tag: 'select', value: 'CNY', options: curOpts }) + '</div>'
      + '<div class="form-grid">'
      + fieldHTML({ id: 'exp-cat', label: '分类', tag: 'select', value: 'food', options: Object.keys(CAT).map((k) => ({ value: k, label: CAT[k].label })) })
      + (t.members.length
        ? fieldHTML({ id: 'exp-payer', label: '付款人', tag: 'select', opt: true, value: '', options: payerOpts })
        : fieldHTML({ id: 'exp-payer', label: '付款人', opt: true, placeholder: '例如:林夏', attrs: 'maxlength="20"' }))
      + '</div>'
      + fieldHTML({ id: 'exp-participants', label: '参与分摊人', opt: true, value: t.members.length ? t.members.join('、') : '', placeholder: '多人用顿号或逗号分隔，留空默认全体同行人', attrs: 'maxlength="200"' })
      + '<button type="button" class="btn btn-primary btn-block" data-act="add-expense">' + ic('plus') + '<span>记下这笔</span></button></div></aside></div>';
  }

  // ---------- 预订 ----------
  function bookPanel() {
    const t = S.trip;
    const hotelBanner = '<div class="card card-pad od-row hotel-trip-cta" style="justify-content:space-between;flex-wrap:wrap;margin-bottom:16px">'
      + '<div class="od-stack" style="--od-gap:4px"><strong>需要对比「' + esc(t.destination) + '」酒店参考价？</strong>'
      + '<span class="muted small">前往酒店比价搜索携程与飞猪报价，挑好后一键加入本行程住宿。</span></div>'
      + '<button type="button" class="btn btn-ghost" data-act="hotels-from-trip">' + ic('bed') + '<span>比价找酒店</span></button></div>';
    const tickets = t.bookings.length ? t.bookings.map((b) => '<article class="ticket bk-' + esc(b.type) + '">'
      + '<div class="side">' + ic(BOOK_ICON[b.type] || 'ticket') + '<span>' + (BOOK[b.type] || '其他') + '</span></div>'
      + '<div class="main"><div class="top"><div class="od-fill"><b>' + esc(b.title) + '</b>'
      + (b.provider ? '<span>' + esc(b.provider) + '</span>' : '')
      + (b.priceCents != null ? '<span> · 参考价 ' + esc(fmtCents(b.priceCents)) + '</span>' : '') + '</div>'
      + delBtn('del-booking', b.id, '删除预订:' + b.title) + '</div>'
      + (b.start || b.end ? '<div class="when"><div class="od-cell"><span>开始</span><span>' + (b.start ? fmtDT(b.start) : '—') + '</span></div><span class="arrow">' + ic('arrow') + '</span>'
        + '<div class="od-cell"><span>结束</span><span>' + (b.end ? fmtDT(b.end) : '—') + '</span></div></div>' : '')
      + (b.confirmationNo ? '<div><span class="conf"><span>确认号 ' + esc(b.confirmationNo) + '</span><button type="button" class="icon-btn" data-act="copy" data-text="' + esc(b.confirmationNo) + '" aria-label="复制确认号">' + ic('copy') + '</button></span></div>' : '')
      + (b.outboundUrl && /^https?:\/\//i.test(b.outboundUrl) ? '<div style="margin-top:8px"><a class="link-btn" href="' + esc(b.outboundUrl) + '" target="_blank" rel="noopener noreferrer">前往官方平台查看预订' + ic('arrow') + '</a></div>' : '')
      + (b.note ? '<p class="bk-note">' + esc(b.note) + '</p>' : '')
      + '</div></article>').join('')
      : emptySm('ticket', '机票、酒店、火车票都放这里', '确认号随时一键复制,按出发时间自动排序。');
    const typeBtn = (k) => '<button type="button" class="chip" data-act="bk-type" data-type="' + k + '" aria-pressed="' + (S.bkType === k) + '">' + ic(BOOK_ICON[k]) + BOOK[k] + '</button>';
    return '<div class="panel-grid"><div>' + hotelBanner + tickets + '</div>'
      + '<aside><div class="add-box"><h3 class="h3">添加预订</h3>'
      + '<div class="alert alert-bad" id="bk-sum" role="alert" hidden></div>'
      + '<div class="od-stack" style="--od-gap:6px"><span class="label">类型</span><div class="od-cluster" role="group" aria-label="预订类型">' + Object.keys(BOOK).map(typeBtn).join('') + '</div></div>'
      + fieldHTML({ id: 'bk-title', label: '标题', placeholder: S.bkType === 'hotel' ? '例如:祇园町屋民宿' : '例如:上海 → 大阪', attrs: 'maxlength="60"' })
      + '<div class="form-grid">' + fieldHTML({ id: 'bk-provider', label: '平台 / 公司', opt: true, placeholder: '例如:东方航空', attrs: 'maxlength="40"' })
      + fieldHTML({ id: 'bk-conf', label: '确认号', opt: true, placeholder: '例如:M7QX2K', attrs: 'maxlength="40" autocapitalize="characters"' }) + '</div>'
      + fieldHTML({ id: 'bk-start', label: '开始时间', type: 'datetime-local', opt: true })
      + fieldHTML({ id: 'bk-end', label: '结束时间', type: 'datetime-local', opt: true })
      + fieldHTML({ id: 'bk-note', label: '备注', opt: true, placeholder: '例如:含早餐', attrs: 'maxlength="80"' })
      + '<button type="button" class="btn btn-primary btn-block" data-act="add-booking">' + ic('plus') + '<span>保存预订</span></button></div></aside></div>';
  }

  // ---------- 回忆（日记 / 回忆卡片） ----------
  function memoriesPanel() {
    const t = S.trip;
    const sub = S.memoriesSub === 'cards' ? 'cards' : 'journal';
    S.memoriesSub = sub;
    const segBtn = (k, label, cnt) => '<button type="button" data-act="memories-sub" data-sub="' + k + '" aria-pressed="' + (sub === k) + '">'
      + label + (cnt ? '<span class="sub-cnt">' + cnt + '</span>' : '') + '</button>';
    const seg = '<div class="sub-seg seg" role="group" aria-label="回忆视图">'
      + segBtn('journal', '日记', t.journal.length)
      + segBtn('cards', '回忆卡片', t.journal.length)
      + '</div>';
    return seg + (sub === 'cards' ? memoryCardsPanel() : journalPanel());
  }

  function memoryCardsPanel() {
    const t = S.trip;
    if (!t.journal.length) {
      return emptySm('book', '还没有旅途回忆卡片', '先在「日记」里记录几条旅途瞬间，这里会自动整理成回忆卡片墙。');
    }
    const p = photoOf(t.destination);
    return '<div class="memory-grid">' + t.journal.map((j) => {
      const date = addDays(t.startDate, j.dayIndex || 0);
      return '<article class="card memory-card">'
        + '<div class="memory-card-head"><span class="badge">DAY ' + ((j.dayIndex || 0) + 1) + ' · ' + esc(md(date)) + '</span>'
        + '<span class="tag tag-dot" style="--dot:var(--m-' + esc(j.mood || 'happy') + ')">' + esc(MOOD[j.mood] || j.mood || '开心') + '</span></div>'
        + '<h3 class="h3">' + esc(j.title || t.destination + ' 的一天') + '</h3>'
        + '<p class="memory-card-text">' + esc(j.text) + '</p>'
        + '<div class="memory-card-foot muted small"><span>' + ic('pin') + esc(t.destination) + '</span>'
        + (p ? '<span>' + esc(t.title) + '</span>' : '') + '</div></article>';
    }).join('') + '</div>';
  }

  // ---------- 日记 ----------
  function journalPanel() {
    const t = S.trip;
    const n = tripDays(t);
    const groups = {};
    t.journal.forEach((j) => { (groups[j.dayIndex] = groups[j.dayIndex] || []).push(j); });
    const days = Object.keys(groups).map(Number).sort((a, b) => a - b);
    const entries = days.length ? days.map((d) => {
      const date = addDays(t.startDate, d);
      return '<div class="day-head"><b>D' + (d + 1) + '</b><span>' + md(date) + ' ' + wd(date) + '</span></div>'
        + groups[d].map((j) => '<article class="entry"><div class="top"><b>' + esc(j.title || '无标题') + '</b>'
          + '<span class="tag tag-dot" style="--dot:var(--m-' + esc(j.mood) + ')">' + (MOOD[j.mood] || j.mood) + '</span></div>'
          + '<p class="text">' + esc(j.text) + '</p>'
          + '<div class="foot"><span>' + (j.createdAt ? '写于 ' + fmtDT(j.createdAt) : '') + '</span>' + delBtn('del-journal', j.id, '删除这篇日记') + '</div></article>').join('');
    }).join('') : emptySm('book', '写下旅途里的小事', '一天一篇也好,一句话也好,回来再看会很有意思。');
    const s = statusOf(t);
    const defDay = s.k === 'ongoing' ? s.n - 1 : s.k === 'past' ? n - 1 : 0;
    const opts = [];
    for (let i = 0; i < n; i++) opts.push({ value: i, label: '第 ' + (i + 1) + ' 天 · ' + md(addDays(t.startDate, i)) });
    return '<div class="panel-grid"><div>' + entries + '</div>'
      + '<aside><div class="add-box"><h3 class="h3">写一篇</h3>'
      + fieldHTML({ id: 'jn-day', label: '哪一天', tag: 'select', value: defDay, options: opts })
      + '<div class="od-stack" style="--od-gap:6px"><span class="label">心情</span><div class="moods" role="group" aria-label="心情">'
      + Object.keys(MOOD).map((k) => '<button type="button" class="chip" style="--dot:var(--m-' + k + ')" data-act="jn-mood" data-mood="' + k + '" aria-pressed="' + (S.jnMood === k) + '">' + MOOD[k] + '</button>').join('') + '</div></div>'
      + fieldHTML({ id: 'jn-title', label: '标题', opt: true, placeholder: '例如:早起看熊猫', attrs: 'maxlength="40"' })
      + fieldHTML({ id: 'jn-text', label: '内容', tag: 'textarea', placeholder: '今天发生了什么?', attrs: 'maxlength="2000" rows="5"' })
      + '<button type="button" class="btn btn-primary btn-block" data-act="add-journal">' + ic('check') + '<span>保存日记</span></button></div></aside></div>';
  }

  // ---------- 同行 ----------
  function membersPanel() {
    const t = S.trip;
    const spent = sum(t.expenses, (e) => e.amount);
    const list = t.members.length
      ? '<div class="card" style="padding:6px 8px"><div class="members">' + t.members.map((m, i) => '<div class="member"><span class="avatar" style="--h:' + hue(m) + '">' + esc(initial(m)) + '</span>'
        + '<span class="od-fill"><b>' + esc(m) + '</b>' + (S.user && m === S.user.nickname ? '<span class="muted small"> · 我</span>' : '') + '</span>'
        + '<button type="button" class="icon-btn" data-act="del-member" data-i="' + i + '" aria-label="移除 ' + esc(m) + '">' + ic('x') + '</button></div>').join('') + '</div></div>'
      : emptySm('users', '一个人也很好', '和朋友同行的话,把他们加进来,预算会自动算人均。');
    return '<div class="panel-grid"><div>' + list
      + (t.members.length > 1 && spent ? '<div class="alert" style="margin-top:16px">' + ic('wallet') + '<span>目前共花费 ' + money(spent) + ',按 ' + t.members.length + ' 人平摊每人约 <b>' + money(spent / t.members.length) + '</b></span></div>' : '')
      + '</div><aside><div class="add-box"><h3 class="h3">添加同行成员</h3>'
      + fieldHTML({ id: 'mb-name', label: '名字', srLabel: true, placeholder: '例如:阿哲', attrs: 'maxlength="20" data-enter="add-member"' })
      + '<button type="button" class="btn btn-primary btn-block" data-act="add-member">' + ic('plus') + '<span>添加</span></button>'
      + (S.user && t.members.indexOf(S.user.nickname) < 0 ? '<button type="button" class="btn btn-ghost btn-block" data-act="add-me">把我自己加进去</button>' : '')
      + '</div></aside></div>';
  }

  // ============================ 目的地 ============================
  async function loadDests() {
    const res = await Promise.all([catalog(), TW.get('/api/favorites')]);
    S.favs = res[1].ids;
    return destsHTML();
  }
  function destsHTML() {
    return '<div class="wrap"><section class="page-head"><div class="od-stack"><span class="eyebrow">探索</span><h1 class="h1">探索目的地</h1>'
      + '<p class="lead" id="dest-sub">' + destSub() + '</p></div>'
      + '<button type="button" class="btn btn-primary" data-go="hotels">' + ic('bed') + '<span>酒店比价</span></button></section>'
      + '<div class="filters"><div class="search">' + ic('search') + '<label class="sr-only" for="dest-q">搜索目的地</label>'
      + '<input class="input" id="dest-q" type="search" value="' + esc(S.destQ) + '" placeholder="搜城市、地区或关键词,比如「日落」" autocomplete="off"></div>'
      + '<div class="od-rail" role="group" aria-label="按标签筛选">'
      + TAG_FILTERS.map((tg) => '<button type="button" class="chip" data-act="dest-tag" data-tag="' + esc(tg) + '" aria-pressed="' + (S.destTag === tg) + '">' + esc(tg) + '</button>').join('')
      + '<button type="button" class="chip" data-act="fav-only" aria-pressed="' + S.favOnly + '">' + ic('heart') + '只看收藏</button></div></div>'
      + '<div id="dest-results" style="margin-top:24px" aria-live="polite">' + destResults() + '</div></div>';
  }
  const destSub = () => (S.catalog || []).length + ' 个精选目的地,你收藏了 ' + S.favs.length + ' 个。';
  function destResults() {
    const q = S.destQ.trim().toLowerCase();
    const list = (S.catalog || []).filter((d) => {
      if (S.favOnly && S.favs.indexOf(d.id) < 0) return false;
      if (S.destTag !== '全部' && d.tags.indexOf(S.destTag) < 0) return false;
      if (!q) return true;
      return [d.name, d.region, d.summary, d.bestSeason].concat(d.tags, d.highlights).join(' ').toLowerCase().indexOf(q) >= 0;
    });
    const head = S.favOnly && S.favs.length
      ? '<div class="od-row" style="justify-content:space-between;margin-bottom:16px"><span class="muted small">收藏夹里有 ' + S.favs.length + ' 个目的地</span>'
        + '<button type="button" class="btn btn-quiet" data-act="clear-favs">' + ic('trash') + '<span>清空收藏</span></button></div>' : '';
    if (!list.length) {
      return head + '<div class="empty">' + ic('compass') + '<h2 class="h3">' + (S.favOnly && !S.favs.length ? '收藏夹还是空的' : '没有找到匹配的目的地') + '</h2>'
        + '<p>' + (S.favOnly && !S.favs.length ? '点目的地卡片右上角的心形就能收藏。' : '换个关键词,或者清除筛选再看看。') + '</p>'
        + '<button type="button" class="btn btn-ghost" data-act="reset-filters">清除筛选</button></div>';
    }
    return head + '<div class="od-grid cards">' + list.map(destCard).join('') + '</div>';
  }
  function favBtn(d, cls) {
    const on = S.favs.indexOf(d.id) >= 0;
    return '<button type="button" class="' + cls + '" data-act="fav" data-id="' + esc(d.id) + '" aria-pressed="' + on + '" aria-label="收藏' + esc(d.name) + '">' + ic('heart')
      + (cls === 'fav-btn' ? '' : '<span class="fav-label">' + (on ? '已收藏' : '收藏') + '</span>') + '</button>';
  }
  function destCard(d) {
    return '<article class="card dest-card hover-lift">'
      + '<button type="button" class="open" data-go="dest" data-id="' + esc(d.id) + '">' + imgHTML(PHOTOS[d.id], '4/3', d.name)
      + '<span class="body"><span class="name"><b>' + esc(d.name) + '</b><span>' + esc(d.region) + '</span></span>'
      + '<span class="od-clamp-2 muted small">' + esc(d.summary) + '</span>'
      + '<span class="meta"><span>' + ic('calendar') + esc(d.bestSeason) + '</span><span>' + ic('clock') + '建议 ' + d.suggestedDays + ' 天</span></span>'
      + '<span class="od-cluster" style="--od-gap:6px;margin-top:4px">' + d.tags.map((x) => '<span class="tag">' + esc(x) + '</span>').join('') + '</span></span></button>'
      + favBtn(d, 'fav-btn') + '</article>';
  }

  async function loadDest(params) {
    const res = await Promise.all([TW.get('/api/destinations/' + encodeURIComponent(params.id)), TW.get('/api/favorites')]);
    S.dest = res[0].destination;
    S.favs = res[1].ids;
    return destHTML();
  }
  function destHTML() {
    const d = S.dest;
    const p = PHOTOS[d.id];
    const total = d.dailyPlan.reduce((s, x) => s + x.length, 0);
    return '<section class="hero dest-hero"' + bgStyle(p) + (p ? ' role="img" aria-label="' + esc(p.alt) + '"' : '') + '><div class="wrap">'
      + '<div class="hero-top"><button type="button" class="back-btn" data-go="dests">' + ic('left') + '<span>目的地</span></button>' + favBtn(d, 'btn btn-on-photo') + '</div>'
      + '<div><span class="badge badge-photo">' + esc(d.region) + '</span><h1 style="margin-top:12px">' + esc(d.name) + '</h1>'
      + '<p class="note">' + esc(d.summary) + '</p>'
      + '<div class="od-cluster" style="margin-top:14px;--od-gap:6px">' + d.tags.map((x) => '<span class="badge badge-photo">' + esc(x) + '</span>').join('') + '</div></div>'
      + '</div></section>'
      + '<div class="wrap"><div class="panel-grid" style="padding-top:32px"><div>'
      + '<div class="facts"><div class="fact"><span>最佳季节</span><span>' + esc(d.bestSeason) + '</span></div>'
      + '<div class="fact"><span>建议天数</span><span>' + d.suggestedDays + ' 天</span></div>'
      + '<div class="fact"><span>推荐地点</span><span>' + total + ' 处</span></div></div>'
      + '<section class="section"><h2 class="h2" style="margin-bottom:14px">必去亮点</h2><ul class="highlights">' + d.highlights.map((h) => '<li>' + ic('pin') + esc(h) + '</li>').join('') + '</ul></section>'
      + '<section class="section"><div class="section-head"><h2 class="h2">推荐路线</h2><span class="muted small">' + d.dailyPlan.length + ' 天 · ' + total + ' 个地点</span></div>'
      + '<div class="card card-pad" style="padding-block:4px">' + d.dailyPlan.map((day, i) => '<div class="route-day"><div class="d">DAY<b>' + (i + 1) + '</b></div><ol>'
        + day.map((x, j) => '<li><span class="time">' + (TIMES[j] || '') + '</span><span class="tag tag-dot" style="--dot:var(--t-' + guessType(x) + ')">' + TYPE[guessType(x)].label + '</span><span>' + esc(x) + '</span></li>').join('')
        + '</ol></div>').join('') + '</div></section>'
      + '</div><aside><div class="card card-pad od-stack" style="--od-gap:14px">'
      + '<h2 class="h3">按这条路线出发</h2><p class="muted small">选好日期,会自动创建行程并把每天的推荐地点导入「安排」,之后随时可以改。</p>'
      + '<button type="button" class="btn btn-primary btn-block" data-act="create-from-dest">' + ic('plus') + '<span>用这条路线建行程</span></button>'
      + '<button type="button" class="btn btn-ghost btn-block" data-act="hotels-from-dest">' + ic('bed') + '<span>查看当地酒店比价</span></button>'
      + '<button type="button" class="btn btn-ghost btn-block" data-act="ai-from-dest">' + ic('route') + '<span>让 AI 按我的偏好改</span></button>'
      + '</div></aside></div></div>';
  }

  // ============================ 酒店比价 ============================
  const H = () => (typeof window !== 'undefined' && window.TW_HOTELS) || null;
  function ensureHotelDates() {
    if (!S.hotelSearch.checkIn) S.hotelSearch.checkIn = addDays(localToday(), 7);
    if (!S.hotelSearch.checkOut || S.hotelSearch.checkOut <= S.hotelSearch.checkIn) {
      S.hotelSearch.checkOut = addDays(S.hotelSearch.checkIn, 2);
    }
  }
  async function loadHotels(params) {
    ensureHotelDates();
    if (params && params.city) S.hotelSearch.city = params.city;
    if (params && params.checkIn) S.hotelSearch.checkIn = params.checkIn;
    if (params && params.checkOut) S.hotelSearch.checkOut = params.checkOut;
    if (params && params.keyword != null) S.hotelSearch.keyword = params.keyword;
    const mod = H();
    if (!mod) return '<div class="wrap"><div class="empty"><h2 class="h3">酒店比价模块未加载</h2></div></div>';
    const data = await mod.searchHotels({
      city: S.hotelSearch.city,
      checkIn: S.hotelSearch.checkIn,
      checkOut: S.hotelSearch.checkOut,
      guests: S.hotelSearch.guests,
      keyword: S.hotelSearch.keyword,
    }, TW);
    S.hotelSearch.results = data.hotels || [];
    S.hotelSearch.meta = data.meta || null;
    return hotelsHTML();
  }
  function hotelsHTML() {
    const mod = H();
    if (!mod) return '<div class="wrap"><div class="empty"><h2 class="h3">酒店比价模块未加载</h2></div></div>';
    return mod.renderHotelSearchHTML(S.hotelSearch, ic);
  }
  async function loadHotelDetail(params) {
    ensureHotelDates();
    const mod = H();
    if (!mod) return '<div class="wrap"><div class="empty"><h2 class="h3">酒店比价模块未加载</h2></div></div>';
    S.hotelPhotoIdx = 0;
    const data = await mod.getHotelDetail(params.id, {
      city: S.hotelSearch.city,
      checkIn: S.hotelSearch.checkIn,
      checkOut: S.hotelSearch.checkOut,
      guests: S.hotelSearch.guests,
      cachedHotel: (S.hotelSearch.results || []).find((x) => x.hotelId === params.id) || null,
    }, TW);
    S.hotelDetail = data.hotel;
    return hotelDetailHTML();
  }
  function hotelDetailHTML() {
    const mod = H();
    if (!mod) return '<div class="wrap"><div class="empty"><h2 class="h3">酒店比价模块未加载</h2></div></div>';
    return mod.renderHotelDetailHTML(S.hotelDetail, S.hotelSearch, S.hotelPhotoIdx, ic);
  }
  async function openAddHotelToTripDialog() {
    const hotel = S.hotelDetail;
    if (!hotel) return;
    let trips = [];
    try {
      const r = await TW.get('/api/trips');
      trips = r.trips || [];
    } catch (e) {
      handleError(e);
      return;
    }
    if (!trips.length) {
      openConfirm({
        title: '还没有可加入的行程',
        text: '先创建一个行程，再把「' + hotel.name + '」加入住宿安排。',
        ok: '去创建行程',
        onOk: async () => { closeDialog(); openTripForm({ mode: 'new', preset: { destination: hotel.city || '' } }); },
      });
      return;
    }
    const tripOpts = trips.map((t) => ({ value: t.id, label: t.title + '（' + t.destination + ' · ' + fmtRange(t.startDate, t.endDate) + '）' }));
    const firstDays = Math.max(1, tripDays(trips[0]));
    const dayOpts = [];
    for (let i = 0; i < firstDays; i++) dayOpts.push({ value: i, label: '第 ' + (i + 1) + ' 天' });
    openDialog(dlgHead('加入行程住宿', hotel.name)
      + '<div class="dlg-body">'
      + '<div class="alert alert-bad" id="htl-add-sum" role="alert" hidden></div>'
      + fieldHTML({ id: 'htl-add-trip', label: '选择行程', tag: 'select', value: trips[0].id, options: tripOpts })
      + fieldHTML({ id: 'htl-add-day', label: '入住第几天', tag: 'select', value: 0, options: dayOpts })
      + '<div class="ticket-box check-row"><input type="checkbox" id="htl-add-booking" checked><label for="htl-add-booking">同时保存到该行程的「预订」模块</label></div>'
      + '</div>'
      + '<div class="dlg-foot"><button type="button" class="btn btn-quiet" data-act="dlg-close">取消</button>'
      + '<button type="button" class="btn btn-primary" data-act="hotel-save-to-trip">' + ic('check') + '<span>确认加入</span></button></div>',
    { cls: 'dlg-sm', trips });
  }

  // ============================ 我的（个人中心） ============================
  async function loadProfile() {
    const res = await Promise.all([
      TW.get('/api/stats').catch(() => ({ stats: {} })),
      TW.get('/api/favorites').catch(() => ({ ids: [] })),
      catalog().catch(() => []),
    ]);
    S.stats = res[0].stats || {};
    S.favs = res[1].ids || [];
    return profileHTML();
  }
  function profileHTML() {
    const u = S.user || {};
    const st = S.stats || {};
    const favDests = (S.catalog || []).filter((d) => S.favs.indexOf(d.id) >= 0);
    const themeBtn = (k, label, icon) => '<button type="button" data-act="theme" data-theme="' + k + '" aria-pressed="' + (S.theme === k) + '">' + ic(icon) + '<span>' + label + '</span></button>';
    return '<div class="wrap profile-page">'
      + '<section class="page-head"><div class="od-stack"><span class="eyebrow">我的</span>'
      + '<h1 class="h1">' + esc(u.nickname || '旅行者') + '</h1>'
      + '<p class="lead">账号：' + esc(u.account || '') + (S.conn.mode === 'demo' ? ' · 离线演示模式' : '') + '</p></div>'
      + '<button type="button" class="btn btn-ghost" data-act="account">' + ic('key') + '<span>账号详情</span></button></section>'
      + '<section class="section" aria-label="我的足迹"><div class="stats">'
      + '<div class="stat"><span class="k">行程总数</span><span class="v">' + (st.trips || 0) + '<small>段</small></span></div>'
      + '<div class="stat"><span class="k">去过的目的地</span><span class="v">' + (st.visitedDestinations || 0) + '<small>个</small></span></div>'
      + '<div class="stat"><span class="k">收藏目的地</span><span class="v">' + (st.favorites || S.favs.length || 0) + '<small>个</small></span></div>'
      + '<div class="stat"><span class="k">累计花费</span><span class="v"><span class="od-nowrap">' + money(st.totalSpent) + '</span></span></div>'
      + '</div></section>'
      + '<section class="section profile-grid">'
      + '<div class="card card-pad od-stack" style="--od-gap:16px">'
      + '<h2 class="h3">外观与偏好</h2>'
      + '<div class="seg" role="group" aria-label="主题">' + themeBtn('system', '跟随系统', 'monitor') + themeBtn('light', '浅色', 'sun') + themeBtn('dark', '深色', 'moon') + '</div>'
      + '<div class="od-cluster">'
      + '<button type="button" class="btn btn-ghost" data-go="hotels">' + ic('bed') + '<span>酒店比价</span></button>'
      + '<button type="button" class="btn btn-ghost" data-act="open-chat">' + ic('chat') + '<span>旅行问答</span></button>'
      + (u.role === 'admin' ? '<a class="btn btn-ghost" href="/admin">' + ic('monitor') + '<span>管理后台</span></a>' : '')
      + '</div></div>'
      + '<div class="card card-pad od-stack" style="--od-gap:14px">'
      + '<h2 class="h3">连接与账号</h2>'
      + '<p class="muted small">当前模式：' + (S.conn.mode === 'demo' ? '离线演示（数据保存在本地浏览器）' : '已连接后端服务') + '</p>'
      + '<div class="od-cluster">'
      + '<button type="button" class="btn btn-ghost" data-act="reconnect">' + ic('refresh') + '<span>重新检测连接</span></button>'
      + (S.conn.mode === 'demo' ? '<button type="button" class="btn btn-ghost" data-act="reset-demo">' + ic('refresh') + '<span>重置演示数据</span></button>' : '')
      + '<button type="button" class="btn btn-quiet" data-act="logout">' + ic('logout') + '<span>退出登录</span></button>'
      + '</div></div></section>'
      + (favDests.length ? '<section class="section"><div class="section-head"><h2 class="h2">我收藏的目的地</h2><button type="button" class="link-btn" data-go="dests">去探索' + ic('right') + '</button></div>'
        + '<div class="tiles od-rail">' + favDests.map(tileHTML).join('') + '</div></section>' : '')
      + '</div>';
  }

  function planActs(dest, days) {
    const acts = [];
    for (let i = 0; i < Math.min(days, 14); i++) {
      const plan = dest.dailyPlan[i];
      if (!plan) continue;
      plan.forEach((title, j) => acts.push({ dayIndex: i, title, time: TIMES[j], type: guessType(title) }));
    }
    return acts;
  }

  // ============================ AI ============================
  function resetAi() {
    S.ai = { ...S.ai, result: null, model: null, messages: [], prompt: '', sending: false,
      editing: false, pane: 'chat', request: S.ai.request + 1, scrollTop: 0, atBottom: true };
  }
  async function loadAi() {
    const session = TW.session();
    const owner = session ? session.scope + '@' + session.uid : null;
    if (S.ai.owner !== owner) { resetAi(); S.ai.owner = owner; }
    const ai = S.ai;
    try { ai.status = await TW.get('/api/ai/status'); } catch (e) {
      if (e.code === 'session_expired' || e.code === 'session_changed') throw e;
      ai.status = null;
    }
    // 路由挂载 DOM 之后恢复滚动；旧消息不重放出现动画。
    requestAnimationFrame(() => {
      const log = $('#chat-log');
      if (log && S.ai === ai) {
        log.scrollTop = ai.atBottom ? log.scrollHeight : ai.scrollTop;
        log.addEventListener('scroll', () => {
          ai.scrollTop = log.scrollTop;
          ai.atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
          const latest = $('#chat-latest');
          if (latest) latest.hidden = ai.atBottom;
        }, { passive: true });
      }
    });
    return aiHTML();
  }
  function aiHTML() {
    const off = S.ai.status && !S.ai.status.configured;
    const paneButton = (pane, label) => '<button type="button" data-act="ai-pane" data-pane="' + pane + '" aria-pressed="' + (S.ai.pane === pane) + '" aria-controls="ai-' + pane + '-pane">' + label + '</button>';
    return '<div class="wrap ai-page"><div class="creation-breadcrumb"><button type="button" class="link-btn" data-act="create-back">' + ic('left') + '返回' + (S.ai.from === 'trips' ? '我的行程' : '首页') + '</button></div>'
      + '<section class="page-head ai-page-head"><div class="od-stack"><h1 class="h1">一起调整旅行方案</h1><p class="lead">先说想去哪儿，再告诉我哪里要改。</p></div>'
      + '<button type="button" class="btn btn-ghost" data-act="ai-new"' + (S.ai.sending ? ' disabled' : '') + '>新方案</button></section>'
      + (off ? '<div class="alert alert-warn ai-notice" role="status">' + ic('info') + '<span>' + (S.conn.mode === 'demo' ? '暂无已发布的演示目的地，请先在管理后台发布目的地。' : 'AI 服务尚未配置，请联系管理员；你仍可手动创建行程。') + '</span></div>' : '')
      + (!S.ai.status ? '<div class="alert alert-warn ai-notice" role="status">' + ic('info') + '<span>无法确认 AI 是否可用，可以尝试发送，或重新打开此页。</span></div>' : '')
      + '<div class="seg ai-pane-switch" role="group" aria-label="对话与方案">' + paneButton('chat', '对话') + paneButton('plan', '当前方案') + '</div>'
      + '<div class="ai-layout" data-pane="' + S.ai.pane + '"><section class="ai-chat-pane" id="ai-chat-pane" aria-label="方案对话">' + aiChatHTML() + '</section>'
      + '<section class="ai-plan-pane" id="ai-plan-pane" aria-label="当前方案"><div id="ai-out">' + aiOutHTML() + '</div></section></div></div>';
  }
  function aiOutHTML() {
    if (S.ai.result) return itinHTML(S.ai.result);
    return '<div class="ai-empty od-stack">' + ic('route') + '<h2 class="h3">当前方案</h2><p class="small">发送旅行想法后，这里会出现按天安排。继续对话可以修改，满意后再保存为行程。</p>'
      + (S.ai.sending ? '<p role="status">正在生成方案…</p>' : '') + '</div>';
  }
  function itinHTML(it) {
    if (S.ai.editing) return itineraryEditHTML(it);
    const disabled = S.ai.sending ? ' disabled' : '';
    const total = it.days.reduce((s, d) => s + d.activities.length, 0);
    return '<article class="card itin"><header class="itin-head"><span class="eyebrow">' + esc(it.destination) + ' · ' + it.days.length + ' 天 · ' + total + ' 项安排</span>'
      + '<h2 class="h2">' + esc(it.title) + '</h2><p>' + esc(it.overview) + '</p></header>'
      + '<div class="itin-days">' + it.days.map((d) => '<div class="itin-day"><div class="d">第 <b>' + (d.dayIndex + 1) + '</b> 天</div><div>'
        + d.activities.map((a) => '<div class="itin-act"><span class="time">' + (a.time ? esc(a.time) : '—') + '</span><div><b>' + esc(a.title) + '</b>'
          + '<span class="tag">' + (TYPE[a.type] ? TYPE[a.type].label : esc(a.type)) + '</span>'
          + (a.note ? '<p>' + esc(a.note) + '</p>' : '') + '</div></div>').join('') + '</div></div>').join('') + '</div>'
      + '<footer class="itin-foot"><p class="hint">出发前请确认开放时间与交通。</p><div class="od-cluster">'
      + '<button type="button" class="btn btn-ghost" data-act="ai-edit"' + disabled + '>' + ic('edit') + '<span>编辑安排</span></button>'
      + '<button type="button" class="btn btn-primary" data-act="ai-save"' + disabled + '>' + ic('plus') + '<span>保存为行程</span></button></div></footer></article>';
  }
  function itineraryEditHTML(it) {
    const rootAttrs = (key) => 'data-ai-root="' + key + '"';
    return '<article class="card itin"><header class="itin-head"><h2 class="h2">编辑生成结果</h2><p>修改后再保存，当前内容尚未创建为行程。</p></header>'
      + '<div class="itin-days od-stack" style="--od-gap:24px">'
      + fieldHTML({ id: 'ar-title', label: '行程名称', value: it.title, attrs: 'maxlength="40" ' + rootAttrs('title') })
      + fieldHTML({ id: 'ar-destination', label: '目的地', value: it.destination, attrs: 'maxlength="40" ' + rootAttrs('destination') })
      + fieldHTML({ id: 'ar-overview', label: '行程介绍', tag: 'textarea', value: it.overview, attrs: 'rows="3" maxlength="1000" ' + rootAttrs('overview') })
      + it.days.map((day, di) => '<section class="ai-edit-day"><h3 class="h3">第 ' + (di + 1) + ' 天</h3>'
        + day.activities.map((a, ai) => {
          const prefix = 'ar-' + di + '-' + ai + '-';
          const attr = (key) => 'data-ai-prop="' + key + '" data-day="' + di + '" data-activity="' + ai + '"';
          return '<div class="ai-edit-activity"><div class="ai-edit-fields">'
            + fieldHTML({ id: prefix + 'time', label: '时间', type: 'time', value: a.time || '', attrs: attr('time') })
            + fieldHTML({ id: prefix + 'title', label: '安排 ' + (ai + 1), value: a.title, attrs: 'maxlength="120" ' + attr('title') })
            + '</div><div class="form-grid">'
            + fieldHTML({ id: prefix + 'type', label: '类型', tag: 'select', value: a.type, options: Object.keys(TYPE).map((key) => ({ value: key, label: TYPE[key].label })), attrs: attr('type') })
            + fieldHTML({ id: prefix + 'note', label: '备注', opt: true, value: a.note || '', attrs: 'maxlength="300" ' + attr('note') }) + '</div></div>';
        }).join('') + '</section>').join('')
      + '</div><footer class="itin-foot"><button type="button" class="btn btn-ghost" data-act="ai-edit">完成编辑</button>'
      + '<button type="button" class="btn btn-primary" data-act="ai-save">确认并保存</button></footer></article>';
  }
  function validateAiResult() {
    const it = S.ai.result;
    if (!it) return false;
    let field = !String(it.title || '').trim() || it.title.length > 120 ? 'ar-title'
      : !String(it.destination || '').trim() || it.destination.length > 120 ? 'ar-destination'
        : !String(it.overview || '').trim() || it.overview.length > 1000 ? 'ar-overview' : null;
    it.days.forEach((day, di) => day.activities.forEach((a, ai) => {
      if (!field && (!String(a.title || '').trim() || a.title.length > 120)) field = 'ar-' + di + '-' + ai + '-title';
      if (!field && a.time !== null && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(a.time)) field = 'ar-' + di + '-' + ai + '-time';
      if (!field && a.note && a.note.length > 300) field = 'ar-' + di + '-' + ai + '-note';
    }));
    if (!field) return true;
    S.ai.editing = true;
    renderAiOut();
    const el = document.getElementById(field);
    if (el) { el.setAttribute('aria-invalid', 'true'); el.focus(); }
    toast('请检查方案必填内容、字数和时间格式', 'bad');
    return false;
  }
  function updateAiField(el) {
    if (!S.ai.result) return;
    if (el.dataset.aiRoot) S.ai.result[el.dataset.aiRoot] = el.value;
    if (el.dataset.aiProp) {
      const day = S.ai.result.days[Number(el.dataset.day)];
      const activity = day && day.activities[Number(el.dataset.activity)];
      if (activity) activity[el.dataset.aiProp] = el.value || (el.dataset.aiProp === 'time' ? null : '');
    }
    if ((el.dataset.aiRoot || el.dataset.aiProp) && el.value.trim()) el.removeAttribute('aria-invalid');
  }
  function chatHistory() {
    const history = S.ai.messages.filter((m) => !m.failed && (m.role === 'me' || m.role === 'bot'))
      .slice(-20).map((m) => ({ role: m.role === 'me' ? 'user' : 'assistant', content: m.text }));
    // encodeURIComponent 的 UTF-8 百分号长度可跨浏览器/Node VM 计算，不引入依赖。
    const bytes = (value) => encodeURIComponent(JSON.stringify(value).toWellFormed()).replace(/%[0-9A-F]{2}|[^%]/g, 'x').length;
    while (history.length && bytes(history) > 24 * 1024) history.shift();
    return history;
  }
  function chatLogHTML() {
    if (!S.ai.messages.length && !S.ai.sending) return '<div class="chat-welcome od-stack"><h2 class="h3">这次想怎么旅行？</h2><p>告诉我目的地、天数和偏好，我先排一版。之后直接说哪里要改。</p></div>';
    let html = S.ai.messages.map((m, index, messages) => {
      const grouped = index > 0 && m.role !== 'err' && messages[index - 1].role === m.role;
      return '<div class="chat-message ' + (m.role === 'me' ? 'chat-mine' : m.role === 'err' ? 'chat-error' : 'chat-assistant') + (grouped ? ' chat-grouped' : '') + '" data-message-id="' + m.id + '">'
        + (!grouped ? '<span class="chat-author">' + (m.role === 'me' ? '我' : m.role === 'err' ? '未能更新' : '旅行助手') + '</span>' : '')
        + '<div class="chat-bubble">' + esc(m.text)
        + (m.role === 'err' ? '<button type="button" class="link-btn" data-act="chat-retry" data-id="' + m.id + '"' + (S.ai.sending ? ' disabled' : '') + '>重试这条要求</button>' : '') + '</div></div>';
    }).join('');
    if (S.ai.sending) html += '<div class="chat-pending" role="status"><span class="typing" aria-hidden="true"><i></i><i></i><i></i></span><span>正在调整方案…</span></div>';
    return html;
  }
  function aiChatHTML() {
    const off = S.ai.sending || S.ai.editing || Boolean(S.ai.status && !S.ai.status.configured);
    const inputDisabled = S.ai.editing || Boolean(S.ai.status && !S.ai.status.configured);
    return '<div class="card chat od-screen"><div class="chat-heading od-row"><h2 class="h3 od-fill">对话</h2><button type="button" class="link-btn" data-act="ai-show-plan">查看当前方案</button></div>'
      + '<div class="chat-scroll"><div class="chat-log" id="chat-log" role="log" aria-live="polite" aria-relevant="additions text">' + chatLogHTML() + '</div>'
      + '<button type="button" class="btn btn-ghost chat-latest" id="chat-latest" data-act="chat-latest"' + (S.ai.atBottom ? ' hidden' : '') + '>回到最新' + ic('down') + '</button></div>'
      + '<div class="chat-input"><div class="od-rail" id="chat-suggestions" aria-label="推荐要求">' + chatSuggestionsHTML(off) + '</div>'
      + '<div class="chat-row"><label class="sr-only" for="chat-msg">旅行想法或修改要求</label><textarea class="textarea od-fill" id="chat-msg" rows="1" maxlength="4000" data-enter="chat-send" aria-describedby="chat-msg-err chat-help" placeholder="说说旅行想法，或哪里要改"' + (inputDisabled ? ' disabled' : '') + (S.ai.sending ? ' readonly aria-busy="true"' : '') + '>' + esc(S.ai.prompt) + '</textarea>'
      + '<button type="button" class="btn btn-primary btn-icon" data-act="chat-send" aria-label="发送"' + (off ? ' disabled' : '') + '>' + ic('send') + '</button></div>'
      + '<p class="err" id="chat-msg-err" hidden></p><div class="chat-options od-row"><p class="hint od-fill" id="chat-help">' + (S.ai.editing ? '完成右侧编辑后可继续对话。' : 'Enter 发送，Shift+Enter 换行。') + '</p>'
      + '<label class="sr-only" for="ai-locale">输出语言</label><select class="select" id="ai-locale"' + (off ? ' disabled' : '') + '><option value="zh-CN"' + (S.ai.locale === 'zh-CN' ? ' selected' : '') + '>中文</option><option value="en"' + (S.ai.locale === 'en' ? ' selected' : '') + '>English</option></select></div></div></div>';
  }
  function chatSuggestionsHTML(disabled) {
    return (S.ai.result ? CHAT_SUGGEST : AI_SUGGEST).map((s) => '<button type="button" class="chip" data-act="chat-suggest" data-text="' + esc(s) + '"' + (disabled ? ' disabled' : '') + '>' + esc(s) + '</button>').join('');
  }
  function renderAiOut() {
    if (S.view !== 'ai' || !S.user) return;
    const out = $('#ai-out');
    if (out) out.innerHTML = aiOutHTML();
  }
  function scrollChat(smooth) {
    const log = $('#chat-log');
    if (!log) return;
    log.scrollTo({ top: log.scrollHeight, behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
    S.ai.atBottom = true;
    const latest = $('#chat-latest');
    if (latest) latest.hidden = true;
  }
  function renderChat(forceBottom) {
    if (S.view !== 'ai' || !S.user) return;
    const log = $('#chat-log');
    if (!log) return;
    const seen = new Set($$('[data-message-id]', log).map((el) => el.dataset.messageId));
    const previousTop = log.scrollTop;
    const follow = forceBottom || S.ai.atBottom;
    log.innerHTML = chatLogHTML();
    $$('[data-message-id]', log).forEach((el) => {
      if (seen.has(el.dataset.messageId)) return;
      el.classList.add('chat-fresh');
      el.addEventListener('animationend', () => el.classList.remove('chat-fresh'), { once: true });
    });
    if (follow) scrollChat(true); else log.scrollTop = previousTop;
    const off = S.ai.sending || S.ai.editing || Boolean(S.ai.status && !S.ai.status.configured);
    $$('#ai-locale, [data-act="chat-send"], [data-act="ai-new"]').forEach((el) => { el.disabled = el.dataset.act === 'ai-new' ? S.ai.sending : off; });
    const input = $('#chat-msg');
    if (input) {
      // readonly 阻止等待期间改写草稿，但不让 Enter 提交后浏览器丢失焦点。
      input.disabled = S.ai.editing || Boolean(S.ai.status && !S.ai.status.configured);
      input.readOnly = S.ai.sending;
      input.setAttribute('aria-busy', String(S.ai.sending));
    }
    const suggestions = $('#chat-suggestions');
    if (suggestions) suggestions.innerHTML = chatSuggestionsHTML(off);
    const help = $('#chat-help');
    if (help) help.textContent = S.ai.editing ? '完成方案编辑后可继续对话。' : 'Enter 发送，Shift+Enter 换行。';
    const pane = $('#ai-plan-pane');
    if (pane) pane.setAttribute('aria-busy', String(S.ai.sending));
  }
  async function sendPlanMessage(text) {
    if (S.ai.sending || S.ai.editing || (S.ai.status && !S.ai.status.configured)) return;
    const ai = S.ai;
    const history = chatHistory();
    const userMessage = { id: ++ai.nextId, role: 'me', text };
    ai.messages.push(userMessage);
    ai.messages = ai.messages.slice(-98);
    const request = ++ai.request;
    ai.sending = true;
    ai.prompt = '';
    const input = $('#chat-msg');
    if (input) { input.value = ''; input.style.height = ''; }
    renderChat(true);
    renderAiOut();
    try {
      const response = await TW.post('/api/ai/plan-chat', { message: text, locale: ai.locale, history, itinerary: ai.result });
      if (S.ai !== ai || ai.request !== request || !S.user) return;
      ai.result = response.itinerary;
      ai.model = response.model;
      ai.messages.push({ id: ++ai.nextId, role: 'bot', text: response.reply });
    } catch (e) {
      if (S.ai !== ai || ai.request !== request || !S.user) return;
      if (['session_expired', 'session_changed', 'account_disabled'].includes(e.code)) return;
      userMessage.failed = true;
      ai.messages.push({ id: ++ai.nextId, role: 'err', text: aiErrorMessage(e), retry: text });
    } finally {
      if (S.ai === ai && ai.request === request) {
        ai.sending = false;
        renderAiOut();
        renderChat(false);
        // 只有焦点仍在刚提交的控件上才归还；响应不抢走正在查看方案的焦点。
        const active = document.activeElement;
        if (S.view === 'ai' && active && (active.id === 'chat-msg' || active.dataset.act === 'chat-send')) {
          const again = $('#chat-msg');
          if (again) again.focus({ preventScroll: true });
        }
      }
    }
  }
  function aiErrorMessage(e) {
    switch (e.code) {
      case 'ai_unavailable': return 'AI 服务尚未配置，请联系管理员。';
      case 'ai_upstream_error': return 'AI 服务返回了异常结果，旧方案已保留，请重试。';
      case 'ai_timeout': return 'AI 响应超时，旧方案已保留，可以重试。';
      case 'ai_context_too_large': return '对话或方案过大，请精简后重试。';
      case 'ai_busy': return '上一条方案请求仍在处理中，请稍后重试。';
      case 'invalid_request': return '请检查描述和方案内容，每条要求最多 4000 字。';
      default: return e.message || '请求没有成功，旧方案已保留，请重试。';
    }
  }

  // ============================ 对话框 ============================
  function openDialog(html, opts) {
    const d = $('#dlg');
    if (!d.open) {
      S.dlgReturn = document.activeElement;
      S.dlgReturnKey = focusKey(document.activeElement);
    }
    S.dlg = opts || {};
    d.className = 'dlg' + (S.dlg.cls ? ' ' + S.dlg.cls : '');
    d.innerHTML = html;
    if (!d.open) d.showModal();
    const first = d.querySelector('[autofocus]') || d.querySelector('.dlg-body input, .dlg-body textarea, .dlg-body select') || d.querySelector('.dlg-foot .btn-primary, .dlg-foot .btn-danger');
    requestAnimationFrame(() => {
      if (d.open && first && first.isConnected) first.focus({ preventScroll: true });
    });
  }
  function closeDialog() {
    const d = $('#dlg');
    if (d.open) d.close();
  }
  function dlgHead(title, sub) {
    return '<div class="dlg-head"><div class="od-fill"><h2 id="dlg-title">' + esc(title) + '</h2>' + (sub ? '<p>' + esc(sub) + '</p>' : '') + '</div>'
      + '<button type="button" class="icon-btn" data-act="dlg-close" aria-label="关闭">' + ic('x') + '</button></div>';
  }

  function openConfirm(o) {
    openDialog(dlgHead(o.title) + '<div class="dlg-body"><p class="lead">' + esc(o.text) + '</p><div class="alert alert-bad" id="cf-sum" role="alert" hidden></div></div>'
      + '<div class="dlg-foot"><button type="button" class="btn btn-quiet" data-act="dlg-close">取消</button>'
      + '<button type="button" class="btn ' + (o.danger ? 'btn-danger' : 'btn-primary') + '" data-act="dlg-ok">' + esc(o.ok || '确定') + '</button></div>', { cls: 'dlg-sm', onOk: o.onOk });
  }

  function openTripForm(o) {
    const t = o.trip || {};
    const pre = o.preset || {};
    const start = t.startDate || pre.startDate || addDays(localToday(), 14);
    const end = t.endDate || pre.endDate || addDays(start, 2);
    const names = (S.catalog || []).map((d) => d.name);
    const title = o.mode === 'edit' ? '编辑行程' : o.mode === 'plan' ? '保存为行程' : '手动创建行程';
    const sub = o.mode === 'plan'
      ? (o.acts ? '会同时导入 ' + o.acts.length + ' 项安排' : '会按推荐路线自动导入每天的安排')
      : o.mode === 'edit' ? '修改名称、日期、预算或备注' : '先填基本信息,安排、待办、行李之后再加';
    openDialog(dlgHead(title, sub)
      + '<div class="dlg-body"><div class="alert alert-bad" id="tf-sum" role="alert" hidden></div>'
      + fieldHTML({ id: 'tf-title', label: '行程名称', value: t.title || pre.title || '', placeholder: '例如:京都 · 初冬红叶', attrs: 'maxlength="40" data-enter="tf-save"' })
      + fieldHTML({ id: 'tf-dest', label: '目的地', value: t.destination || pre.destination || '', placeholder: '例如:京都', attrs: 'maxlength="40" list="dl-dests" data-enter="tf-save"' })
      + '<datalist id="dl-dests">' + names.map((n) => '<option value="' + esc(n) + '"></option>').join('') + '</datalist>'
      + '<div class="form-grid">' + fieldHTML({ id: 'tf-start', label: '出发日期', type: 'date', value: start })
      + fieldHTML({ id: 'tf-end', label: '返回日期', type: 'date', value: end }) + '</div>'
      + fieldHTML({ id: 'tf-budget', label: '预算(元)', type: 'number', opt: true, value: t.budget != null ? t.budget : pre.budget || '', placeholder: '例如:8000', attrs: 'min="1" step="100" inputmode="decimal" data-enter="tf-save"' })
      + fieldHTML({ id: 'tf-members', label: '同行人', opt: true, value: (t.members || []).join('、'), placeholder: '例如:林夏、阿哲', hint: '多人用顿号或逗号隔开', attrs: 'maxlength="200"' })
      + fieldHTML({ id: 'tf-note', label: '备注', tag: 'textarea', opt: true, value: t.note || pre.note || '', placeholder: '这次旅行想要什么感觉?', attrs: 'maxlength="200" rows="3"' })
      + '</div><div class="dlg-foot"><button type="button" class="btn btn-quiet" data-act="dlg-close">取消</button>'
      + '<button type="button" class="btn btn-primary" data-act="tf-save">' + (o.mode === 'edit' ? '保存修改' : '创建行程') + '</button></div>',
    { mode: o.mode, acts: o.acts || null, planFrom: o.planFrom || null, members: (t.members || []).slice() });
  }

  async function createTripWithPlan(body, acts, btn) {
    busy(btn, true, acts && acts.length ? '正在创建行程…' : '创建中…');
    const payload = acts && acts.length ? { ...body, activities: acts } : body;
    let trip;
    try {
      trip = (await TW.post('/api/trips', payload)).trip;
    } catch (e) {
      busy(btn, false);
      if (e.code === 'session_expired') return;
      showFormAlert('tf-sum', e.message);
      return;
    }
    closeDialog();
    go('trip', { id: trip.id });
    toast(acts && acts.length ? '行程已创建,导入了 ' + acts.length + ' 项安排' : '行程已创建');
  }

  async function openAccount() {
    closeMenu();
    openDialog(dlgHead('账号信息') + '<div class="dlg-body" id="acct-body"><div class="skel" style="height:160px"></div></div>'
      + '<div class="dlg-foot"><button type="button" class="btn btn-primary" data-act="dlg-close">好的</button></div>', { cls: 'dlg-sm' });
    try {
      const u = await TW.me();
      S.user = u;
      renderChrome();
      const src = { local: '账号密码', huawei: '华为账号', sso: 'SSO 单点登录' };
      const body = $('#acct-body');
      if (!body) return;
      body.innerHTML = '<div class="od-row" style="--od-gap:14px"><span class="avatar avatar-lg">' + esc(initial(u.nickname)) + '</span><div class="od-fill"><b>' + esc(u.nickname) + '</b><span class="muted small" style="display:block">' + esc(u.account) + '</span></div></div>'
        + '<dl class="kv"><dt>登录方式</dt><dd>' + esc(src[u.source] || u.source) + '</dd>'
        + '<dt>角色</dt><dd>' + (u.role === 'admin' ? '管理员' : '普通用户') + '</dd>'
        + '<dt>用户 ID</dt><dd class="mono small">' + esc(u.id) + '</dd>'
        + '<dt>数据来源</dt><dd>' + (S.conn.mode === 'remote' ? '服务端 ' + esc(S.conn.base) : '离线演示（本浏览器）') + '</dd></dl>';
    } catch (e) {
      const body = $('#acct-body');
      if (body) body.innerHTML = '<div class="alert alert-bad">' + ic('alert') + '<span>' + esc(e.message) + '</span></div>';
    }
  }

  // ============================ 操作 ============================
  function findIn(list, id) { return S.trip ? S.trip[list].find((x) => x.id === id) : null; }

  async function toggleItem(list, el, path, key) {
    const item = findIn(list, el.dataset.id);
    if (!item) return;
    const next = !item.done;
    item.done = next;
    refreshTrip();
    try {
      const r = await TW.put(tp(path + encodeURIComponent(item.id)), { done: next });
      Object.assign(item, r[key]);
    } catch (e) {
      item.done = !next;
      refreshTrip();
      handleError(e);
    }
  }
  async function deleteItem(list, el, path, focusId, msg) {
    if (!armed(el)) return;
    const id = el.dataset.id;
    busy(el, true, '删除中');
    try {
      await TW.del(tp(path + encodeURIComponent(id)));
      S.trip[list] = S.trip[list].filter((x) => x.id !== id);
      if (list === 'activities' && typeof P.cleanDayActivityOrder === 'function') P.cleanDayActivityOrder(S.trip);
      refreshTrip({ focus: focusId });
      toast(msg);
    } catch (e) {
      busy(el, false);
      disarm();
      handleError(e);
    }
  }
  async function addActivity(body, btn, clear) {
    if (btn) busy(btn, true, '添加中…');
    try {
      const r = await TW.post(tp('/activities'), body);
      S.trip.activities.push(r.activity);
      clearLocalOrder(S.day);
      refreshTrip({ clear: clear || [], focus: clear ? '#act-title' : null });
      toast('已添加到第 ' + (body.dayIndex + 1) + ' 天');
      return true;
    } catch (e) {
      if (btn) busy(btn, false);
      handleError(e);
      return false;
    }
  }

  // 本地自定义顺序：只在前端暂存，成功后以服务端 trip 为准。
  const localOrder = {};
  function clearLocalOrder(day) { if (day != null) delete localOrder[day]; }
  function orderedForDay(t, day) {
    const list = actsForDay(t, day, true);
    const ids = day === 'out' ? null : localOrder[day];
    if (!ids || !ids.length) return list;
    const rank = new Map(ids.map((id, i) => [id, i]));
    return list.slice().sort((x, y) => {
      const rx = rank.has(x.id) ? rank.get(x.id) : Number.MAX_SAFE_INTEGER;
      const ry = rank.has(y.id) ? rank.get(y.id) : Number.MAX_SAFE_INTEGER;
      return rx === ry ? 0 : rx - ry;
    });
  }
  function parseMembers(text) {
    return String(text || '').split(/[、,，\s]+/).map((s) => s.trim()).filter(Boolean).filter((s, i, arr) => arr.indexOf(s) === i);
  }
  async function moveActivity(el, delta) {
    if (S.day === 'out' || !S.trip) return;
    const day = S.day;
    const a = findIn('activities', el.dataset.id);
    if (!a || a.dayIndex !== day) return;
    const list = orderedForDay(S.trip, day).filter((x) => x.dayIndex === day);
    const idx = list.indexOf(a);
    const j = idx + delta;
    if (idx < 0 || j < 0 || j >= list.length) return;
    const prev = localOrder[day];
    const next = list.slice();
    next[idx] = list[j]; next[j] = a;
    const ids = next.map((x) => x.id);
    localOrder[day] = ids;
    refreshTrip({ focus: '[data-act="' + (delta < 0 ? 'move-act-up' : 'move-act-down') + '"][data-id="' + CSS.escape(a.id) + '"]' });
    try {
      const r = await TW.put(tp('/days/' + day + '/order'), { activityIds: ids });
      if (r && r.trip) S.trip = r.trip;
      delete localOrder[day];
      refreshTrip();
    } catch (e) {
      if (prev) localOrder[day] = prev; else delete localOrder[day];
      refreshTrip();
      handleError(e);
    }
  }
  async function setFav(id, on, btn) {
    const prev = S.favs.slice();
    S.favs = on ? Array.from(new Set(S.favs.concat(id))) : S.favs.filter((x) => x !== id);
    syncFavButtons(id);
    try {
      const r = on ? await TW.post('/api/favorites/' + encodeURIComponent(id)) : await TW.del('/api/favorites/' + encodeURIComponent(id));
      S.favs = r.ids;
      syncFavButtons(id);
      if (S.view === 'dests') {
        const sub = $('#dest-sub');
        if (sub) sub.textContent = destSub();
        if (S.favOnly) { $('#dest-results').innerHTML = destResults(); }
      }
      toast(on ? '已收藏' : '已取消收藏');
    } catch (e) {
      S.favs = prev;
      syncFavButtons(id);
      handleError(e);
    }
    if (btn && document.body.contains(btn)) btn.focus();
  }
  function syncFavButtons(id) {
    const on = S.favs.indexOf(id) >= 0;
    $$('[data-act="fav"][data-id="' + CSS.escape(id) + '"]').forEach((b) => {
      b.setAttribute('aria-pressed', String(on));
      const l = b.querySelector('.fav-label');
      if (l) l.textContent = on ? '已收藏' : '收藏';
    });
  }

  async function doReconnect(btn, base, fromLogin, mode) {
    const prev = S.conn.mode + '@' + S.conn.base;
    busy(btn, true, '检测中…');
    S.conn = mode === 'demo' ? await TW.useDemo() : mode === 'remote' ? await TW.leaveDemo()
      : await TW.connect(base || (S.conn.explicitBase ? S.conn.base : undefined));
    busy(btn, false);
    const changed = prev !== S.conn.mode + '@' + S.conn.base;
    S.loginNotice = null;
    if (fromLogin) {
      if (await afterConnect(prev)) return;
      if (S.conn.mode === 'remote') S.connOpen = false;
      showLogin();
      if (S.conn.mode === 'offline') toast('未连接服务，请稍后重试', 'bad');
      return;
    }
    if (changed) {
      S.user = null;
      closeMenu();
      if (await afterConnect(prev)) return;
      if (S.conn.mode === 'offline') S.loginNotice = '未连接服务，请重新检测连接或显式选择离线演示。';
      showLogin();
      return;
    }
    renderChrome();
    if (S.conn.mode === 'offline') toast('未连接服务，请稍后重试', 'bad');
  }

  const ACT = {
    // ---- 通用 ----
    retry() { route(); },
    'dlg-close'() { closeDialog(); },
    async 'dlg-ok'(btn) {
      if (!S.dlg || !S.dlg.onOk) return closeDialog();
      busy(btn, true);
      try { await S.dlg.onOk(); } catch (e) {
        busy(btn, false);
        if (e.code !== 'session_expired') showFormAlert('cf-sum', e.message);
      }
    },
    'focus-field'(el) { const f = document.getElementById(el.dataset.id); if (f) f.focus(); },
    async copy(el) {
      const text = el.dataset.text;
      try {
        await navigator.clipboard.writeText(text);
        toast('确认号已复制');
      } catch (e) {
        toast('复制没有成功,确认号是 ' + text, 'bad');
      }
    },

    // ---- 登录 ----
    'sso-login'() { TW.ssoLogin('/'); },
    async 'use-demo'(btn) { await doReconnect(btn, null, true, 'demo'); },
    async 'leave-demo'(btn) { await doReconnect(btn, null, true, 'remote'); },
    'auth-mode'(el) {
      S.authMode = el.dataset.mode === 'register' && S.auth && S.auth.methods.password && S.auth.methods.register ? 'register' : 'login';
      S.loginNotice = null;
      showLogin();
      const t = $('#login [data-act="auth-mode"][data-mode="' + S.authMode + '"]');
      if (t) t.focus();
    },
    'fill-demo'() {
      S.lf.acc = TW.DEMO_ACCOUNT.account;
      S.lf.pw = TW.DEMO_ACCOUNT.password;
      $('#lf-acc').value = S.lf.acc;
      $('#lf-pw').value = S.lf.pw;
      setErr('lf-acc', '');
      setErr('lf-pw', '');
      $('#lf-sum').hidden = true;
      $('[data-act="auth-submit"]').focus();
    },
    'pw-toggle'(btn) {
      const i = $('#lf-pw');
      const show = i.type === 'password';
      i.type = show ? 'text' : 'password';
      btn.setAttribute('aria-pressed', String(show));
      btn.setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
      btn.innerHTML = ic(show ? 'eyeoff' : 'eye');
    },
    huawei() {
      const n = $('#huawei-note');
      n.hidden = false;
      n.setAttribute('role', 'status');
    },
    'conn-open'() {
      S.connOpen = true;
      $('#conn-card').innerHTML = connCardHTML();
      $('#api-base').focus();
    },
    async 'reconnect-login'(btn) { await doReconnect(btn, null, true); },
    async 'connect-base'() {
      if (!checkAll(['api-base'])) return;
      await doReconnect($('#conn-card [data-act="connect-base"]'), val('api-base').trim().replace(/\/+$/, ''), true);
    },
    async 'auth-submit'() {
      const btn = $('#login [data-act="auth-submit"]');
      const reg = S.authMode === 'register';
      if (!checkAll(reg ? ['lf-nick', 'lf-acc', 'lf-pw'] : ['lf-acc', 'lf-pw'], 'lf-sum')) return;
      const acc = val('lf-acc').trim();
      const pw = val('lf-pw');
      const nick = reg ? val('lf-nick').trim() : '';
      busy(btn, true, reg ? '正在注册…' : '正在登录…');
      try {
        S.user = reg ? await TW.register(acc, nick, pw) : await TW.login(acc, pw);
        S.lf = { nick: '', acc: '', pw: '' };
        S.authMode = 'login';
        showApp();
        toast(reg ? '注册成功,欢迎你,' + S.user.nickname : '欢迎回来,' + S.user.nickname);
      } catch (e) {
        busy(btn, false);
        if (e.code === 'account_exists') setErr('lf-acc', e.message);
        else if (e.code === 'invalid_grant') setErr('lf-pw', e.message);
        else showFormAlert('lf-sum', e.message);
      }
    },

    // ---- 外壳 ----
    menu() { if (S.menuOpen) closeMenu(); else openMenu(); },
    theme(el) {
      S.theme = el.dataset.theme;
      TW.store.set('tw.theme', S.theme);
      applyTheme();
      $('#me-menu').innerHTML = menuHTML();
      const b = $('#me-menu [data-act="theme"][data-theme="' + S.theme + '"]');
      if (b) b.focus();
    },
    async reconnect(btn) { await doReconnect(btn, null, false); },
    account() { return openAccount(); },
    'open-chat'() { closeMenu(); S.ai.pane = 'chat'; return go('ai'); },
    'reset-demo'() {
      closeMenu();
      openConfirm({
        title: '重置演示数据?',
        text: '你在演示模式里新建或修改的行程、收藏都会被清掉,恢复成初始示例,并需要重新登录。',
        ok: '重置',
        danger: true,
        onOk: async () => {
          resetAi();
          TW.resetDemo();
          S.user = null;
          S.trip = null;
          S.lf = { nick: '', acc: TW.DEMO_ACCOUNT.account, pw: TW.DEMO_ACCOUNT.password };
          S.loginNotice = '演示数据已恢复初始状态,请重新登录。';
          closeDialog();
          showLogin();
        },
      });
    },
    async logout(btn) {
      resetAi();
      busy(btn, true, '正在退出…');
      await TW.logout();
      S.user = null;
      S.trip = null;
      closeMenu();
      if (S.conn.mode === 'demo') S.lf = { nick: '', acc: TW.DEMO_ACCOUNT.account, pw: '' };
      showLogin();
      toast('已退出登录');
    },

    // ---- 首页 / 列表 ----
    'new-trip'(el) { openCreateMenu(el); },
    'manual-trip'() { closeCreateMenu(true); return catalog().catch(() => null).then(() => openTripForm({ mode: 'new' })); },
    async 'smart-trip'() {
      closeCreateMenu(true);
      S.ai.pane = 'chat';
      await go('ai');
      const prompt = $('#chat-msg');
      if (prompt && !prompt.disabled) prompt.focus();
    },
    'create-back'() { return go(S.ai.from === 'trips' ? 'trips' : 'home'); },
    async scope(el) {
      if (S.scope === el.dataset.scope) return;
      S.scope = el.dataset.scope;
      $$('[data-act="scope"]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.scope === S.scope)));
      const body = $('#trips-body');
      body.setAttribute('aria-busy', 'true');
      const seq = S.seq;
      const timer = setTimeout(() => { body.innerHTML = '<div class="od-grid cards">' + '<div class="skel" style="height:300px"></div>'.repeat(3) + '</div>'; }, 300);
      try {
        await fetchTrips();
        clearTimeout(timer);
        if (seq !== S.seq) return;
        body.innerHTML = tripsBody();
      } catch (e) {
        clearTimeout(timer);
        body.innerHTML = errorHTML(e);
        handleError(e);
      }
      body.removeAttribute('aria-busy');
    },

    // ---- 行程 ----
    tab(el) { switchTab(el.dataset.tab, el.dataset.sub); },
    'checklist-sub'(el) {
      S.checklistSub = el.dataset.sub || 'todo';
      refreshTrip();
    },
    'memories-sub'(el) {
      S.memoriesSub = el.dataset.sub || 'journal';
      refreshTrip();
    },
    async 'copy-rail'(el) {
      const text = el.dataset.text || '';
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        toast('已复制站名与车次：' + text);
      } catch (e) {
        toast('请手动复制：' + text);
      }
    },
    'toggle-prep'(el) { toggleItem('prep', el, '/prep/', 'item'); },
    'del-prep'(el) { deleteItem('prep', el, '/prep/', '#pr-title', '行前准备已删除'); },
    async 'add-prep'(el, title) {
      const quick = typeof title === 'string';
      if (!quick && !checkAll(['pr-title'])) return;
      const text = quick ? title : val('pr-title').trim();
      const dueDate = quick ? '' : val('pr-due');
      const btn = quick ? el : $('#trip-panel [data-act="add-prep"]');
      busy(btn, true, '添加中…');
      try {
        const body = { title: text };
        if (dueDate) body.dueDate = dueDate;
        const r = await TW.post(tp('/prep'), body);
        if (!Array.isArray(S.trip.prep)) S.trip.prep = [];
        S.trip.prep.push(r.item);
        refreshTrip({ clear: quick ? [] : ['pr-title', 'pr-due'], focus: '#pr-title' });
      } catch (e) {
        busy(btn, false);
        handleError(e);
      }
    },
    'add-prep-quick'(el) { return ACT['add-prep'](el, el.dataset.title); },
    'del-doc'(el) { deleteItem('documents', el, '/documents/', '#doc-title', '文档已删除'); },
    async 'add-doc'() {
      if (!checkAll(['doc-title'])) return;
      const btn = $('#trip-panel [data-act="add-doc"]');
      const body = { title: val('doc-title').trim(), category: val('doc-cat') || 'other' };
      if (val('doc-ref').trim()) body.docNo = val('doc-ref').trim();
      if (val('doc-note').trim()) body.note = val('doc-note').trim();
      busy(btn, true, '保存中…');
      try {
        const r = await TW.post(tp('/documents'), body);
        if (!Array.isArray(S.trip.documents)) S.trip.documents = [];
        S.trip.documents.push(r.document);
        refreshTrip({ clear: ['doc-title', 'doc-ref', 'doc-note'], focus: '#doc-title' });
        toast('文档已保存');
      } catch (e) {
        busy(btn, false);
        handleError(e);
      }
    },
    'share-trip'(button) { if (S.trip && window.TripShare) TripShare.open(S.trip, button); },
    'edit-trip'() { openTripForm({ mode: 'edit', trip: S.trip }); },
    'delete-trip'() {
      const t = S.trip;
      openConfirm({
        title: '删除这段行程?',
        text: '「' + t.title + '」的安排、待办、行李、花费、预订和日记会一起删除,无法恢复。',
        ok: '删除行程',
        danger: true,
        onOk: async () => {
          await TW.del('/api/trips/' + encodeURIComponent(t.id));
          closeDialog();
          S.trip = null;
          go('trips');
          toast('行程已删除');
        },
      });
    },
    async 'tf-save'() {
      const btn = $('#dlg [data-act="tf-save"]');
      if (!checkAll(['tf-title', 'tf-dest', 'tf-start', 'tf-end', 'tf-budget'], 'tf-sum')) return;
      const b = val('tf-budget').trim();
      const members = parseMembers(val('tf-members'));
      const body = {
        title: val('tf-title').trim(),
        destination: val('tf-dest').trim(),
        startDate: val('tf-start'),
        endDate: val('tf-end'),
        note: val('tf-note').trim(),
      };
      if (members.length) body.members = members;
      const dlg = S.dlg || {};
      if (dlg.mode === 'edit') {
        body.budget = b ? Number(b) : null;
        const prevMembers = (dlg.members || []).slice();
        const membersChanged = members.join('\u0000') !== prevMembers.join('\u0000');
        busy(btn, true, '保存中…');
        try {
          const r = await TW.put(tp(), body);
          S.trip = r.trip;
          if (membersChanged) {
            const mr = await TW.put(tp('/members'), { members });
            if (mr && mr.trip) S.trip = mr.trip;
            else S.trip.members = members;
          }
          closeDialog();
          $('#main').innerHTML = '<div>' + tripHTML() + '</div>';
          document.title = S.trip.title + ' · 行程有谱';
          toast('行程已更新');
        } catch (e) {
          busy(btn, false);
          if (e.code !== 'session_expired') showFormAlert('tf-sum', e.message);
        }
        return;
      }
      if (b) body.budget = Number(b);
      let acts = dlg.acts || [];
      if (dlg.planFrom) acts = planActs(dlg.planFrom, diffDays(body.startDate, body.endDate) + 1);
      await createTripWithPlan(body, acts, btn);
    },

    day(el) {
      S.day = el.dataset.day === 'out' ? 'out' : Number(el.dataset.day);
      refreshTrip({ focus: '[data-act="day"][data-day="' + el.dataset.day + '"]' });
    },
    'toggle-activity'(el) { toggleItem('activities', el, '/activities/', 'activity'); },
    'del-activity'(el) { deleteItem('activities', el, '/activities/', '#act-title', '安排已删除'); },
    'act-type'(el) {
      const type = el.dataset.type;
      if (!TYPE[type]) return;
      S.actType = type;
      const box = $('#trip-panel .add-box');
      if (!box) return;
      $$('.node-types [data-act="act-type"]', box).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.type === type)));
      const prevTitle = val('act-title');
      const host = document.getElementById('act-fields');
      if (host) host.innerHTML = activityFieldsHTML('act', type, S.day, null);
      const title = document.getElementById('act-title');
      if (title) title.value = prevTitle;
      const sum = document.getElementById('act-sum');
      if (sum) { sum.hidden = true; sum.innerHTML = ''; }
    },
    async 'add-activity'() {
      const type = TYPE[S.actType] ? S.actType : 'sightseeing';
      const errs = validateActivityFields('act', type);
      const sum = document.getElementById('act-sum');
      if (errs.length) {
        errs.forEach(([k, m]) => setErr('act-' + k, m));
        if (sum) {
          sum.innerHTML = ic('alert') + '<div><strong>请修正 ' + errs.length + ' 处</strong><ul>'
            + errs.map(([k, m]) => '<li><button type="button" class="link-btn" data-act="focus-field" data-id="act-' + k + '">' + esc(m) + '</button></li>').join('') + '</ul></div>';
          sum.hidden = false;
        }
        const first = document.getElementById('act-' + errs[0][0]);
        if (first) first.focus();
        return;
      }
      if (sum) { sum.hidden = true; sum.innerHTML = ''; }
      const body = Object.assign({ dayIndex: S.day }, readActivityFields('act', type));
      const title = String(body.title || '').trim();
      if (!title) return;
      body.title = title;
      const clear = ['act-title', 'act-time', 'act-note', 'act-desc', 'act-address', 'act-from', 'act-to', 'act-vehicle', 'act-dep-date', 'act-dep-time', 'act-arr-date', 'act-arr-time', 'act-checkin', 'act-checkout', 'act-loc-tag', 'act-tk-price', 'act-tk-from', 'act-tk-until', 'act-tk-days'];
      await addActivity(body, $('#trip-panel [data-act="add-activity"]'), clear);
    },
    async 'add-suggest'(el) {
      const title = el.dataset.title;
      const taken = new Set(S.trip.activities.filter((a) => a.dayIndex === S.day && a.time).map((a) => a.time));
      const time = TIMES.find((x) => !taken.has(x)) || null;
      const body = { dayIndex: S.day, title, type: guessType(title) };
      if (time) body.time = time;
      el.disabled = true;
      await addActivity(body, null, null);
    },
    async 'swap-day'(el) {
      const day = Number(el.dataset.day);
      const sel = document.getElementById('day-swap-target');
      const target = sel ? Number(sel.value) : NaN;
      if (!Number.isInteger(target) || target === day || target < 0 || target >= tripDays(S.trip)) return;
      busy(el, true, '交换中…');
      try {
        const r = await TW.post(tp('/days/swap'), { dayA: day, dayB: target });
        if (r && r.trip) S.trip = r.trip;
        clearLocalOrder(day); clearLocalOrder(target);
        S.day = target;
        refreshTrip({ focus: '[data-act="day"][data-day="' + target + '"]' });
        toast('已交换第 ' + (day + 1) + ' 天与第 ' + (target + 1) + ' 天');
      } catch (e) {
        busy(el, false);
        handleError(e);
      }
    },
    async 'move-act-up'(el) { await moveActivity(el, -1); },
    async 'move-act-down'(el) { await moveActivity(el, 1); },
    'edit-activity'(el) {
      const a = findIn('activities', el.dataset.id);
      if (!a) return;
      const type = TYPE[a.type] ? a.type : 'sightseeing';
      const n = tripDays(S.trip);
      const dayOpts = [];
      for (let i = 0; i < Math.max(n, a.dayIndex + 1); i++) dayOpts.push({ value: i, label: '第 ' + (i + 1) + ' 天' });
      const typeOpts = planningActTypes().map((k) => ({ value: k, label: TYPE[k].label }));
      openDialog(dlgHead('编辑安排', '第 ' + (a.dayIndex + 1) + ' 天 · ' + TYPE[type].label)
        + '<div class="dlg-body">'
        + '<div class="alert alert-bad" id="ea-sum" role="alert" hidden></div>'
        + '<div class="form-grid">'
        + fieldHTML({ id: 'ea-day', label: '所属天数', tag: 'select', value: a.dayIndex, options: dayOpts })
        + fieldHTML({ id: 'ea-type', label: '节点类型', tag: 'select', value: type, options: typeOpts })
        + '</div>'
        + '<div id="ea-fields">' + activityFieldsHTML('ea', type, a.dayIndex, a) + '</div>'
        + '<button type="button" class="icon-btn" data-act="ea-delete" aria-label="删除这个安排">' + ic('trash') + '</button>'
        + '</div>'
        + '<div class="dlg-foot"><button type="button" class="btn btn-quiet" data-act="dlg-close">取消</button><button type="button" class="btn btn-primary" data-act="ea-save">保存</button></div>',
      { cls: 'dlg-sm', id: a.id });
    },
    'ea-type-change'(el) {
      const a = S.dlg && findIn('activities', S.dlg.id);
      const type = el.value;
      if (!a || !TYPE[type]) return;
      const draft = Object.assign({}, a, {
        title: val('ea-title') || a.title,
        note: val('ea-note'),
        description: val('ea-desc'),
      });
      const host = document.getElementById('ea-fields');
      if (host) host.innerHTML = activityFieldsHTML('ea', type, a.dayIndex, draft);
    },
    async 'ea-delete'(el) {
      const a = S.dlg && findIn('activities', S.dlg.id);
      if (!a) return closeDialog();
      if (!armed(el, '确认删除')) return;
      busy(el, true, '删除中');
      try {
        await TW.del(tp('/activities/' + encodeURIComponent(a.id)));
        S.trip.activities = S.trip.activities.filter((x) => x.id !== a.id);
        if (typeof P.cleanDayActivityOrder === 'function') P.cleanDayActivityOrder(S.trip);
        clearLocalOrder(S.day);
        closeDialog();
        refreshTrip({ focus: '#act-title' });
        toast('安排已删除');
      } catch (e) {
        busy(el, false);
        disarm();
        handleError(e);
      }
    },
    async 'ea-save'() {
      const btn = $('#dlg [data-act="ea-save"]');
      const a = findIn('activities', S.dlg.id);
      if (!a) return closeDialog();
      const type = TYPE[val('ea-type')] ? val('ea-type') : a.type;
      const errs = validateActivityFields('ea', type);
      if (errs.length) {
        errs.forEach(([k, m]) => setErr('ea-' + k, m));
        showFormAlert('ea-sum', errs.map((x) => x[1]).join('；'));
        const first = document.getElementById('ea-' + errs[0][0]);
        if (first) first.focus();
        return;
      }
      const body = readActivityFields('ea', type);
      body.title = String(body.title || '').trim();
      const daySel = document.getElementById('ea-day');
      if (daySel) body.dayIndex = Number(daySel.value);
      busy(btn, true, '保存中…');
      try {
        const prevDay = a.dayIndex;
        const r = await TW.put(tp('/activities/' + encodeURIComponent(a.id)), body);
        const idx = S.trip.activities.findIndex((x) => x.id === a.id);
        if (idx >= 0) S.trip.activities[idx] = r.activity;
        if (S.trip.dayActivityOrder && prevDay !== r.activity.dayIndex) {
          if (Array.isArray(S.trip.dayActivityOrder[String(prevDay)])) {
            S.trip.dayActivityOrder[String(prevDay)] = S.trip.dayActivityOrder[String(prevDay)].filter((id) => id !== a.id);
          }
          const targetKey = String(r.activity.dayIndex);
          const targetList = Array.isArray(S.trip.dayActivityOrder[targetKey]) ? S.trip.dayActivityOrder[targetKey] : [];
          if (!targetList.includes(a.id)) S.trip.dayActivityOrder[targetKey] = targetList.concat(a.id);
        }
        clearLocalOrder(S.day);
        clearLocalOrder(prevDay);
        if (body.dayIndex != null) clearLocalOrder(body.dayIndex);
        closeDialog();
        refreshTrip();
        toast('安排已更新');
      } catch (e) {
        busy(btn, false);
        if (e.code !== 'session_expired') showFormAlert('ea-sum', e.message);
      }
    },

    'toggle-todo'(el) { toggleItem('todos', el, '/todos/', 'todo'); },
    'del-todo'(el) { deleteItem('todos', el, '/todos/', '#td-title', '待办已删除'); },
    async 'add-todo'(el, title) {
      const quick = typeof title === 'string';
      if (!quick && !checkAll(['td-title'])) return;
      const text = quick ? title : val('td-title').trim();
      const btn = quick ? el : $('#trip-panel [data-act="add-todo"]');
      busy(btn, true, '添加中…');
      try {
        const r = await TW.post(tp('/todos'), { title: text });
        S.trip.todos.push(r.todo);
        refreshTrip({ clear: quick ? [] : ['td-title'], focus: '#td-title' });
      } catch (e) {
        busy(btn, false);
        handleError(e);
      }
    },
    'add-todo-quick'(el) { return ACT['add-todo'](el, el.dataset.title); },

    'toggle-pack'(el) { toggleItem('packing', el, '/packing/', 'item'); },
    'del-pack'(el) { deleteItem('packing', el, '/packing/', '#pk-name', '已从清单移除'); },
    async 'add-pack'() {
      if (!checkAll(['pk-name'])) return;
      const btn = $('#trip-panel [data-act="add-pack"]');
      busy(btn, true, '添加中…');
      try {
        const r = await TW.post(tp('/packing'), { name: val('pk-name').trim() });
        S.trip.packing.push(r.item);
        refreshTrip({ clear: ['pk-name'], focus: '#pk-name' });
      } catch (e) {
        busy(btn, false);
        if (e.status === 409) setErr('pk-name', e.message);
        else handleError(e);
      }
    },
    async 'pack-template'(btn) {
      const before = S.trip.packing.length;
      busy(btn, true, '补齐中…');
      try {
        const r = await TW.post(tp('/packing/template'));
        S.trip = r.trip;
        refreshTrip({ focus: '#pk-name' });
        const added = S.trip.packing.length - before;
        toast(added ? '补上了 ' + added + ' 件常用物品' : '常用物品都已经在清单里了');
      } catch (e) {
        busy(btn, false);
        handleError(e);
      }
    },

    async 'set-budget'() {
      if (!checkAll(['bd-amount'])) return;
      const btn = $('#trip-panel [data-act="set-budget"]');
      busy(btn, true, '保存中…');
      try {
        const r = await TW.put(tp('/budget'), { budget: Number(val('bd-amount')) });
        S.trip = r.trip;
        refreshTrip({ clear: ['bd-amount'], focus: '#bd-amount' });
        toast('预算已设为 ' + money(S.trip.budget));
      } catch (e) {
        busy(btn, false);
        handleError(e);
      }
    },
    async 'clear-budget'(btn) {
      if (!armed(btn, '确认清除')) return;
      busy(btn, true, '清除中…');
      try {
        const r = await TW.put(tp('/budget'), { budget: null });
        S.trip = r.trip;
        refreshTrip({ focus: '#bd-amount' });
        toast('预算已清除');
      } catch (e) {
        busy(btn, false);
        disarm();
        handleError(e);
      }
    },
    async 'add-expense'() {
      if (!checkAll(['exp-title', 'exp-amount'], 'exp-sum')) return;
      const btn = $('#trip-panel [data-act="add-expense"]');
      const body = { title: val('exp-title').trim(), amount: Number(val('exp-amount')), category: val('exp-cat') };
      const currency = val('exp-currency').trim();
      if (currency && currency !== 'CNY') body.currency = currency;
      const payer = val('exp-payer').trim();
      if (payer) body.payer = payer;
      const participants = parseMembers(val('exp-participants'));
      if (participants.length) body.participants = participants;
      busy(btn, true, '记录中…');
      try {
        const r = await TW.post(tp('/expenses'), body);
        S.trip.expenses.push(r.expense);
        refreshTrip({ clear: ['exp-title', 'exp-amount'], focus: '#exp-title' });
        toast('记下了 ' + fmtExpAmount(r.expense));
      } catch (e) {
        busy(btn, false);
        handleError(e);
      }
    },
    'del-expense'(el) { deleteItem('expenses', el, '/expenses/', '#exp-title', '花费已删除'); },

    'bk-type'(el) {
      S.bkType = el.dataset.type;
      $$('#trip-panel [data-act="bk-type"]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.type === S.bkType)));
      const title = $('#bk-title');
      if (title) title.placeholder = S.bkType === 'hotel' ? '例如:祇园町屋民宿' : S.bkType === 'other' ? '例如:冰河湖游船' : '例如:上海 → 大阪';
    },
    async 'add-booking'() {
      if (!checkAll(['bk-title', 'bk-start', 'bk-end'], 'bk-sum')) return;
      const btn = $('#trip-panel [data-act="add-booking"]');
      const body = { type: S.bkType, title: val('bk-title').trim() };
      const opt = { provider: 'bk-provider', confirmationNo: 'bk-conf', note: 'bk-note' };
      Object.keys(opt).forEach((k) => { const v = val(opt[k]).trim(); if (v) body[k] = v; });
      if (val('bk-start')) body.start = new Date(val('bk-start')).toISOString();
      if (val('bk-end')) body.end = new Date(val('bk-end')).toISOString();
      busy(btn, true, '保存中…');
      try {
        const r = await TW.post(tp('/bookings'), body);
        S.trip.bookings.push(r.booking);
        S.trip.bookings.sort((a, b) => String(a.start || '9999').localeCompare(String(b.start || '9999')));
        refreshTrip({ clear: ['bk-title', 'bk-provider', 'bk-conf', 'bk-start', 'bk-end', 'bk-note'], focus: '#bk-title' });
        toast('预订已保存');
      } catch (e) {
        busy(btn, false);
        if (e.code !== 'session_expired') showFormAlert('bk-sum', e.message);
      }
    },
    'del-booking'(el) { deleteItem('bookings', el, '/bookings/', '#bk-title', '预订已删除'); },

    'jn-mood'(el) {
      S.jnMood = el.dataset.mood;
      $$('#trip-panel [data-act="jn-mood"]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mood === S.jnMood)));
    },
    async 'add-journal'() {
      if (!checkAll(['jn-text'])) return;
      const btn = $('#trip-panel [data-act="add-journal"]');
      const body = { dayIndex: Number(val('jn-day')), text: val('jn-text').trim(), mood: S.jnMood };
      if (val('jn-title').trim()) body.title = val('jn-title').trim();
      busy(btn, true, '保存中…');
      try {
        const r = await TW.post(tp('/journal'), body);
        S.trip.journal.push(r.entry);
        refreshTrip({ clear: ['jn-title', 'jn-text'], focus: '#jn-text' });
        toast('日记已保存');
      } catch (e) {
        busy(btn, false);
        handleError(e);
      }
    },
    'del-journal'(el) { deleteItem('journal', el, '/journal/', '#jn-text', '日记已删除'); },

    async 'add-member'(el, name) {
      const quick = typeof name === 'string';
      if (!quick && !checkAll(['mb-name'])) return;
      const who = quick ? name : val('mb-name').trim();
      const btn = quick ? el : $('#trip-panel [data-act="add-member"]');
      busy(btn, true, '添加中…');
      try {
        const r = await TW.put(tp('/members'), { members: S.trip.members.concat(who) });
        S.trip = r.trip;
        refreshTrip({ clear: quick ? [] : ['mb-name'], focus: '#mb-name' });
        toast(who + ' 已加入同行');
      } catch (e) {
        busy(btn, false);
        handleError(e);
      }
    },
    'add-me'(el) { return ACT['add-member'](el, S.user.nickname); },
    async 'del-member'(el) {
      if (!armed(el, '确认移除')) return;
      const i = Number(el.dataset.i);
      const who = S.trip.members[i];
      busy(el, true, '移除中');
      try {
        const r = await TW.put(tp('/members'), { members: S.trip.members.filter((_, j) => j !== i) });
        S.trip = r.trip;
        refreshTrip({ focus: '#mb-name' });
        toast(who + ' 已移出同行');
      } catch (e) {
        busy(el, false);
        disarm();
        handleError(e);
      }
    },

    // ---- 目的地 ----
    fav(el) { setFav(el.dataset.id, el.getAttribute('aria-pressed') !== 'true', el); },
    'dest-tag'(el) {
      S.destTag = el.dataset.tag;
      $$('[data-act="dest-tag"]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tag === S.destTag)));
      $('#dest-results').innerHTML = destResults();
    },
    'fav-only'(el) {
      S.favOnly = !S.favOnly;
      el.setAttribute('aria-pressed', String(S.favOnly));
      $('#dest-results').innerHTML = destResults();
    },
    'reset-filters'() {
      S.destQ = '';
      S.destTag = '全部';
      S.favOnly = false;
      $('#main').innerHTML = '<div>' + destsHTML() + '</div>';
      $('#dest-q').focus();
    },
    async 'clear-favs'(btn) {
      if (!armed(btn, '确认清空')) return;
      busy(btn, true, '清空中…');
      try {
        const r = await TW.put('/api/favorites', { ids: [] });
        S.favs = r.ids;
        $('#dest-results').innerHTML = destResults();
        $('#dest-sub').textContent = destSub();
        toast('收藏已清空');
      } catch (e) {
        busy(btn, false);
        disarm();
        handleError(e);
      }
    },
    'create-from-dest'() {
      const d = S.dest;
      const start = addDays(localToday(), 14);
      openTripForm({
        mode: 'plan',
        planFrom: d,
        preset: { title: d.name + ' · ' + d.suggestedDays + ' 日游', destination: d.name, startDate: start, endDate: addDays(start, d.suggestedDays - 1) },
      });
    },
    async 'ai-from-dest'() {
      const d = S.dest;
      S.ai.pane = 'chat';
      await go('ai');
      S.ai.prompt = (S.ai.result ? '把当前方案改为' : '') + d.name + ' ' + d.suggestedDays + ' 天，';
      const p = $('#chat-msg');
      if (p && !p.disabled) { p.value = S.ai.prompt; p.focus(); p.setSelectionRange(p.value.length, p.value.length); }
    },
    'hotels-from-dest'() {
      const d = S.dest;
      S.hotelSearch.city = d ? d.name : '京都';
      S.hotelSearch.keyword = '';
      return go('hotels');
    },
    'hotels-from-trip'() {
      const t = S.trip;
      if (t) {
        S.hotelSearch.city = t.destination;
        S.hotelSearch.checkIn = t.startDate;
        S.hotelSearch.checkOut = t.endDate > t.startDate ? t.endDate : addDays(t.startDate, 1);
        S.hotelSearch.keyword = '';
      }
      return go('hotels');
    },

    // ---- 酒店比价 ----
    async 'hotel-search'() {
      const city = val('htl-city').trim() || S.hotelSearch.city || '京都';
      S.hotelSearch.city = city;
      S.hotelSearch.checkIn = val('htl-checkin') || S.hotelSearch.checkIn;
      S.hotelSearch.checkOut = val('htl-checkout') || S.hotelSearch.checkOut;
      S.hotelSearch.guests = Number(val('htl-guests') || 2);
      S.hotelSearch.keyword = val('htl-keyword').trim();
      const mod = H();
      if (!mod) return;
      const btn = $('#main [data-act="hotel-search"]');
      busy(btn, true, '搜索中…');
      try {
        const data = await mod.searchHotels({
          city: S.hotelSearch.city,
          checkIn: S.hotelSearch.checkIn,
          checkOut: S.hotelSearch.checkOut,
          guests: S.hotelSearch.guests,
          keyword: S.hotelSearch.keyword,
        }, TW);
        S.hotelSearch.results = data.hotels || [];
        S.hotelSearch.meta = data.meta || null;
        $('#main').innerHTML = '<div>' + hotelsHTML() + '</div>';
      } catch (e) {
        busy(btn, false);
        handleError(e);
      }
    },
    'hotel-quick-city'(el) {
      S.hotelSearch.city = el.dataset.city || '京都';
      const input = $('#htl-city');
      if (input) input.value = S.hotelSearch.city;
      return ACT['hotel-search']();
    },
    'hotel-reset-filters'() {
      S.hotelSearch.channel = 'all';
      S.hotelSearch.priceRange = 'all';
      S.hotelSearch.star = 'all';
      S.hotelSearch.sort = 'default';
      S.hotelSearch.keyword = '';
      $('#main').innerHTML = '<div>' + hotelsHTML() + '</div>';
    },
    'hotel-photo'(el) {
      const idx = Number(el.dataset.i);
      if (!Number.isInteger(idx) || idx < 0) return;
      S.hotelPhotoIdx = idx;
      const imgs = (S.hotelDetail && Array.isArray(S.hotelDetail.images) && S.hotelDetail.images.length) ? S.hotelDetail.images : [];
      const mainImg = $('#hotel-main-photo');
      if (mainImg && imgs[idx]) mainImg.src = imgs[idx];
      $$('[data-act="hotel-photo"]').forEach((b) => {
        const on = Number(b.dataset.i) === idx;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-pressed', String(on));
      });
    },
    'hotel-add-to-trip'() { return openAddHotelToTripDialog(); },
    async 'hotel-save-to-trip'() {
      const hotel = S.hotelDetail;
      if (!hotel) return closeDialog();
      const tripId = val('htl-add-trip');
      const dayIndex = Number(val('htl-add-day') || 0);
      const alsoBooking = Boolean($('#htl-add-booking') && $('#htl-add-booking').checked);
      const btn = $('#dlg [data-act="hotel-save-to-trip"]');
      busy(btn, true, '加入中…');
      try {
        await TW.post('/api/trips/' + encodeURIComponent(tripId) + '/activities', {
          dayIndex,
          type: 'hotel',
          title: hotel.name.slice(0, 60),
          address: hotel.address || null,
          checkInTime: '15:00',
          checkOutTime: '12:00',
          note: hotel.lowestReferencePrice != null ? '参考价约 ¥' + hotel.lowestReferencePrice + '/晚（以官方页面为准）' : null,
        });
        if (alsoBooking) {
          const bestOffer = (hotel.offers || []).slice().sort((a, b) => (a.referencePrice ?? Infinity) - (b.referencePrice ?? Infinity))[0];
          const bkBody = {
            type: 'hotel',
            title: hotel.name.slice(0, 60),
            provider: bestOffer ? (bestOffer.channel === 'fliggy' ? '飞猪' : '携程') : '酒店比价',
            note: '来源：酒店比价，实际价格与履约以官方平台为准',
          };
          if (hotel.lowestReferencePrice != null && Number.isFinite(Number(hotel.lowestReferencePrice))) {
            bkBody.priceCents = Math.round(Number(hotel.lowestReferencePrice) * 100);
          }
          if (hotel.currency) bkBody.currency = hotel.currency;
          if (bestOffer && bestOffer.channel) bkBody.sourceProvider = bestOffer.channel;
          if (hotel.hotelId) bkBody.hotelId = hotel.hotelId;
          if (bestOffer && (bestOffer.h5Url || bestOffer.deeplinkUrl)) bkBody.outboundUrl = bestOffer.h5Url || bestOffer.deeplinkUrl;
          await TW.post('/api/trips/' + encodeURIComponent(tripId) + '/bookings', bkBody).catch(() => null);
        }
        closeDialog();
        toast('已将「' + hotel.name + '」加入行程住宿');
      } catch (e) {
        busy(btn, false);
        if (e.code !== 'session_expired') showFormAlert('htl-add-sum', e.message);
      }
    },

    // ---- AI ----
    'ai-edit'() {
      if (S.ai.sending) return;
      if (S.ai.editing && !validateAiResult()) return;
      S.ai.editing = !S.ai.editing;
      renderAiOut();
      renderChat(false);
      const target = $('#ar-title') || $('#ai-out [data-act="ai-edit"]');
      if (target) target.focus();
    },
    'ai-pane'(el) {
      S.ai.pane = el.dataset.pane === 'plan' ? 'plan' : 'chat';
      // display:none 后再显示会重启动画，切面板前清掉一次性标记。
      $$('#chat-log .chat-fresh').forEach((message) => message.classList.remove('chat-fresh'));
      const layout = $('.ai-layout');
      if (layout) layout.dataset.pane = S.ai.pane;
      $$('.ai-pane-switch [data-act="ai-pane"]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.pane === S.ai.pane)));
      if (S.ai.pane === 'chat') {
        const log = $('#chat-log');
        if (log) log.scrollTop = S.ai.atBottom ? log.scrollHeight : S.ai.scrollTop;
      }
    },
    'ai-show-plan'() { ACT['ai-pane']({ dataset: { pane: 'plan' } }); },
    'ai-new'() {
      if (S.ai.sending) return;
      const start = () => { resetAi(); closeDialog(); route(); };
      if (!S.ai.result && !S.ai.messages.length) { start(); return; }
      openConfirm({ title: '开始新方案？', text: '当前对话和未保存的方案将被清空，已保存的行程不受影响。', ok: '开始新方案', onOk: start });
    },
    async 'ai-save'() {
      const it = S.ai.result;
      if (!it || S.ai.sending) return;
      if (!validateAiResult()) return;
      const acts = [];
      it.days.forEach((d) => d.activities.forEach((a) => {
        const x = { dayIndex: d.dayIndex, title: a.title, type: a.type };
        if (a.time) x.time = a.time;
        if (a.note) x.note = a.note;
        acts.push(x);
      }));
      const start = addDays(localToday(), 14);
      const seq = S.seq;
      await catalog().catch(() => null);
      if (seq !== S.seq || !S.user || S.ai.result !== it || S.ai.sending) return;
      openTripForm({ mode: 'plan', acts,
        preset: { title: it.title.slice(0, 40), destination: it.destination.slice(0, 40), startDate: start, endDate: addDays(start, it.days.length - 1), note: '' },
      });
    },
    'chat-suggest'(el) {
      const m = $('#chat-msg');
      if (!m || m.disabled) return;
      m.value = el.dataset.text;
      S.ai.prompt = m.value;
      return ACT['chat-send']();
    },
    'chat-retry'(el) {
      const message = S.ai.messages.find((m) => m.id === Number(el.dataset.id));
      if (message && message.retry) return sendPlanMessage(message.retry);
    },
    'chat-latest'() { scrollChat(true); },
    async 'chat-send'() {
      const m = $('#chat-msg');
      if (!m || S.ai.sending || S.ai.editing || !checkAll(['chat-msg'])) return;
      S.ai.locale = val('ai-locale') || S.ai.locale;
      return sendPlanMessage(m.value.trim());
    },
  };

  // 点击与回车共用提交入口，防止同一异步操作重复提交。
  const pendingActions = new Set();
  async function invokeAction(name, element, event) {
    const action = ACT[name];
    if (!action || pendingActions.has(name)) return;
    pendingActions.add(name);
    try { await action(element, event); }
    catch (e) { handleError(e); }
    finally { pendingActions.delete(name); }
  }

  // ============================ 事件 ============================
  function wire() {
    document.addEventListener('click', (e) => {
      if (S.createOpen && !e.target.closest('#create-menu') && !e.target.closest('[data-act="new-trip"]')) closeCreateMenu();
      if (S.menuOpen && !e.target.closest('#me-menu') && !e.target.closest('#me-btn')) closeMenu();
      const otaLink = e.target.closest('[data-ota-click]');
      if (otaLink) {
        const mod = H();
        if (mod && typeof mod.recordOutboundClick === 'function') {
          mod.recordOutboundClick({
            channel: otaLink.dataset.channel,
            hotelId: otaLink.dataset.hotelId,
            channelHotelId: otaLink.dataset.channelHotelId || undefined,
            hotelName: otaLink.dataset.hotelName || undefined,
            city: otaLink.dataset.city || S.hotelSearch.city,
            checkIn: S.hotelSearch.checkIn,
            checkOut: S.hotelSearch.checkOut,
            referencePrice: otaLink.dataset.price !== '' ? Number(otaLink.dataset.price) : undefined,
            currency: otaLink.dataset.currency || 'CNY',
          }, TW);
        }
        return;
      }
      const el = e.target.closest('[data-act],[data-go]');
      if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
      if (armedEl && el !== armedEl) disarm();
      if (el.dataset.act) {
        e.preventDefault();
        invokeAction(el.dataset.act, el, e);
        return;
      }
      e.preventDefault();
      closeMenu();
      go(el.dataset.go, el.dataset.id ? { id: el.dataset.id } : null);
    });

    document.addEventListener('input', (e) => {
      const t = e.target;
      if (!t.id) return;
      updateAiField(t);
      t.dataset.dirty = '1';
      if (t.getAttribute('aria-invalid') === 'true' && V[t.id]) check(t.id);
      if (t.id === 'lf-acc') S.lf.acc = t.value;
      else if (t.id === 'lf-pw') S.lf.pw = t.value;
      else if (t.id === 'lf-nick') S.lf.nick = t.value;
      else if (t.id === 'dest-q') { S.destQ = t.value; $('#dest-results').innerHTML = destResults(); }
      else if (t.id === 'chat-msg') {
        S.ai.prompt = t.value;
        t.style.height = '';
        t.style.height = Math.min(160, t.scrollHeight + 2) + 'px';
      }
      if (t.id === 'tf-start' && $('#tf-end') && $('#tf-end').dataset.dirty) check('tf-end');
      if (t.id === 'bk-start' && $('#bk-end') && val('bk-end')) check('bk-end');
    });

    document.addEventListener('change', (e) => {
      const t = e.target;
      updateAiField(t);
      if (t.id === 'ai-locale') S.ai.locale = t.value;
      if (t.id === 'ea-type') ACT['ea-type-change'](t);
      if (t.id === 'tf-members') setErr('tf-members', '');
      if (t.id === 'htl-channel' || t.id === 'htl-price' || t.id === 'htl-star' || t.id === 'htl-sort') {
        if (t.id === 'htl-channel') S.hotelSearch.channel = t.value;
        else if (t.id === 'htl-price') S.hotelSearch.priceRange = t.value;
        else if (t.id === 'htl-star') S.hotelSearch.star = t.value;
        else if (t.id === 'htl-sort') S.hotelSearch.sort = t.value;
        if (S.view === 'hotels') $('#main').innerHTML = '<div>' + hotelsHTML() + '</div>';
      }
      if (t.id === 'htl-add-trip' && S.dlg && Array.isArray(S.dlg.trips)) {
        const picked = S.dlg.trips.find((x) => x.id === t.value);
        const daySel = $('#htl-add-day');
        if (picked && daySel) {
          const n = Math.max(1, tripDays(picked));
          let html = '';
          for (let i = 0; i < n; i++) html += '<option value="' + i + '">第 ' + (i + 1) + ' 天</option>';
          daySel.innerHTML = html;
        }
      }
    });

    document.addEventListener('focusout', (e) => {
      const t = e.target;
      if (!t.id || !V[t.id] || !t.dataset.dirty) return;
      if (e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('[data-act="dlg-close"]')) return;
      check(t.id);
    });

    document.addEventListener('keydown', (e) => {
      const t = e.target;
      if (S.createOpen && e.key === 'Escape') { e.preventDefault(); closeCreateMenu(true); return; }
      if (S.createOpen && t.closest && t.closest('#create-menu') && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
        const items = $$('#create-menu button');
        let next = items.indexOf(t);
        next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (next + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        e.preventDefault();
        if (items[next]) items[next].focus();
        return;
      }
      if (S.createOpen && e.key === 'Tab') closeCreateMenu(true);
      if (e.key === 'Escape' && S.menuOpen) { closeMenu(true); return; }
      if (e.key === 'Enter' && t.dataset && t.dataset.enter) {
        if (e.isComposing || e.keyCode === 229) return;
        if (t.tagName === 'TEXTAREA' && e.shiftKey) return;
        e.preventDefault();
        invokeAction(t.dataset.enter, t, e);
        return;
      }
      if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'Home' || e.key === 'End') && t.getAttribute && t.getAttribute('role') === 'tab') {
        const tabs = $$('[role="tab"]', t.parentElement);
        const i = tabs.indexOf(t);
        let n = i;
        if (e.key === 'ArrowRight') n = (i + 1) % tabs.length;
        else if (e.key === 'ArrowLeft') n = (i - 1 + tabs.length) % tabs.length;
        else if (e.key === 'Home') n = 0;
        else n = tabs.length - 1;
        e.preventDefault();
        tabs[n].focus();
        tabs[n].click();
      }
    });

    const dlg = $('#dlg');
    dlg.addEventListener('click', (e) => { if (e.target === dlg) closeDialog(); });
    dlg.addEventListener('close', () => {
      if (dlg.open) return;
      S.dlg = null;
      dlg.innerHTML = '';
      const previous = S.dlgReturn;
      const selector = S.dlgReturnKey;
      S.dlgReturn = null;
      S.dlgReturnKey = null;
      requestAnimationFrame(() => {
        if (dlg.open) return;
        const appVisible = !$('#app').hidden;
        let target = previous && previous.isConnected ? previous : selector ? document.querySelector(selector) : null;
        if (!target || target.disabled || target.closest('[hidden]')) {
          target = appVisible ? $('#main .btn-primary') || $('#me-btn') : $('#login [data-act="auth-submit"]');
        }
        if (target) target.focus({ preventScroll: true });
      });
    });

    let historyTimer;
    const restoreHistory = () => {
      clearTimeout(historyTimer);
      historyTimer = setTimeout(() => {
        if (!S.user || $('#app').hidden) return;
        const next = parseHash();
        const currentKey = S.view ? hashOf(S.view, S.params) : null;
        if (currentKey === hashOf(next.view, next.params)) return;
        if (currentKey) S.scroll[currentKey] = window.scrollY;
        S.pushNav = false;
        route(next);
      }, 0);
    };
    window.addEventListener('popstate', restoreHistory);
    window.addEventListener('hashchange', restoreHistory);
    window.addEventListener('resize', () => closeCreateMenu());
    window.addEventListener('scroll', () => { if (S.createOpen) closeCreateMenu(); }, { passive: true });
    let demoRefreshTimer;
    function refreshDemoViews() {
      clearTimeout(demoRefreshTimer);
      demoRefreshTimer = setTimeout(async () => {
        if (!S.conn || S.conn.mode !== 'demo' || document.visibilityState === 'hidden') return;
        if (document.querySelector('dialog[open]')) return;
        TW.reloadDemo();
        S.catalog = null;
        if (S.user && !$('#app').hidden) {
          try {
            const user = await TW.me();
            if (document.querySelector('dialog[open]')) return;
            S.user = user;
            renderChrome();
            route();
          } catch (e) { handleError(e); }
        }
      }, 80);
    }
    window.addEventListener('focus', refreshDemoViews);
    document.addEventListener('visibilitychange', refreshDemoViews);
    window.addEventListener('storage', (e) => { if (e.key === 'tw.demo.changed') refreshDemoViews(); });
  }

  boot();
})();
