/* 行程有谱 · 连接层
 * 默认连接同源真实 API（file:// 使用 localhost，可用 ?api= 覆盖）。
 * 服务不可达时保持离线；只有显式选择演示或本地文件预览才使用演示数据。
 */
(function () {
  'use strict';

  const DEFAULT_BASE = 'http://localhost:17652';
  const DEMO_ACCOUNT = { account: '13800138000', password: 'tripwise' };
  const SSO_ERRORS = Object.freeze({
    sso_disabled: 'SSO 登录未开启',
    transaction_expired: '登录请求已过期，请重新发起 SSO 登录',
    state_mismatch: '登录校验失败，请重新发起 SSO 登录',
    missing_code: '认证服务没有返回授权码，请重试',
    provider_error: '认证服务拒绝了本次登录',
    not_allowed: '该账号不允许登录本站，请联系管理员',
    account_disabled: '账号已停用，请联系管理员',
    discovery_failed: '无法连接认证服务，请稍后重试',
    token_exchange_failed: '认证服务换取令牌失败，请重试',
    invalid_id_token: '认证结果校验失败，请重试',
    invalid_grant: 'SSO 登录凭证无效或已过期，请重新登录',
    login_method_disabled: '该登录方式已关闭，请使用其他登录方式',
    internal_error: 'SSO 登录失败，请稍后重试',
  });
  const ssoErrorMessage = (code) => Object.prototype.hasOwnProperty.call(SSO_ERRORS, code)
    ? SSO_ERRORS[code] : 'SSO 登录失败，请重试或联系管理员';
  const pendingSso = { code: null, error: null };
  // Run synchronously, before the page router or any async connection attempt.
  (function captureSsoReturn() {
    const hash = new URLSearchParams(location.hash.slice(1));
    const query = new URLSearchParams(location.search);
    pendingSso.code = hash.get('sso_code');
    pendingSso.error = query.get('auth_error');
    if (!hash.has('sso_code') && !query.has('auth_error')) return;
    const hadCode = hash.has('sso_code');
    hash.delete('sso_code');
    query.delete('auth_error');
    const fragment = hadCode ? (hash.size ? '#' + hash.toString() : '') : location.hash;
    history.replaceState(null, '', location.pathname + (query.size ? '?' + query.toString() : '') + fragment);
  })();

  // ---------- 存储:localStorage 不可用时退回内存 ----------
  const mem = {};
  let ls = null;
  try { ls = window.localStorage; ls.setItem('__tw', '1'); ls.removeItem('__tw'); } catch (e) { ls = null; }
  const store = {
    get(k) {
      let raw = null;
      if (ls) { try { raw = ls.getItem(k); } catch (e) { raw = null; } }
      if (raw == null && k in mem) raw = mem[k];
      if (raw == null) return null;
      try { return JSON.parse(raw); } catch (e) { return null; }
    },
    set(k, v) {
      const raw = JSON.stringify(v);
      mem[k] = raw;
      if (ls) { try { ls.setItem(k, raw); } catch (e) { /* 配额满时只留内存 */ } }
    },
    del(k) {
      delete mem[k];
      if (ls) { try { ls.removeItem(k); } catch (e) { /* ignore */ } }
    },
  };

  class ApiError extends Error {
    constructor(status, code, message, fields) {
      super(message);
      this.status = status;
      this.code = code;
      if (fields && typeof fields === 'object' && !Array.isArray(fields)) {
        this.fields = Object.fromEntries(Object.entries(fields).filter(([, value]) => typeof value === 'string'));
      }
    }
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
  const uid = () => {
    if (window.crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      return (c === 'x' ? r : ((r & 3) | 8)).toString(16);
    });
  };

  // ---------- 连接状态 ----------
  const C = { mode: 'pending', base: DEFAULT_BASE, authMode: null, service: null, checkedAt: null, sameOrigin: false, explicitBase: false };
  let authCfg = null;
  let demoOptIn = false;
  let session = null;
  // 身份代数：退出、切换账号/连接时递增，旧请求据此作废。
  let sessionGeneration = 0;
  // 登录代数：每次交互式登录（含重新登录同一账号）递增，用作废登录前发起的请求。
  let authGeneration = 0;
  let connectionGeneration = 0;
  let refreshing = null;
  const lostHandlers = [];

  function initialBase() {
    let q = null;
    try { q = new URLSearchParams(location.search).get('api'); } catch (e) { q = null; }
    if (q) return q;
    if (location.protocol === 'http:' || location.protocol === 'https:') return location.origin;
    return store.get('tw.base') || DEFAULT_BASE;
  }
  const normBase = (b) => String(b || '').trim().replace(/\/+$/, '');
  const sessionKey = () => 'tw.session.' + (C.mode === 'demo' ? 'demo' : 'remote@' + C.base);
  function wantsDemo() {
    let saved = false;
    try { saved = window.sessionStorage.getItem('tw.demo.optin') === '1'; } catch (e) { /* 内存选择仍有效 */ }
    return demoOptIn || saved || new URLSearchParams(location.search).get('demo') === '1';
  }

  async function connect(base) {
    const target = normBase(base || initialBase()) || DEFAULT_BASE;
    const explicit = Boolean(base || new URLSearchParams(location.search).get('api'));
    const generation = ++connectionGeneration;
    sessionGeneration++;
    session = null;
    refreshing = null;
    Object.assign(C, { mode: 'pending', base: target, authMode: null, service: null,
      sameOrigin: target === location.origin, explicitBase: explicit });
    authCfg = null;
    if (explicit) store.set('tw.base', target);
    let result;
    let timer;
    if (wantsDemo()) {
      result = { mode: 'demo', authMode: 'local', service: 'tripwise-demo' };
    } else try {
      const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      timer = setTimeout(() => ctrl && ctrl.abort(), 4000);
      const res = await fetch(target + '/api/health', { signal: ctrl ? ctrl.signal : undefined, cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data || data.status !== 'ok') throw new Error('unhealthy');
      result = { mode: 'remote', authMode: data.authMode || 'local', service: data.service || null };
    } catch (e) {
      result = location.protocol === 'file:'
        ? { mode: 'demo', authMode: 'local', service: 'tripwise-demo' }
        : { mode: 'offline', authMode: null, service: null };
    } finally { clearTimeout(timer); }
    if (generation !== connectionGeneration) return conn();
    Object.assign(C, result, { checkedAt: Date.now() });
    if (C.mode === 'remote' || C.mode === 'demo') restoreSession();
    return conn();
  }

  async function useDemo() {
    demoOptIn = true;
    try { window.sessionStorage.setItem('tw.demo.optin', '1'); } catch (e) { /* 内存选择仍有效 */ }
    return connect(C.explicitBase ? C.base : undefined);
  }
  async function leaveDemo() {
    demoOptIn = false;
    try { window.sessionStorage.removeItem('tw.demo.optin'); } catch (e) { /* ignore */ }
    const q = new URLSearchParams(location.search);
    if (q.has('demo')) {
      q.delete('demo');
      history.replaceState(null, '', location.pathname + (q.size ? '?' + q.toString() : '') + location.hash);
    }
    return connect(C.explicitBase ? C.base : undefined);
  }

  const conn = () => ({ ...C });
  const getSession = () => (session ? { ...session, user: session.user ? { ...session.user } : null } : null);

  // 会话对象不可变：令牌轮换时整体替换，迟到的旧响应仍能按身份识别。
  // 身份由存储键（scope）与用户 id 决定，只有退出、换用户、换服务才改变身份。
  function makeSession(data, prev) {
    return {
      access_token: data.access_token,
      refresh_token: data.refresh_token || (prev && prev.refresh_token) || null,
      expires_at: Date.now() + (Number(data.expires_in) || 7200) * 1000,
      user: data.user || (prev && prev.user) || null,
      scope: sessionKey(),
      uid: (data.user || (prev && prev.user) || {}).id || null,
    };
  }
  // 登录换令牌：同存储键但换用户才算新身份；设备重登还要靠登录代数识别凭证已换代。
  function establishSession(data) {
    const next = makeSession(data, session);
    if (!session || session.scope !== next.scope || session.uid !== next.uid) sessionGeneration++;
    authGeneration++;
    session = next;
    store.set(sessionKey(), session);
    return session;
  }
  // 只换令牌：同身份，不递增身份代数。
  function setSession(data) {
    session = makeSession(data, session);
    store.set(sessionKey(), session);
    return session;
  }
  function restoreSession() {
    const saved = store.get(sessionKey());
    if (saved && saved.user && saved.user.id) {
      session = { ...saved, scope: sessionKey(), uid: saved.user.id };
    }
  }
  function clearSession() {
    sessionGeneration++;
    session = null;
    refreshing = null;
    store.del(sessionKey());
  }
  // 身份未变（同一存储键与用户），令牌可能已被 refresh/login 轮换。
  // 同一秒内用旧凭证重登会得到与旧令牌完全相同的凭证，故再用登录代数识别“已重新登录”。
  function sameIdentity(candidate, sessionVersion, connectionVersion, authVersion) {
    return Boolean(candidate) === Boolean(session)
      && sessionVersion === sessionGeneration && connectionVersion === connectionGeneration
      && (authVersion === undefined || authVersion === authGeneration)
      && (!session || (session.scope === candidate.scope && session.uid === candidate.uid));
  }
  function sessionChangedError() {
    return new ApiError(0, 'session_changed', '登录状态已改变，请重试');
  }

  // ---------- 传输 ----------
  async function raw(method, path, body, token) {
    if (C.mode === 'demo') return demoHandle(method, path, body, token);
    if (C.mode !== 'remote') throw new ApiError(0, 'offline', '连不上服务，请稍后重试');
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = 'Bearer ' + token;
    let res;
    try {
      res = await fetch(C.base + path, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        cache: 'no-store',
      });
    } catch (e) {
      throw new ApiError(0, 'network', '连不上服务，请稍后重试');
    }
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    return { status: res.status, data };
  }

  function refreshOnce(expectedSession, expectedSessionGeneration, expectedConnectionGeneration, expectedAuthGeneration) {
    // 身份未变但令牌已被别的请求轮换：本次不再刷新，直接复用当前令牌。
    if (!expectedSession || !expectedSession.refresh_token
        || !sameIdentity(expectedSession, expectedSessionGeneration, expectedConnectionGeneration, expectedAuthGeneration)) {
      return Promise.resolve(false);
    }
    // 同身份已有刷新在进行时共享这一次请求；但重新登录（登录代数变化）会换掉凭证，
    // 旧 refresh 请求仍在飞时必须重新发起，不能把新会话挂在已作废的 refresh 上。
    if (refreshing && refreshing.sessionGeneration === expectedSessionGeneration
        && refreshing.connectionGeneration === expectedConnectionGeneration
        && refreshing.authGeneration === expectedAuthGeneration
        && sameIdentity(refreshing.session, expectedSessionGeneration, expectedConnectionGeneration, expectedAuthGeneration)) {
      return refreshing.promise.then((ok) => ok
        && sameIdentity(session, sessionGeneration, expectedConnectionGeneration, expectedAuthGeneration));
    }
    const entry = { session: expectedSession, sessionGeneration: expectedSessionGeneration,
      connectionGeneration: expectedConnectionGeneration, authGeneration: expectedAuthGeneration,
      promise: null };
    entry.promise = raw('POST', '/api/auth/refresh', { refresh_token: expectedSession.refresh_token })
      .then((r) => {
        if (!sameIdentity(expectedSession, expectedSessionGeneration, expectedConnectionGeneration, expectedAuthGeneration)) return false;
        if (r.status === 200 && r.data && r.data.access_token) { setSession(r.data); return true; }
        if (r.status === 403 && r.data && r.data.error === 'account_disabled') {
          throw loseAuth(new ApiError(403, 'account_disabled', SSO_ERRORS.account_disabled));
        }
        return false;
      })
      .catch((e) => {
        if (e.code === 'account_disabled') throw e;
        return false;
      })
      .finally(() => { if (refreshing === entry) refreshing = null; });
    refreshing = entry;
    return entry.promise;
  }

  function fallbackMessage(status) {
    if (status >= 500) return '服务暂时出错了,请稍后再试';
    if (status === 404) return '内容不存在或已被删除';
    return '请求没有成功,请重试';
  }

  function loseAuth(error) {
    clearSession();
    lostHandlers.forEach((fn) => { try { fn(error); } catch (e) { /* ignore */ } });
    return error;
  }

  async function send(method, path, body) {
    const isAuth = path.indexOf('/api/auth/') === 0;
    let requestSession = session;
    const requestSessionGeneration = sessionGeneration;
    const requestConnectionGeneration = connectionGeneration;
    const requestAuthGeneration = authGeneration;
    let r = await raw(method, path, body, requestSession && requestSession.access_token);
    // 身份未变时，refresh 轮换出的新令牌可直接复用；身份变了才作废旧请求。
    if (!sameIdentity(requestSession, requestSessionGeneration, requestConnectionGeneration)
        || requestAuthGeneration !== authGeneration) throw sessionChangedError();
    if (r.status === 401 && !isAuth && requestSession) {
      // 同一身份已换过令牌（其他请求的 refresh）：用当前令牌重试一次，不走登出。
      const rotated = session && session.access_token !== requestSession.access_token;
      if (rotated || await refreshOnce(requestSession, requestSessionGeneration, requestConnectionGeneration, requestAuthGeneration)) {
        if (!sameIdentity(requestSession, requestSessionGeneration, requestConnectionGeneration)
            || requestAuthGeneration !== authGeneration) throw sessionChangedError();
        requestSession = session;
        r = await raw(method, path, body, requestSession && requestSession.access_token);
        if (!sameIdentity(requestSession, requestSessionGeneration, requestConnectionGeneration)
            || requestAuthGeneration !== authGeneration) throw sessionChangedError();
      } else if (!sameIdentity(requestSession, requestSessionGeneration, requestConnectionGeneration)
          || requestAuthGeneration !== authGeneration) {
        throw sessionChangedError();
      }
    }
    if (r.status === 403 && r.data && r.data.error === 'account_disabled') {
      throw loseAuth(new ApiError(403, 'account_disabled', SSO_ERRORS.account_disabled));
    }
    if (r.status === 401 && !isAuth) {
      throw loseAuth(new ApiError(401, 'session_expired', '登录已过期，请重新登录'));
    }
    if (r.status < 200 || r.status >= 300) {
      const d = r.data || {};
      throw new ApiError(r.status, d.error || 'http_' + r.status, d.error_description || fallbackMessage(r.status), d.fields);
    }
    return r.data;
  }

  // ---------- 认证 ----------
  const DEMO_AUTH_CONFIG = { authMode: 'local', methods: { password: true, register: true, huawei: false, sso: false }, sso: null };
  async function authConfig({ force = false } = {}) {
    if (authCfg && !force) return clone(authCfg);
    if (C.mode === 'demo') authCfg = clone(DEMO_AUTH_CONFIG);
    else {
      const r = await raw('GET', '/api/auth/config');
      if (r.status === 200 && r.data && r.data.methods) authCfg = r.data;
      else throw new ApiError(r.status, r.data && r.data.error || 'auth_config_failed',
        r.data && r.data.error_description || '无法读取登录方式，请重新检测连接');
    }
    return clone(authCfg);
  }
  function ssoLogin(next = '/') {
    const safeNext = next === '/admin' ? '/admin' : '/';
    location.assign(C.base + '/api/auth/oidc/login?next=' + encodeURIComponent(safeNext));
  }
  let ssoFinishing = null;
  function finishSsoReturn() {
    if (ssoFinishing) return ssoFinishing;
    const { code, error } = pendingSso;
    pendingSso.code = null;
    pendingSso.error = null;
    if (!code && !error) return Promise.resolve(null);
    ssoFinishing = (async () => {
      if (error) return { ok: false, code: error, message: ssoErrorMessage(error) };
      if (C.mode !== 'remote') return { ok: false, code: 'offline', message: '连不上服务，请重新连接后发起 SSO 登录' };
      try {
        const r = await raw('POST', '/api/auth/sso/exchange', { code });
        if (r.status !== 200 || !r.data || !r.data.access_token || !r.data.user) {
          const reason = r.data && r.data.error || 'internal_error';
          return { ok: false, code: reason, message: ssoErrorMessage(reason) };
        }
        setSession(r.data);
        return { ok: true, user: r.data.user };
      } catch (e) { return { ok: false, code: e.code || 'internal_error', message: e.status === 0 ? e.message : ssoErrorMessage(e.code) }; }
    })().finally(() => { ssoFinishing = null; });
    return ssoFinishing;
  }

  async function login(account, password) {
    const requestSessionGeneration = sessionGeneration;
    const requestConnectionGeneration = connectionGeneration;
    const requestAuthGeneration = authGeneration;
    const data = await send('POST', '/api/auth/login', { account, password });
    // 登录期间若已退出、切换服务或又发起了一次登录，不把旧登录结果写回。
    if (requestSessionGeneration !== sessionGeneration || requestConnectionGeneration !== connectionGeneration
        || requestAuthGeneration !== authGeneration) {
      throw sessionChangedError();
    }
    establishSession(data);
    return data.user;
  }
  async function register(account, nickname, password) {
    await send('POST', '/api/auth/register', { account, nickname, password });
    return login(account, password);
  }
  async function logout() {
    const s = session;
    clearSession();
    if (!s) return;
    try {
      await raw('POST', '/api/auth/logout', { refresh_token: s.refresh_token, access_token: s.access_token });
    } catch (e) { /* 本地会话已清除,吊销失败不影响退出 */ }
  }
  async function me() {
    const d = await send('GET', '/api/me');
    if (session) { session.user = d.user; store.set(sessionKey(), session); }
    return d.user;
  }
  async function introspect() {
    if (!session) return { active: false };
    return send('POST', '/api/introspect', { token: session.access_token });
  }

  /* =====================================================================
   * 演示后端:与 src/routes/*.js 同契约,数据存在本浏览器
   * ===================================================================== */

  // 目的地目录的唯一副本在 assets/destinations.js（服务端 src/catalog.js 也读取它）。
  // 缺失时保持空目录：演示模式仍能启动，只是没有可选目的地。
  const kDestinations = (window.TW_CORE && Array.isArray(window.TW_CORE.kDestinations)) ? window.TW_CORE.kDestinations : [];
  const planning = window.TW_PLANNING || null;

  const EXPENSE_CATEGORIES = ['transport', 'hotel', 'food', 'ticket', 'shopping', 'other'];
  const ACTIVITY_TYPES = planning && Array.isArray(planning.ACTIVITY_TYPES)
    ? planning.ACTIVITY_TYPES
    : ['sightseeing', 'location', 'transport', 'food', 'hotel', 'shopping', 'free'];
  const BOOKING_TYPES = ['flight', 'hotel', 'train', 'other'];
  const MOODS = ['okay', 'fine', 'happy', 'surprised', 'unforgettable'];
  const PACKING_TEMPLATE = [
    '身份证 / 护照', '充电器与充电宝', '换洗衣物', '舒适步行鞋', '洗漱包',
    '常用药', '防晒霜', '雨伞', '水杯', '相机 / 存储卡',
  ];
  const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
  const PHONE_RE = /^1[3-9]\d{9}$/;

  // ---------- 演示种子数据 ----------
  function rel(n) {
    const d = new Date();
    d.setUTCHours(0, 0, 0, 0);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  const at = (date, hm) => new Date(date + 'T' + hm).toISOString();
  const nowIso = () => new Date().toISOString();

  function seed() {
    const userId = uid();
    const acts = (rows) => rows.map(([dayIndex, time, type, title, note, done]) => ({
      id: uid(), dayIndex, title, time: time || null, type, note: note || null, done: Boolean(done),
    }));
    const items = (names, doneCount) => names.map((name, i) => ({ id: uid(), name, done: i < doneCount }));
    const todos = (rows) => rows.map(([title, done]) => ({ id: uid(), title, done: Boolean(done) }));
    const spend = (rows) => rows.map(([title, amount, category]) => ({ id: uid(), title, amount, category }));
    const trip = (t) => ({
      id: uid(), userId, note: '', budget: null,
      activities: [], todos: [], packing: [], expenses: [], bookings: [], journal: [], members: [],
      createdAt: nowIso(), updatedAt: nowIso(), ...t,
    });

    const kyotoStart = rel(12);
    const kyotoEnd = rel(15);
    const kyoto = trip({
      title: '京都 · 初冬红叶',
      destination: '京都',
      startDate: kyotoStart,
      endDate: kyotoEnd,
      note: '第一次去关西,想慢慢走,不赶景点。',
      budget: 8000,
      activities: acts([
        [0, '08:35', 'transport', '上海浦东 → 大阪关西', 'MU729,提前 2 小时到机场'],
        [0, '15:00', 'hotel', '入住祇园町屋民宿', null],
        [0, '16:30', 'sightseeing', '清水寺', '傍晚光线最好'],
        [0, '19:00', 'food', '二年坂 · 三年坂晚餐', null],
        [1, '07:30', 'sightseeing', '伏见稻荷大社', '早去人少,能走到山顶'],
        [1, '12:30', 'sightseeing', '东福寺', '通天桥红叶'],
        [1, '15:30', 'food', '锦市场', null],
        [2, '08:30', 'sightseeing', '岚山竹林', null],
        [2, '10:30', 'sightseeing', '天龙寺', null],
        [2, '17:00', 'free', '渡月桥看日落', null],
        [3, '09:30', 'sightseeing', '哲学之道', null],
        [3, '12:00', 'food', '南禅寺汤豆腐', null],
        [3, '18:30', 'transport', '关西机场返程', null],
      ]),
      todos: todos([['办理日本签证', true], ['预订往返机票', true], ['兑换 3 万日元现金', false], ['下载离线地图', false], ['买 ICOCA 交通卡', false]]),
      packing: items(PACKING_TEMPLATE, 4),
      expenses: spend([['往返机票', 3280, 'transport'], ['民宿 3 晚', 2400, 'hotel']]),
      bookings: [
        {
          id: uid(), type: 'flight', title: '上海浦东 → 大阪关西', provider: '东方航空',
          confirmationNo: 'M7QX2K', start: at(kyotoStart, '08:35'), end: at(kyotoStart, '12:05'),
          note: '经济舱 · 托运 23kg',
        },
        {
          id: uid(), type: 'hotel', title: '祇园町屋民宿', provider: 'Booking.com',
          confirmationNo: 'HM4Y8ZPQ', start: at(kyotoStart, '15:00'), end: at(kyotoEnd, '11:00'),
          note: '含早餐,步行到花见小路 5 分钟',
        },
      ],
      members: ['林夏', '阿哲'],
    });

    const dali = trip({
      title: '大理 · 洱海慢行',
      destination: '大理',
      startDate: rel(45),
      endDate: rel(47),
      note: '带上相机,环洱海骑一圈。',
      activities: acts([
        [0, '14:00', 'hotel', '入住古城客栈', null],
        [0, '18:30', 'food', '人民路夜市', null],
        [1, '07:00', 'transport', '洱海生态廊道骑行', '看日出'],
      ]),
      todos: todos([['订往返机票', false], ['预订古城客栈', false]]),
    });

    const chengdu = trip({
      title: '成都 · 周末吃货团',
      destination: '成都',
      startDate: rel(-41),
      endDate: rel(-39),
      note: '三个人,目标是吃遍建设路。',
      budget: 3000,
      activities: acts([
        [0, '08:00', 'sightseeing', '大熊猫繁育研究基地', '一定要早到', true],
        [0, '12:30', 'sightseeing', '文殊院', null, true],
        [0, '19:00', 'food', '建设路小吃街', null, true],
        [1, '09:30', 'free', '人民公园鹤鸣茶社', null, true],
        [1, '14:00', 'sightseeing', '宽窄巷子', null, true],
        [1, '19:30', 'food', '老码头火锅', null, true],
        [2, '09:00', 'sightseeing', '都江堰', null, true],
        [2, '17:30', 'transport', '返程高铁', null, true],
      ]),
      todos: todos([['订高铁票', true], ['查好熊猫基地开放时间', true]]),
      packing: items(['身份证 / 护照', '充电器与充电宝', '换洗衣物', '舒适步行鞋', '肠胃药'], 5),
      expenses: spend([
        ['高铁往返', 1060, 'transport'], ['酒店 2 晚', 880, 'hotel'], ['老码头火锅', 386, 'food'],
        ['熊猫基地门票', 55, 'ticket'], ['建设路串串', 128, 'food'], ['蜀绣书签', 96, 'shopping'],
      ]),
      journal: [
        {
          id: uid(), dayIndex: 0, title: '早起看熊猫', mood: 'unforgettable', createdAt: nowIso(),
          text: '七点半就到了基地,运气很好赶上它们吃早饭,一只团子抱着竹子睡着了。',
        },
        {
          id: uid(), dayIndex: 1, title: null, mood: 'happy', createdAt: nowIso(),
          text: '鹤鸣茶社的盖碗茶 15 块一杯,可以坐一下午,旁边大爷在下象棋。',
        },
      ],
      members: ['林夏', '小周', '阿哲'],
    });

    const iceland = trip({
      title: '冰岛环岛',
      destination: '冰岛',
      startDate: rel(-215),
      endDate: rel(-211),
      note: '南岸自驾,追极光。',
      budget: 30000,
      activities: acts([
        [0, '09:00', 'sightseeing', '辛格维利尔国家公园', null, true],
        [0, '13:30', 'sightseeing', '盖歇尔间歇泉', null, true],
        [1, '10:00', 'sightseeing', '斯科加瀑布', null, true],
        [1, '15:00', 'sightseeing', '迪霍拉里黑沙滩', null, true],
        [2, '10:30', 'sightseeing', '杰古沙龙冰河湖', null, true],
        [3, '09:00', 'transport', '东部峡湾自驾', null, true],
        [4, '11:00', 'free', '蓝湖温泉', null, true],
      ]),
      todos: todos([['国际驾照公证', true]]),
      expenses: spend([
        ['往返机票', 9800, 'transport'], ['租车 5 天', 4200, 'transport'], ['住宿 4 晚', 6800, 'hotel'],
        ['冰河湖游船', 1210, 'ticket'], ['蓝湖温泉', 900, 'ticket'], ['餐饮', 2800, 'food'],
      ]),
      journal: [
        {
          id: uid(), dayIndex: 2, title: '冰河湖', mood: 'surprised', createdAt: nowIso(),
          text: '浮冰在湖面上慢慢漂,海豹探出头来。风很大,但完全值得。',
        },
      ],
      members: ['林夏', '阿哲'],
    });

    return {
      version: 1,
      users: [{ id: userId, account: DEMO_ACCOUNT.account, nickname: '林夏', source: 'local', password: DEMO_ACCOUNT.password }],
      tokens: {},
      favorites: { [userId]: ['kyoto', 'santorini', 'chiangmai'] },
      trips: [kyoto, dali, chengdu, iceland],
    };
  }

  const DB_KEY = 'tw.demo.db.v1';
  let db = null;
  let persistedDemo;
  function readDemoSnapshot() {
    try { return ls ? ls.getItem(DB_KEY) : undefined; }
    catch (e) { return undefined; }
  }
  function loadDb() {
    if (db) return db;
    const snapshot = readDemoSnapshot();
    let saved = snapshot === undefined ? store.get(DB_KEY) : null;
    if (typeof snapshot === 'string') {
      try { saved = JSON.parse(snapshot); } catch (e) { /* 损坏快照仍按原规则播种。 */ }
    }
    persistedDemo = snapshot;
    db = saved && saved.version === 1 ? saved : seed();
    if (!Array.isArray(db.destinations)) db.destinations = clone(kDestinations);
    if (!Array.isArray(db.adminEvents)) db.adminEvents = [];
    saveDb();
    return db;
  }
  function saveDb() {
    const snapshot = JSON.stringify(db);
    // 未变化的只读快照不写回，避免盖掉另一页刚保存的账号和吊销结果。
    if (snapshot === persistedDemo) return;
    const current = readDemoSnapshot();
    // 内存重试不能覆盖已观察到的外部变化；下一次请求重新读取它。
    if (current !== undefined && current !== persistedDemo) return;
    store.set(DB_KEY, db);
    // 只确认本次内容真正落盘；写入失败后不能把别页的新状态标成本页已保存。
    if (readDemoSnapshot() === snapshot) persistedDemo = snapshot;
  }
  function resetDemo() {
    reloadDemo();
    db = seed();
    db.destinations = clone(kDestinations);
    db.adminEvents = [];
    saveDb();
    if (C.mode === 'demo') clearSession();
  }

  // Management only changes this browser's demo store, never remote admin data.
  function reloadDemo() {
    const snapshot = readDemoSnapshot();
    // 持久快照未变或暂时读不到时保留内存写入，真实外部变化仍须重新读取。
    if (db && (snapshot === undefined || snapshot === persistedDemo)) return db;
    db = null;
    return loadDb();
  }
  function demoDestinations() { return loadDb().destinations.filter((d) => d.published !== false); }
  function managementEvent(label) {
    db.adminEvents.unshift({ id: uid(), label, at: nowIso() });
    db.adminEvents = db.adminEvents.slice(0, 40);
    saveDb();
    store.set('tw.demo.changed', Date.now());
  }
  const demoAdmin = {
    snapshot() {
      const d = reloadDemo();
      // 演示种子未存发布标记：与服务端种子一致，缺省视为已发布。
      const destinations = (d.destinations || []).map((item) => ({ ...item, published: item.published !== false }));
      return clone({
        users: d.users.map((u) => ({ ...publicUser(u), disabled: Boolean(u.disabled), createdAt: u.createdAt || null })),
        trips: d.trips, destinations, events: d.adminEvents,
      });
    },
    saveUser(input) {
      const d = reloadDemo();
      const existing = input.id ? d.users.find((u) => u.id === input.id) : null;
      if (input.id && !existing) throw new Error('用户已不存在，请刷新列表');
      // 局部更新：未传的字段保持原值（nickname/account/role/disabled/password），不能当成清空。
      const pick = (key, fallback) => (input[key] === undefined ? fallback : input[key]);
      const account = str(pick('account', existing && existing.account)).toLowerCase();
      const invalid = validateAccount(account) || validateNickname(pick('nickname', existing && existing.nickname))
        || (input.password !== undefined || !existing ? validatePassword(input.password) : null);
      if (invalid) throw new Error(invalid);
      if (d.users.some((u) => u.account === account && u.id !== input.id)) throw new Error('该账号已存在');
      const role = input.role === undefined ? (existing && existing.role) || 'user' : input.role;
      if (!['admin', 'user'].includes(role)) throw new Error('角色无效');
      const accountChanged = existing && existing.account !== account;
      const user = existing || { id: uid(), source: 'local', createdAt: nowIso(), favorites: [] };
      Object.assign(user, {
        account, nickname: str(pick('nickname', existing && existing.nickname)), role,
        disabled: input.disabled === undefined ? Boolean(existing && existing.disabled) : Boolean(input.disabled),
      });
      if (!existing || input.password !== undefined) user.password = String(input.password);
      if (!existing) { d.users.push(user); d.favorites[user.id] = []; }
      // 改密码、改账号或停用都使已有会话失效（与服务端 invalidateSessions 一致）。
      if (input.password !== undefined || user.disabled || accountChanged) {
        for (const [key, token] of Object.entries(d.tokens)) if (token.sub === user.id) delete d.tokens[key];
      }
      managementEvent((existing ? '更新用户：' : '添加用户：') + user.nickname);
      return { id: user.id };
    },
    removeUser(id) {
      const d = reloadDemo();
      const user = d.users.find((u) => u.id === id);
      if (!user) throw new Error('用户已不存在');
      d.users = d.users.filter((u) => u.id !== id);
      d.trips = d.trips.filter((t) => t.userId !== id);
      delete d.favorites[id];
      for (const [key, token] of Object.entries(d.tokens)) if (token.sub === id) delete d.tokens[key];
      managementEvent('删除用户及关联行程：' + user.nickname);
    },
    saveTrip(input) {
      const d = reloadDemo();
      const existing = input.id ? d.trips.find((t) => t.id === input.id) : null;
      if (input.id && !existing) throw new Error('行程已不存在，请刷新列表');
      // 局部更新：未传的基础字段与归属保持原值，note 与全部子集合不被覆盖。
      const userId = input.userId === undefined ? existing && existing.userId : input.userId;
      if (!d.users.some((u) => u.id === userId)) throw new Error('请选择有效的所属用户');
      const source = existing
        ? { ...input, title: input.title === undefined ? existing.title : input.title,
          destination: input.destination === undefined ? existing.destination : input.destination,
          startDate: input.startDate === undefined ? existing.startDate : input.startDate,
          endDate: input.endDate === undefined ? existing.endDate : input.endDate }
        : input;
      const parsed = parseTripBody(source, false);
      if (parsed.error) throw new Error(parsed.error);
      const trip = existing || { id: uid(), activities: [], todos: [], packing: [], expenses: [], bookings: [], journal: [], members: [], createdAt: nowIso() };
      if (existing) {
        Object.assign(trip, parsed.value, { userId, updatedAt: nowIso() });
        // 显式传 null 才清空备注；未传时保留原备注。
        if (input.note === null) trip.note = '';
      } else {
        Object.assign(trip, parsed.value, { userId, note: parsed.value.note || '', updatedAt: nowIso() });
      }
      if (!existing) d.trips.push(trip);
      managementEvent((existing ? '更新行程：' : '添加行程：') + trip.title);
      return { id: trip.id };
    },
    removeTrip(id) {
      const d = reloadDemo();
      const trip = d.trips.find((t) => t.id === id);
      if (!trip) throw new Error('行程已不存在');
      d.trips = d.trips.filter((t) => t.id !== id);
      managementEvent('删除行程：' + trip.title);
    },
    saveDestination(input) {
      const d = reloadDemo();
      // 提供 id 时：命中已有记录为更新，否则为新建并沿用该自定义 id。
      const existing = input.id ? d.destinations.find((x) => x.id === input.id) : null;
      const pick = (key, fallback) => (input[key] === undefined ? fallback : input[key]);
      const name = str(pick('name', existing && existing.name));
      if (!name || name.length > 40) throw new Error('目的地名称需为 1–40 个字');
      if (d.destinations.some((x) => x.name === name && x.id !== input.id)) throw new Error('该目的地名称已存在');
      if (!str(pick('region', existing && existing.region)) || !str(pick('summary', existing && existing.summary))) throw new Error('请填写所属地区和目的地介绍');
      const days = Number(pick('suggestedDays', existing && existing.suggestedDays));
      if (!Number.isInteger(days) || days < 1 || days > 14) throw new Error('建议天数需为 1–14 的整数');
      const id = (existing && existing.id) || str(input.id) || 'dest-' + uid();
      if (!/^[a-z0-9-]{2,40}$/.test(id)) throw new Error('目的地 id 需为 2–40 位小写字母、数字或连字符');
      const tags = input.tags === undefined ? (existing && existing.tags) || [] : input.tags;
      if (!Array.isArray(tags) || tags.length > 8) throw new Error('标签需为最多 8 项的字符串数组');
      const highlights = input.highlights === undefined ? (existing && existing.highlights) || [] : input.highlights;
      const dailyPlan = input.dailyPlan === undefined ? (existing && existing.dailyPlan) || [] : input.dailyPlan;
      if (!Array.isArray(highlights) || !Array.isArray(dailyPlan) || dailyPlan.some((day) => !Array.isArray(day))) {
        throw new Error('亮点与每日安排需为数组');
      }
      const destination = existing || { createdAt: nowIso() };
      Object.assign(destination, {
        id, name, region: str(pick('region', existing && existing.region)), summary: str(pick('summary', existing && existing.summary)),
        bestSeason: str(pick('bestSeason', existing && existing.bestSeason)), suggestedDays: days,
        tags: tags.map(str).filter(Boolean).slice(0, 8),
        highlights: highlights.map(str).filter(Boolean),
        dailyPlan: dailyPlan.map((day) => day.map(str).filter(Boolean)),
        // 与 /api/admin/destinations 一致：未显式发布即草稿。
        published: input.published === undefined ? (existing ? existing.published !== false : false) : Boolean(input.published),
      });
      if (!existing) d.destinations.push(destination);
      managementEvent((existing ? '更新目的地：' : '添加目的地：') + name);
      return { id: destination.id };
    },
    removeDestination(id) {
      const d = reloadDemo();
      const destination = d.destinations.find((x) => x.id === id);
      if (!destination) throw new Error('目的地已不存在');
      d.destinations = d.destinations.filter((x) => x.id !== id);
      for (const key of Object.keys(d.favorites)) d.favorites[key] = d.favorites[key].filter((x) => x !== id);
      managementEvent('删除目的地：' + destination.name);
    },
  };

  // ---------- 演示路由 ----------
  const routes = [];
  function on(method, pattern, handler, isPublic) {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    routes.push({ method, re, keys, handler, isPublic: Boolean(isPublic) });
  }
  const reply = (status, data) => ({ status, data });
  const bad = (msg) => reply(400, { error: 'invalid_request', error_description: msg });
  const notFound = (msg) => reply(404, { error: 'not_found', error_description: msg });
  const str = (v) => (typeof v === 'string' ? v.trim() : '');
  // 与服务端 MAX_TRIP_BYTES 一致的单个行程 4 MB（UTF-8 字节）上限，与 src/routes/trips.js 的 tripTooLarge 对齐。
  const MAX_TRIP_BYTES = 4 * 1024 * 1024;
  const MAX_ACTIVITY_BATCH = 200;
  const byteLength = (value) => {
    const text = JSON.stringify(value);
    if (typeof TextEncoder === 'function') return new TextEncoder().encode(text).length;
    return unescape(encodeURIComponent(text)).length;
  };
  const tripTooLarge = (trip) => (byteLength(trip) > MAX_TRIP_BYTES
    ? reply(413, { error: 'trip_too_large', error_description: '行程数据超过 4 MB，请删除部分内容后再添加' })
    : null);

  // 与服务端 normalizeActivityInput 保持完全一致（复用 window.TW_PLANNING）。
  function normalizeActivityInput(raw, options) {
    if (planning && typeof planning.normalizeActivityInput === 'function') {
      return planning.normalizeActivityInput(raw, options);
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: '安排格式无效' };
    const dayIndex = Number(raw.dayIndex);
    if (!Number.isInteger(dayIndex) || dayIndex < 0) return { error: 'dayIndex 无效' };
    const title = str(raw.title);
    if (!title) return { error: '请填写安排内容' };
    if (raw.type !== undefined && raw.type !== null && raw.type !== '' && typeof raw.type !== 'string') {
      return { error: '安排类型无效' };
    }
    const type = str(raw.type) || 'sightseeing';
    if (!ACTIVITY_TYPES.includes(type)) return { error: '安排类型无效' };
    return { value: { dayIndex, title, time: str(raw.time) || null, type, note: str(raw.note) || null, done: Boolean(raw.done) } };
  }
  function materializeActivity(value) {
    return { id: uid(), ...value };
  }
  function normalizeActivityBatch(raw, { allowEmpty = false, tripStartDate = null } = {}) {
    if (!Array.isArray(raw)) return { error: 'activities 必须是数组' };
    if (raw.length > MAX_ACTIVITY_BATCH) return { error: 'activities 不能超过 ' + MAX_ACTIVITY_BATCH + ' 项' };
    if (!allowEmpty && !raw.length) return { error: 'activities 不能为空' };
    const values = [];
    for (const item of raw) {
      const parsed = normalizeActivityInput(item, { tripStartDate });
      if (parsed.error) return { error: parsed.error };
      values.push(parsed.value);
    }
    return { value: values };
  }
  function parseStrictDayIndex(raw, dayCount) {
    if (typeof raw === 'string') {
      if (!/^\d+$/.test(raw)) return null;
      const n = Number(raw);
      return Number.isInteger(n) && n >= 0 && n < dayCount ? n : null;
    }
    return typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw < dayCount ? raw : null;
  }
  function normalizeMembers(raw) {
    if (!Array.isArray(raw) || raw.some((member) => typeof member !== 'string')) {
      return { error: 'members 必须是字符串数组' };
    }
    return { value: raw.map((member) => member.trim()).filter(Boolean) };
  }
  const publicUser = (u) => ({ id: u.id, account: u.account, nickname: u.nickname, source: u.source, role: u.role || 'admin' });

  function issueTokens(user) {
    const d = loadDb();
    const now = Date.now();
    for (const [t, v] of Object.entries(d.tokens)) if (v.exp < now) delete d.tokens[t];
    const access = 'demo.at.' + uid();
    const refresh = 'demo.rt.' + uid();
    d.tokens[access] = { sub: user.id, typ: 'access', exp: now + 7200 * 1000 };
    d.tokens[refresh] = { sub: user.id, typ: 'refresh', exp: now + 2592000 * 1000 };
    return { access_token: access, refresh_token: refresh, token_type: 'Bearer', expires_in: 7200 };
  }
  function verifyToken(token, typ) {
    const v = token && loadDb().tokens[token];
    if (!v || v.typ !== typ || v.exp < Date.now()) return null;
    if (!loadDb().users.some((u) => u.id === v.sub && !u.disabled)) return null;
    return v;
  }

  async function demoHandle(method, path, body, token) {
    const isAi = method === 'POST' && path.indexOf('/api/ai/') === 0;
    await sleep(isAi ? 900 + Math.random() * 600 : 120 + Math.random() * 180);
    const [pathname, qs] = path.split('?');
    const clean = pathname.replace(/\/+$/, '') || '/';
    const query = {};
    new URLSearchParams(qs || '').forEach((v, k) => { query[k] = v; });
    for (const r of routes) {
      if (r.method !== method) continue;
      const m = r.re.exec(clean);
      if (!m) continue;
      const params = {};
      r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
      const d = reloadDemo();
      let auth = null;
      if (!r.isPublic) {
        const v = verifyToken(token, 'access');
        const user = v && d.users.find((u) => u.id === v.sub);
        if (!user) return reply(401, { error: 'invalid_token', error_description: '缺少或无效的访问令牌' });
        auth = { sub: user.id, user };
      }
      const out = r.handler({ params, query, body: clone(body) || {}, auth, db: d, token });
      saveDb();
      return { status: out.status, data: clone(out.data) };
    }
    return reply(404, { error: 'not_found', error_description: '无此接口: ' + method + ' ' + clean });
  }

  // health / auth
  on('GET', '/api/health', () => reply(200, {
    status: 'ok', service: 'tripwise-demo', authMode: 'local', time: nowIso(),
  }), true);

  function validateAccount(account) {
    const v = String(account || '').trim();
    if (!v) return '请输入账号';
    if (!PHONE_RE.test(v) && !EMAIL_RE.test(v)) return '请输入正确的手机号或邮箱';
    return null;
  }
  function validateNickname(nickname) {
    const v = String(nickname || '').trim();
    if (!v) return '请输入昵称';
    if (v.length > 20) return '昵称不能超过 20 个字';
    return null;
  }
  const validatePassword = (pw) => (String(pw || '').length < 6 ? '密码至少 6 位' : null);

  on('POST', '/api/auth/register', ({ body, db: d }) => {
    const invalid = validateAccount(body.account) || validateNickname(body.nickname) || validatePassword(body.password);
    if (invalid) return bad(invalid);
    const account = String(body.account).trim().toLowerCase();
    if (d.users.some((u) => u.account === account)) {
      return reply(409, { error: 'account_exists', error_description: '该账号已注册,请直接登录' });
    }
    const user = { id: uid(), account, nickname: String(body.nickname).trim(), source: 'local', password: String(body.password) };
    d.users.push(user);
    d.favorites[user.id] = [];
    return reply(201, { user: publicUser(user) });
  }, true);

  on('POST', '/api/auth/login', ({ body, db: d }) => {
    const invalid = validateAccount(body.account) || validatePassword(body.password);
    if (invalid) return bad(invalid);
    const account = String(body.account).trim().toLowerCase();
    const user = d.users.find((u) => u.account === account);
    if (user && user.disabled) return reply(403, { error: 'account_disabled', error_description: '该账号已停用，请联系管理员' });
    if (!user || user.password !== String(body.password)) {
      return reply(401, { error: 'invalid_grant', error_description: '账号或密码错误' });
    }
    return reply(200, { ...issueTokens(user), user: publicUser(user) });
  }, true);

  on('POST', '/api/auth/huawei', ({ body }) => {
    if (!str(body.authorizationCode)) return bad('缺少 Huawei authorizationCode');
    return reply(501, { error: 'huawei_login_failed', error_description: '华为账号登录仅在鸿蒙 App 内可用' });
  }, true);

  on('POST', '/api/auth/refresh', ({ body, db: d }) => {
    const rt = body.refresh_token;
    if (!rt) return bad('缺少 refresh_token');
    const v = verifyToken(rt, 'refresh');
    if (!v) return reply(401, { error: 'invalid_grant', error_description: 'refresh_token 无效或已过期' });
    const user = d.users.find((u) => u.id === v.sub);
    if (!user) return reply(401, { error: 'invalid_grant', error_description: '用户不存在' });
    delete d.tokens[rt];
    return reply(200, { ...issueTokens(user), user: publicUser(user) });
  }, true);

  on('POST', '/api/auth/logout', ({ body, db: d }) => {
    if (body.refresh_token) delete d.tokens[body.refresh_token];
    if (body.access_token) delete d.tokens[body.access_token];
    return reply(200, { revoked: true });
  }, true);

  on('POST', '/api/introspect', ({ body, db: d }) => {
    if (!body.token) return bad('缺少 token');
    const v = verifyToken(body.token, 'access') || verifyToken(body.token, 'refresh');
    const user = v && d.users.find((u) => u.id === v.sub);
    if (!user) return reply(200, { active: false });
    return reply(200, {
      active: true, sub: user.id, username: user.account, iss: 'tripwise-demo',
      exp: Math.floor(v.exp / 1000), scope: 'tripwise',
    });
  }, true);

  on('GET', '/api/me', ({ auth }) => reply(200, { user: publicUser(auth.user) }));

  // trips
  function parseTripBody(body, partial) {
    const out = {};
    if (!partial || body.title !== undefined) {
      out.title = str(body.title);
      if (!out.title) return { error: '请填写行程名称' };
    }
    if (!partial || body.destination !== undefined) {
      out.destination = str(body.destination);
      if (!out.destination) return { error: '请填写目的地' };
    }
    if (!partial || body.startDate !== undefined) {
      out.startDate = new Date(str(body.startDate));
      if (Number.isNaN(out.startDate.getTime())) return { error: '出发日期无效' };
    }
    if (!partial || body.endDate !== undefined) {
      out.endDate = new Date(str(body.endDate));
      if (Number.isNaN(out.endDate.getTime())) return { error: '返回日期无效' };
    }
    if (out.startDate && out.endDate && out.endDate < out.startDate) {
      return { error: '返回日期不能早于出发日期' };
    }
    if (body.note !== undefined) out.note = str(body.note);
    if (body.budget !== undefined) {
      if (body.budget === null) out.budget = null;
      else {
        const n = Number(body.budget);
        if (!Number.isFinite(n) || n <= 0) return { error: '预算需为大于 0 的数字' };
        out.budget = n;
      }
    }
    if (out.startDate) out.startDate = out.startDate.toISOString().slice(0, 10);
    if (out.endDate) out.endDate = out.endDate.toISOString().slice(0, 10);
    return { value: out };
  }
  const myTrips = (d, auth) => d.trips.filter((t) => t.userId === auth.sub);
  function withTrip(fn) {
    return (ctx) => {
      const trip = ctx.db.trips.find((t) => t.id === ctx.params.id && t.userId === ctx.auth.sub);
      if (!trip) return notFound('行程不存在');
      return fn(ctx, trip);
    };
  }
  const touch = (trip) => { trip.updatedAt = nowIso(); };

  on('GET', '/api/trips', ({ db: d, auth, query }) => {
    let trips = myTrips(d, auth);
    const scope = query.scope;
    if (scope === 'upcoming' || scope === 'past') {
      const today = new Date().toISOString().slice(0, 10);
      trips = trips.filter((t) => (scope === 'upcoming' ? t.endDate >= today : t.endDate < today));
      trips.sort((a, b) => (scope === 'upcoming' ? a.startDate.localeCompare(b.startDate) : b.endDate.localeCompare(a.endDate)));
    }
    return reply(200, { trips });
  });

  on('POST', '/api/trips', ({ db: d, auth, body }) => {
    const parsed = parseTripBody(body, false);
    if (parsed.error) return bad(parsed.error);
    // activities / members 是可选字段：不传时行为与旧版完全一致。
    const v = parsed.value;
    let activities = [];
    if (body.activities !== undefined) {
      const batch = normalizeActivityBatch(body.activities, { allowEmpty: true, tripStartDate: v.startDate });
      if (batch.error) return bad(batch.error);
      activities = batch.value;
    }
    let members = [];
    if (body.members !== undefined) {
      const checked = normalizeMembers(body.members);
      if (checked.error) return bad(checked.error);
      members = checked.value;
    }
    const trip = {
      id: uid(), userId: auth.sub, title: v.title, destination: v.destination,
      startDate: v.startDate, endDate: v.endDate, note: v.note || '',
      budget: v.budget === undefined ? null : v.budget,
      activities: activities.map(materializeActivity), todos: [], packing: [], expenses: [], bookings: [], journal: [],
      members,
      createdAt: nowIso(), updatedAt: nowIso(),
    };
    const tooLarge = tripTooLarge(trip);
    if (tooLarge) return tooLarge;
    d.trips.push(trip);
    return reply(201, { trip });
  });

  on('GET', '/api/trips/:id', withTrip((ctx, trip) => reply(200, { trip })));

  on('PUT', '/api/trips/:id', withTrip(({ body }, trip) => {
    const parsed = parseTripBody(body, true);
    if (parsed.error) return bad(parsed.error);
    const v = parsed.value;
    if (v.startDate && !v.endDate && trip.endDate < v.startDate) return bad('返回日期不能早于出发日期');
    if (v.endDate && !v.startDate && v.endDate < trip.startDate) return bad('返回日期不能早于出发日期');
    const prevStartDate = trip.startDate;
    Object.assign(trip, v);
    if (planning && v.startDate && v.startDate !== prevStartDate) {
      const offset = planning.dayOffset(prevStartDate, trip.startDate);
      if (offset !== 0) planning.shiftTransportDates(trip, offset);
    }
    if (planning) planning.cleanDayActivityOrder(trip);
    touch(trip);
    return reply(200, { trip });
  }));

  on('DELETE', '/api/trips/:id', withTrip(({ db: d }, trip) => {
    d.trips = d.trips.filter((t) => t !== trip);
    return reply(200, { deleted: true });
  }));

  on('PUT', '/api/trips/:id/budget', withTrip(({ body }, trip) => {
    if (body.budget === null) trip.budget = null;
    else {
      const n = Number(body.budget);
      if (!Number.isFinite(n) || n <= 0) return bad('预算需为大于 0 的数字');
      trip.budget = n;
    }
    touch(trip);
    return reply(200, { trip });
  }));

  // activities
  on('POST', '/api/trips/:id/activities', withTrip(({ body }, trip) => {
    const parsed = normalizeActivityInput(body, { tripStartDate: trip.startDate });
    if (parsed.error) return bad(parsed.error);
    const activity = materializeActivity(parsed.value);
    const candidate = { ...trip, activities: trip.activities.concat(activity), updatedAt: nowIso() };
    const tooLarge = tripTooLarge(candidate);
    if (tooLarge) return tooLarge;
    trip.activities = candidate.activities;
    trip.updatedAt = candidate.updatedAt;
    return reply(201, { activity });
  }));
  // 批量追加安排：与服务端 addActivitiesBatch 同一契约（全量校验 → 4 MB 检查 → 一次性写入）。
  on('POST', '/api/trips/:id/activities/batch', withTrip(({ body }, trip) => {
    const batch = normalizeActivityBatch(body.activities, { tripStartDate: trip.startDate });
    if (batch.error) return bad(batch.error);
    const created = batch.value.map(materializeActivity);
    const candidate = { ...trip, activities: trip.activities.concat(created), updatedAt: nowIso() };
    const tooLarge = tripTooLarge(candidate);
    if (tooLarge) return tooLarge;
    trip.activities = candidate.activities;
    trip.updatedAt = candidate.updatedAt;
    return reply(201, { activities: created, trip });
  }));
  on('PUT', '/api/trips/:id/activities/:aid', withTrip(({ body, params }, trip) => {
    const index = trip.activities.findIndex((x) => x.id === params.aid);
    if (index < 0) return notFound('安排不存在');
    const existing = trip.activities[index];
    if (planning && typeof planning.applyActivityPatch === 'function') {
      const patched = planning.applyActivityPatch(existing, body, { tripStartDate: trip.startDate });
      if (patched.error) return bad(patched.error);
      const nextActivity = patched.value;
      const candidate = clone(trip);
      candidate.activities[index] = nextActivity;
      if (nextActivity.dayIndex !== existing.dayIndex && candidate.dayActivityOrder) {
        const oldKey = String(existing.dayIndex);
        const newKey = String(nextActivity.dayIndex);
        if (Array.isArray(candidate.dayActivityOrder[oldKey])) {
          candidate.dayActivityOrder[oldKey] = candidate.dayActivityOrder[oldKey].filter((id) => id !== existing.id);
        }
        const targetOrder = Array.isArray(candidate.dayActivityOrder[newKey]) ? candidate.dayActivityOrder[newKey] : [];
        if (!targetOrder.includes(existing.id)) candidate.dayActivityOrder[newKey] = targetOrder.concat(existing.id);
      }
      planning.cleanDayActivityOrder(candidate);
      candidate.updatedAt = nowIso();
      const tooLarge = tripTooLarge(candidate);
      if (tooLarge) return tooLarge;
      trip.activities = candidate.activities;
      if (candidate.dayActivityOrder) trip.dayActivityOrder = candidate.dayActivityOrder;
      else delete trip.dayActivityOrder;
      trip.updatedAt = candidate.updatedAt;
      return reply(200, { activity: nextActivity });
    }
    if (body.title !== undefined && str(body.title)) existing.title = str(body.title);
    if (body.time !== undefined) existing.time = str(body.time) || null;
    if (body.done !== undefined) existing.done = Boolean(body.done);
    touch(trip);
    return reply(200, { activity: existing });
  }));
  on('DELETE', '/api/trips/:id/activities/:aid', withTrip(({ params }, trip) => {
    trip.activities = trip.activities.filter((a) => a.id !== params.aid);
    if (planning) planning.cleanDayActivityOrder(trip);
    touch(trip);
    return reply(200, { deleted: true });
  }));
  on('PUT', '/api/trips/:id/days/:dayIndex/order', withTrip(({ body, params }, trip) => {
    if (!planning) return notFound('接口不可用');
    const dayCount = planning.tripDayCount(trip);
    const dayIndex = parseStrictDayIndex(params.dayIndex, dayCount);
    if (dayIndex === null) return bad('dayIndex 无效');
    const ids = body.activityIds;
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string')) {
      return bad('activityIds 必须是字符串数组');
    }
    const candidate = clone(trip);
    candidate.dayActivityOrder = { ...(candidate.dayActivityOrder || {}), [String(dayIndex)]: ids };
    planning.cleanDayActivityOrder(candidate);
    candidate.updatedAt = nowIso();
    const tooLarge = tripTooLarge(candidate);
    if (tooLarge) return tooLarge;
    if (candidate.dayActivityOrder) trip.dayActivityOrder = candidate.dayActivityOrder;
    else delete trip.dayActivityOrder;
    trip.updatedAt = candidate.updatedAt;
    return reply(200, { trip });
  }));
  on('POST', '/api/trips/:id/days/swap', withTrip(({ body }, trip) => {
    if (!planning) return notFound('接口不可用');
    const dayCount = planning.tripDayCount(trip);
    const dayA = parseStrictDayIndex(body.dayA, dayCount);
    if (dayA === null || typeof body.dayA !== 'number') return bad('dayA 无效');
    const dayB = parseStrictDayIndex(body.dayB, dayCount);
    if (dayB === null || typeof body.dayB !== 'number' || dayB === dayA) return bad('dayB 无效');
    const candidate = clone(trip);
    planning.swapTripDays(candidate, dayA, dayB);
    candidate.updatedAt = nowIso();
    const tooLarge = tripTooLarge(candidate);
    if (tooLarge) return tooLarge;
    trip.activities = candidate.activities;
    if (candidate.dayActivityOrder) trip.dayActivityOrder = candidate.dayActivityOrder;
    else delete trip.dayActivityOrder;
    trip.updatedAt = candidate.updatedAt;
    return reply(200, { trip });
  }));

  // todos
  on('POST', '/api/trips/:id/todos', withTrip(({ body }, trip) => {
    const title = str(body.title);
    if (!title) return bad('请填写待办内容');
    const todo = { id: uid(), title, done: false };
    trip.todos.push(todo);
    touch(trip);
    return reply(201, { todo });
  }));
  on('PUT', '/api/trips/:id/todos/:tid', withTrip(({ body, params }, trip) => {
    const t = trip.todos.find((x) => x.id === params.tid);
    if (!t) return notFound('待办不存在');
    if (body.title !== undefined && str(body.title)) t.title = str(body.title);
    if (body.done !== undefined) t.done = Boolean(body.done);
    touch(trip);
    return reply(200, { todo: t });
  }));
  on('DELETE', '/api/trips/:id/todos/:tid', withTrip(({ params }, trip) => {
    trip.todos = trip.todos.filter((t) => t.id !== params.tid);
    touch(trip);
    return reply(200, { deleted: true });
  }));

  // packing
  on('POST', '/api/trips/:id/packing/template', withTrip((ctx, trip) => {
    const existing = new Set(trip.packing.map((p) => p.name));
    for (const name of PACKING_TEMPLATE) {
      if (!existing.has(name)) trip.packing.push({ id: uid(), name, done: false });
    }
    touch(trip);
    return reply(200, { trip });
  }));
  on('POST', '/api/trips/:id/packing', withTrip(({ body }, trip) => {
    const name = str(body.name);
    if (!name) return bad('请填写行李名称');
    if (trip.packing.some((p) => p.name === name)) {
      return reply(409, { error: 'duplicate', error_description: '该行李已存在' });
    }
    const item = { id: uid(), name, done: false };
    trip.packing.push(item);
    touch(trip);
    return reply(201, { item });
  }));
  on('PUT', '/api/trips/:id/packing/:pid', withTrip(({ body, params }, trip) => {
    const item = trip.packing.find((x) => x.id === params.pid);
    if (!item) return notFound('行李不存在');
    if (body.name !== undefined && str(body.name)) item.name = str(body.name);
    if (body.done !== undefined) item.done = Boolean(body.done);
    touch(trip);
    return reply(200, { item });
  }));
  on('DELETE', '/api/trips/:id/packing/:pid', withTrip(({ params }, trip) => {
    trip.packing = trip.packing.filter((p) => p.id !== params.pid);
    touch(trip);
    return reply(200, { deleted: true });
  }));

  // expenses
  const EXPENSE_CURRENCY_RE = /^[A-Z]{1,8}$/;
  function normalizeDemoExpense(body, partial) {
    const out = {};
    if (!partial || body.title !== undefined) {
      const title = str(body.title);
      if (!title) return { error: '请填写花费项目' };
      out.title = title;
    }
    if (!partial || body.amount !== undefined) {
      const amount = Number(body.amount);
      if (!Number.isFinite(amount) || amount <= 0) return { error: '金额需为大于 0 的数字' };
      out.amount = amount;
    }
    if (!partial || body.category !== undefined) {
      const category = str(body.category) || 'other';
      if (!EXPENSE_CATEGORIES.includes(category)) return { error: '花费分类无效' };
      out.category = category;
    }
    if (body.payer !== undefined) {
      if (body.payer === null || body.payer === '') out.payer = null;
      else if (typeof body.payer !== 'string') return { error: '付款人格式无效' };
      else out.payer = body.payer.trim().slice(0, 40) || null;
    }
    if (body.participants !== undefined) {
      if (body.participants === null) out.participants = null;
      else if (!Array.isArray(body.participants) || body.participants.some((p) => typeof p !== 'string')) {
        return { error: '参与分摊成员必须是字符串数组' };
      } else {
        const cleaned = Array.from(new Set(body.participants.map((p) => p.trim()).filter(Boolean)));
        out.participants = cleaned.length ? cleaned : null;
      }
    }
    if (body.currency !== undefined) {
      if (body.currency === null || body.currency === '') out.currency = null;
      else if (typeof body.currency !== 'string') return { error: '币种格式无效' };
      else {
        const cur = body.currency.trim().toUpperCase();
        if (!cur) out.currency = null;
        else if (!EXPENSE_CURRENCY_RE.test(cur)) return { error: '币种需为 1–8 位大写字母代码' };
        else out.currency = cur;
      }
    }
    return { value: out };
  }
  on('POST', '/api/trips/:id/expenses', withTrip(({ body }, trip) => {
    const parsed = normalizeDemoExpense(body, false);
    if (parsed.error) return bad(parsed.error);
    const v = parsed.value;
    const expense = { id: uid(), title: v.title, amount: v.amount, category: v.category };
    if (v.payer) expense.payer = v.payer;
    if (v.participants) expense.participants = v.participants;
    if (v.currency) expense.currency = v.currency;
    trip.expenses.push(expense);
    touch(trip);
    return reply(201, { expense });
  }));
  on('PUT', '/api/trips/:id/expenses/:eid', withTrip(({ body, params }, trip) => {
    const expense = trip.expenses.find((e) => e.id === params.eid);
    if (!expense) return notFound('花费记录不存在');
    const parsed = normalizeDemoExpense(body, true);
    if (parsed.error) return bad(parsed.error);
    const v = parsed.value;
    if (v.title !== undefined) expense.title = v.title;
    if (v.amount !== undefined) expense.amount = v.amount;
    if (v.category !== undefined) expense.category = v.category;
    for (const key of ['payer', 'participants', 'currency']) {
      if (v[key] !== undefined) {
        if (v[key] === null) delete expense[key];
        else expense[key] = v[key];
      }
    }
    touch(trip);
    return reply(200, { expense });
  }));
  on('DELETE', '/api/trips/:id/expenses/:eid', withTrip(({ params }, trip) => {
    trip.expenses = trip.expenses.filter((e) => e.id !== params.eid);
    touch(trip);
    return reply(200, { deleted: true });
  }));

  // bookings
  on('POST', '/api/trips/:id/bookings', withTrip(({ body }, trip) => {
    const title = str(body.title);
    const type = str(body.type) || 'other';
    if (!title) return bad('请填写预订标题');
    if (!BOOKING_TYPES.includes(type)) return bad('预订类型无效');
    if (body.start && Number.isNaN(new Date(body.start).getTime())) return bad('开始日期无效');
    if (body.end && Number.isNaN(new Date(body.end).getTime())) return bad('结束日期无效');
    const booking = {
      id: uid(), type, title,
      provider: str(body.provider) || null,
      confirmationNo: str(body.confirmationNo) || null,
      start: body.start ? new Date(body.start).toISOString() : null,
      end: body.end ? new Date(body.end).toISOString() : null,
      note: str(body.note) || null,
    };
    if (body.priceCents !== undefined && body.priceCents !== null && body.priceCents !== '') {
      const cents = Number(body.priceCents);
      if (!Number.isInteger(cents) || cents < 0) return bad('参考价格无效');
      booking.priceCents = cents;
    }
    if (str(body.currency)) booking.currency = str(body.currency).toUpperCase();
    if (str(body.sourceProvider)) booking.sourceProvider = str(body.sourceProvider).slice(0, 40);
    if (str(body.hotelId)) booking.hotelId = str(body.hotelId).slice(0, 128);
    if (str(body.outboundUrl)) booking.outboundUrl = str(body.outboundUrl).slice(0, 1000);
    trip.bookings.push(booking);
    trip.bookings.sort((a, b) => String(a.start || '9999').localeCompare(String(b.start || '9999')));
    touch(trip);
    return reply(201, { booking });
  }));
  on('DELETE', '/api/trips/:id/bookings/:bid', withTrip(({ params }, trip) => {
    trip.bookings = trip.bookings.filter((b) => b.id !== params.bid);
    touch(trip);
    return reply(200, { deleted: true });
  }));

  // prep
  on('POST', '/api/trips/:id/prep', withTrip(({ body }, trip) => {
    const title = str(body.title);
    if (!title) return bad('请填写行前准备内容');
    if (!Array.isArray(trip.prep)) trip.prep = [];
    const item = { id: uid(), title: title.slice(0, 100), done: false };
    trip.prep.push(item);
    touch(trip);
    return reply(201, { item });
  }));
  on('PUT', '/api/trips/:id/prep/:pid', withTrip(({ body, params }, trip) => {
    const list = Array.isArray(trip.prep) ? trip.prep : [];
    const item = list.find((x) => x.id === params.pid);
    if (!item) return notFound('行前准备项不存在');
    if (body.title !== undefined && str(body.title)) item.title = str(body.title).slice(0, 100);
    if (body.done !== undefined) item.done = Boolean(body.done);
    touch(trip);
    return reply(200, { item });
  }));
  on('DELETE', '/api/trips/:id/prep/:pid', withTrip(({ params }, trip) => {
    if (Array.isArray(trip.prep)) trip.prep = trip.prep.filter((x) => x.id !== params.pid);
    touch(trip);
    return reply(200, { deleted: true });
  }));

  // documents
  const DOC_CATEGORIES = ['passport', 'visa', 'insurance', 'ticket', 'hotel', 'other'];
  on('POST', '/api/trips/:id/documents', withTrip(({ body }, trip) => {
    const title = str(body.title);
    if (!title) return bad('请填写文档名称');
    const category = str(body.category) || 'other';
    if (!DOC_CATEGORIES.includes(category)) return bad('文档分类无效');
    if (!Array.isArray(trip.documents)) trip.documents = [];
    const doc = {
      id: uid(), title: title.slice(0, 80), category,
      docNo: str(body.docNo).slice(0, 80) || null,
      note: str(body.note).slice(0, 200) || null,
      createdAt: nowIso(),
    };
    trip.documents.push(doc);
    touch(trip);
    return reply(201, { document: doc });
  }));
  on('DELETE', '/api/trips/:id/documents/:did', withTrip(({ params }, trip) => {
    if (Array.isArray(trip.documents)) trip.documents = trip.documents.filter((x) => x.id !== params.did);
    touch(trip);
    return reply(200, { deleted: true });
  }));

  // journal
  on('POST', '/api/trips/:id/journal', withTrip(({ body }, trip) => {
    const text = str(body.text);
    const dayIndex = Number(body.dayIndex);
    const mood = str(body.mood) || 'happy';
    if (!text) return bad('日记内容不能为空');
    if (!Number.isInteger(dayIndex) || dayIndex < 0) return bad('dayIndex 无效');
    if (!MOODS.includes(mood)) return bad('mood 无效');
    const entry = { id: uid(), dayIndex, title: str(body.title) || null, text, mood, createdAt: nowIso() };
    trip.journal.push(entry);
    touch(trip);
    return reply(201, { entry });
  }));
  on('DELETE', '/api/trips/:id/journal/:jid', withTrip(({ params }, trip) => {
    trip.journal = trip.journal.filter((j) => j.id !== params.jid);
    touch(trip);
    return reply(200, { deleted: true });
  }));

  // members
  on('PUT', '/api/trips/:id/members', withTrip(({ body }, trip) => {
    const parsed = normalizeMembers(body.members);
    if (parsed.error) return bad(parsed.error);
    trip.members = parsed.value;
    touch(trip);
    return reply(200, { trip });
  }));

  // favorites / destinations / stats
  const favsOf = (d, auth) => d.favorites[auth.sub] || (d.favorites[auth.sub] = []);
  on('GET', '/api/favorites', ({ db: d, auth }) => reply(200, { ids: favsOf(d, auth) }));
  on('PUT', '/api/favorites', ({ db: d, auth, body }) => {
    const ids = body.ids;
    if (!Array.isArray(ids) || ids.some((x) => typeof x !== 'string')) return bad('ids 必须是字符串数组');
    d.favorites[auth.sub] = Array.from(new Set(ids));
    return reply(200, { ids: d.favorites[auth.sub] });
  });
  on('POST', '/api/favorites/:did', ({ db: d, auth, params }) => {
    if (!demoDestinations().some((x) => x.id === params.did)) return notFound('目的地不存在');
    const cur = favsOf(d, auth);
    if (!cur.includes(params.did)) cur.push(params.did);
    return reply(200, { ids: cur });
  });
  on('DELETE', '/api/favorites/:did', ({ db: d, auth, params }) => {
    d.favorites[auth.sub] = favsOf(d, auth).filter((x) => x !== params.did);
    return reply(200, { ids: d.favorites[auth.sub] });
  });
  on('GET', '/api/destinations', () => reply(200, { destinations: demoDestinations() }), true);
  on('GET', '/api/destinations/:did', ({ params }) => {
    const dest = demoDestinations().find((x) => x.id === params.did);
    return dest ? reply(200, { destination: dest }) : notFound('目的地不存在');
  }, true);
  on('GET', '/api/stats', ({ db: d, auth }) => {
    const trips = myTrips(d, auth);
    const today = new Date().toISOString().slice(0, 10);
    const past = trips.filter((t) => t.endDate < today);
    const days = past.reduce((sum, t) => sum + Math.round((new Date(t.endDate) - new Date(t.startDate)) / 86400000) + 1, 0);
    return reply(200, {
      stats: {
        trips: trips.length,
        visitedDestinations: new Set(trips.map((t) => t.destination)).size,
        openTodos: trips.reduce((s, t) => s + t.todos.filter((x) => !x.done).length, 0),
        favorites: favsOf(d, auth).length,
        traveledDays: days,
        totalSpent: trips.reduce((s, t) => s + t.expenses.reduce((a, e) => a + e.amount, 0), 0),
      },
    });
  });

  // ---------- 演示 AI:不调用任何大模型,用目录数据拼出示例 ----------
  const DEST_KEYS = {
    kyoto: ['京都', 'kyoto', '关西', '日本'],
    dali: ['大理', 'dali', '洱海', '云南'],
    chengdu: ['成都', 'chengdu', '四川', '熊猫'],
    chiangmai: ['清迈', 'chiang mai', 'chiangmai', '泰国'],
    iceland: ['冰岛', 'iceland', '极光'],
    santorini: ['圣托里尼', 'santorini', '希腊', '爱琴海'],
  };
  function matchDest(text) {
    const t = String(text).toLowerCase();
    return demoDestinations().find((d) => [d.name, ...(DEST_KEYS[d.id] || [])].some((k) => t.indexOf(k.toLowerCase()) >= 0)) || null;
  }
  const CN_NUM = { 一: 1, 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  function matchDays(text) {
    const m = /(\d{1,2}|[一两二三四五六七八九十])\s*(?:天|日|晚|days?|nights?)/i.exec(text);
    if (!m) return null;
    const n = CN_NUM[m[1]] || parseInt(m[1], 10);
    return Number.isFinite(n) ? Math.max(1, Math.min(14, n)) : null;
  }
  function guessType(title) {
    if (/市场|夜市|小吃|火锅|串串|晚餐|午餐|咖啡|茶社|烹饪|早市|汤豆腐/.test(title)) return 'food';
    if (/自驾|高铁|机场|航班|码头/.test(title)) return 'transport';
    if (/手工艺|购物|市集/.test(title)) return 'shopping';
    if (/温泉|按摩|日落|夜景|发呆|自由/.test(title)) return 'free';
    if (/入住|酒店|民宿|客栈/.test(title)) return 'hotel';
    return 'sightseeing';
  }
  const TIMES = ['09:00', '13:30', '18:30', '20:30'];

  function demoItinerary(prompt, locale) {
    const matched = matchDest(prompt);
    const destinations = demoDestinations();
    const dest = matched || destinations[prompt.length % destinations.length];
    const n = matchDays(prompt) || dest.suggestedDays;
    const en = /^en/i.test(locale || '');
    const days = [];
    for (let i = 0; i < n; i++) {
      const plan = dest.dailyPlan[i];
      const titles = plan || [
        en ? 'Slow morning, explore the neighborhood' : '睡到自然醒,周边随意逛逛',
        (en ? 'Explore ' : '探索 · ') + (dest.highlights[i % dest.highlights.length] || dest.name),
        en ? 'Local dinner' : '当地特色晚餐',
      ];
      days.push({
        dayIndex: i,
        activities: titles.map((title, j) => ({
          title,
          time: TIMES[j] || null,
          type: plan ? guessType(title) : (j === 0 ? 'free' : j === 2 ? 'food' : 'sightseeing'),
          note: i === 0 && j === 0 ? (en ? 'Best season: ' : '最佳季节:') + dest.bestSeason : null,
        })),
      });
    }
    const overview = (matched ? '' : (en
      ? 'This demo uses the local destination catalogue; here is ' + dest.name + '. '
      : '演示模式使用本地目的地目录，先用「' + dest.name + '」给你示范。')) + dest.summary;
    return {
      destination: dest.name,
      title: en ? dest.name + ' · ' + n + '-day trip' : dest.name + ' ' + n + ' 日 · ' + dest.tags.slice(0, 2).join('与') + '之旅',
      overview,
      days,
    };
  }

  function demoChat(message) {
    const dest = matchDest(message);
    const t = message;
    if (/签证|visa/i.test(t)) {
      return (dest ? dest.name + '的签证政策请以官方渠道为准。' : '签证政策请以目的地官方渠道为准。')
        + '一般建议:提前 4-6 周准备材料,护照有效期留足 6 个月以上,行程单和酒店预订单打印一份随身带。';
    }
    if (/预算|花费|多少钱|贵|省钱/.test(t)) {
      return '预算可以按「交通 40% · 住宿 30% · 餐饮 20% · 门票与购物 10%」先粗分,再按目的地调整。'
        + '在行程详情的「预算」页设好总额,每笔花费记进去,超支会直接标红提醒你。';
    }
    if (/行李|带什么|打包|装备/.test(t)) {
      return '基础清单:证件、充电器与充电宝、换洗衣物、舒适步行鞋、洗漱包、常用药、防晒、雨伞。'
        + '在行程的「行李」页点「按模板补齐」,这些会一次性加进去。';
    }
    if (dest) {
      return dest.name + '(' + dest.region + '):' + dest.summary + '\n\n最佳季节:' + dest.bestSeason
        + '。建议玩 ' + dest.suggestedDays + ' 天,别错过' + dest.highlights.slice(0, 3).join('、') + '。';
    }
    return '我可以帮你比较目的地、估算预算、列行李清单。试试问我「京都几月去最好」或「大理三天怎么安排」。'
      + '如果想直接拿到一份按天的安排,切到「生成行程」更方便。';
  }

  function validatePrompt(body, field) {
    const v = body && body[field];
    const locale = body && body.locale !== undefined ? body.locale : 'en';
    if (typeof v !== 'string' || v.length < 1 || v.length > 4000 || !v.trim()) return null;
    if (typeof locale !== 'string' || locale.length > 16) return null;
    return { text: v.trim(), locale: locale || 'en' };
  }
  const AI_BAD = { error: 'invalid_request', error_description: 'Invalid AI request' };

  on('GET', '/api/ai/status', () => reply(200, { configured: demoDestinations().length > 0, model: 'demo-sample' }));
  on('POST', '/api/ai/chat', ({ body }) => {
    const p = validatePrompt(body, 'message');
    if (!p) return reply(400, AI_BAD);
    return reply(200, { reply: demoChat(p.text), model: 'demo-sample' });
  });
  on('POST', '/api/ai/itinerary', ({ body }) => {
    const p = validatePrompt(body, 'prompt');
    if (!p) return reply(400, AI_BAD);
    if (!demoDestinations().length) return reply(503, { error: 'not_configured', error_description: '暂无已发布的演示目的地，请先在管理后台添加或发布目的地' });
    return reply(200, { itinerary: demoItinerary(p.text, p.locale), model: 'demo-sample' });
  });

  function validDemoPlan(value) {
    const exact = (object, required, optional = []) => object && typeof object === 'object' && !Array.isArray(object)
      && required.every((key) => Object.hasOwn(object, key)) && Object.keys(object).every((key) => required.includes(key) || optional.includes(key));
    const text = (v, min, max) => typeof v === 'string' && v.length >= min && v.length <= max && (min === 0 || v.trim());
    if (!exact(value, ['destination', 'title', 'overview', 'days']) || !text(value.destination, 1, 120)
      || !text(value.title, 1, 120) || !text(value.overview, 1, 1000) || !Array.isArray(value.days)
      || value.days.length < 1 || value.days.length > 14) return false;
    let total = 0;
    return value.days.every((day, index) => {
      if (!exact(day, ['dayIndex', 'activities']) || day.dayIndex !== index || !Array.isArray(day.activities)
        || !day.activities.length || day.activities.length > 8) return false;
      total += day.activities.length;
      return total <= 60 && day.activities.every((a) => exact(a, ['title', 'time', 'type'], ['note'])
        && text(a.title, 1, 120) && ACTIVITY_TYPES.includes(a.type)
        && (a.time === null || typeof a.time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(a.time))
        && (a.note == null || text(a.note, 0, 300)));
    });
  }

  function demoPlanItinerary(message, locale) {
    const itinerary = demoItinerary(message, locale);
    itinerary.title = itinerary.title.slice(0, 120).trim();
    itinerary.overview = itinerary.overview.slice(0, 1000).trim();
    let remaining = 60;
    // 目录比方案的限制宽；只裁剪本接口的派生结果，并为后续每天预留一项。
    itinerary.days = itinerary.days.slice(0, 14).map((day, index, days) => {
      const limit = Math.min(8, remaining - (days.length - index - 1));
      const activities = day.activities.slice(0, limit).map((activity) => ({
        ...activity, title: activity.title.slice(0, 120).trim(),
        note: activity.note === null ? null : activity.note.slice(0, 300).trim(),
      }));
      // 合法目录允许空日；仅为新方案补活动，保留目录和旧生成接口的原样结果。
      if (!activities.length) activities.push({
        title: /^en/i.test(locale || '') ? 'Free time' : '自由活动', time: null, type: 'free', note: null,
      });
      remaining -= activities.length;
      return { dayIndex: index, activities };
    });
    return itinerary;
  }

  function demoPlanChat(message, current, locale) {
    if (!current) return { reply: '已用本地目录生成演示方案。可以继续修改第二天的活动或加一天。', itinerary: demoPlanItinerary(message, locale) };
    const next = clone(current);
    const dayMatch = /第\s*([^\s，,。；;]+)\s*天/.exec(message);
    const numeral = dayMatch && dayMatch[1];
    const requestedDay = numeral && (/^\d{1,2}$/.test(numeral) ? Number(numeral)
      : numeral === '十' ? 10 : /^十[一二三四]$/.test(numeral) ? 10 + CN_NUM[numeral[1]] : CN_NUM[numeral]);
    if (dayMatch && (!Number.isInteger(requestedDay) || requestedDay < 1 || requestedDay > next.days.length)) {
      return { reply: '演示方案无法识别这个天数或超出当前方案范围，原方案未改动。', itinerary: next };
    }
    const day = dayMatch ? requestedDay - 1 : 0;
    const title = /博物馆/.test(message) ? '博物馆' : /咖啡馆/.test(message) ? '咖啡馆' : null;
    if (title && next.days[day]) {
      // 只替换指定天的首项，其余活动（包括手工编辑）原样保留。
      Object.assign(next.days[day].activities[0], { title: next.destination.slice(0, 120 - title.length) + title, type: title === '咖啡馆' ? 'food' : 'sightseeing', note: '离线演示示例，请自行确认开放时间。' });
      return { reply: '演示方案已把第 ' + (day + 1) + ' 天首项改为' + title + '，其它安排保留。', itinerary: next };
    }
    const total = next.days.reduce((sum, entry) => sum + entry.activities.length, 0);
    if (/加一天|增加一天/.test(message) && next.days.length < 14 && total < 60) {
      next.days.push({ dayIndex: next.days.length, activities: [{ title: ('自由探索' + next.destination).slice(0, 120), time: null, type: 'free', note: '离线演示新增的一天。' }] });
      return { reply: '演示方案已增加一天，其它安排保留。', itinerary: next };
    }
    return { reply: '离线演示仅支持指定某天改去博物馆、咖啡馆，或加一天；当前方案未改动。', itinerary: next };
  }

  on('POST', '/api/ai/plan-chat', ({ body }) => {
    const bytes = (v) => encodeURIComponent(JSON.stringify(v).toWellFormed()).replace(/%[0-9A-F]{2}|[^%]/g, 'x').length;
    const tooLarge = () => reply(413, { error: 'ai_context_too_large', error_description: '对话上下文或当前方案过大，请精简后重试' });
    if (bytes(body) > 256 * 1024 || body.itinerary != null && bytes(body.itinerary) > 128 * 1024) return tooLarge();
    const p = validatePrompt(body, 'message');
    if (!p || Array.isArray(body) || Object.keys(body).some((key) => !['message', 'locale', 'history', 'itinerary'].includes(key))) return reply(400, AI_BAD);
    const history = body.history === undefined ? [] : body.history;
    if (!Array.isArray(history)) return reply(400, AI_BAD);
    if (history.length > 20 || bytes(history) > 24 * 1024) return tooLarge();
    if (history.some((entry) => !entry || typeof entry !== 'object' || Array.isArray(entry)
      || Object.keys(entry).length !== 2 || !['user', 'assistant'].includes(entry.role)
      || !validatePrompt({ message: entry.content }, 'message'))) return reply(400, AI_BAD);
    if (body.itinerary != null && !validDemoPlan(body.itinerary)) return reply(400, AI_BAD);
    if (!demoDestinations().length) return reply(503, { error: 'ai_unavailable', error_description: '暂无已发布的演示目的地，请先发布目的地' });
    const result = demoPlanChat(p.text, body.itinerary, p.locale);
    if (!validDemoPlan(result.itinerary)) return reply(502, { error: 'ai_upstream_error', error_description: '演示目录无法生成合法方案，请检查目的地内容' });
    return reply(200, { ...result, model: 'demo-sample' });
  });

  // ---------- 导出 ----------
  window.TW = {
    connect,
    conn,
    useDemo,
    leaveDemo,
    authConfig,
    ssoLogin,
    finishSsoReturn,
    SSO_ERRORS,
    session: getSession,
    onAuthLost(fn) { lostHandlers.push(fn); },
    login,
    register,
    logout,
    me,
    introspect,
    get: (p) => send('GET', p),
    post: (p, b) => send('POST', p, b === undefined ? {} : b),
    put: (p, b) => send('PUT', p, b === undefined ? {} : b),
    del: (p) => send('DELETE', p),
    store,
    demoAdmin,
    reloadDemo,
    resetDemo,
    DEMO_ACCOUNT,
    DEFAULT_BASE,
    ApiError,
  };
})();
