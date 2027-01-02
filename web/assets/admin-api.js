/* 行程有谱 · 管理 API 客户端
 * window.TW.admin 封装 /api/admin/*：真实的 TW.get/post/put/del，
 * 离线演示模式（TW.conn().mode === 'demo'）适配浏览器内的演示数据。
 * 依赖 api.js 先加载；不保存令牌，不接触服务端密钥。
 */
(function () {
  'use strict';
  const TW = window.TW;
  const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
  const unsupported = () => Promise.reject(new TW.ApiError(0, 'demo_unsupported', '离线演示不支持此项设置'));
  const isDemo = () => {
    try { return TW.conn().mode === 'demo'; } catch (e) { return false; }
  };

  /** 空值（null/undefined/''）与 'all' 不进入 query，避免把“全部”当成筛选条件。 */
  function qs(options) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(options || {})) {
      if (value === '' || value == null || value === 'all') continue;
      params.set(key, String(value));
    }
    const text = params.toString();
    return text ? '?' + text : '';
  }

  const today = () => new Date().toISOString().slice(0, 10);
  const tripStatus = (trip) => (String(trip.endDate).slice(0, 10) < today() ? 'past'
    : String(trip.startDate).slice(0, 10) > today() ? 'upcoming' : 'ongoing');
  const countOf = (value) => (Array.isArray(value) ? value.length : 0);
  const needle = (value) => String(value || '').trim().toLowerCase();
  const hit = (q, ...values) => !needle(q) || values.some((value) => String(value || '').toLowerCase().includes(needle(q)));
  const paged = (items, query) => {
    const page = Number((query || {}).page) > 0 ? Math.floor(Number(query.page)) : 1;
    const size = Number((query || {}).pageSize) > 0 ? Math.min(100, Math.floor(Number(query.pageSize))) : 20;
    return { items: items.slice((page - 1) * size, page * size), total: items.length };
  };

  function toAdminUser(user, trips) {
    return {
      id: user.id, account: user.account, nickname: user.nickname, source: user.source || 'local',
      // 演示库只有一个内置账号，它必须能进入管理端，默认视为管理员。
      role: user.role || 'admin', disabled: user.disabled === true, email: user.email || null,
      createdAt: user.createdAt || null, updatedAt: user.updatedAt || user.createdAt || null,
      lastLoginAt: user.lastLoginAt || null,
      tripCount: trips.filter((trip) => trip.userId === user.id).length,
    };
  }

  function toAdminTrip(trip, users) {
    const owner = users.find((user) => user.id === trip.userId) || null;
    return {
      id: trip.id, title: trip.title, destination: trip.destination,
      startDate: trip.startDate, endDate: trip.endDate, budget: trip.budget == null ? null : trip.budget,
      owner: owner ? { id: owner.id, account: owner.account, nickname: owner.nickname } : null,
      counts: {
        activities: countOf(trip.activities), todos: countOf(trip.todos), packing: countOf(trip.packing),
        expenses: countOf(trip.expenses), bookings: countOf(trip.bookings), journal: countOf(trip.journal),
        members: countOf(trip.members),
      },
      updatedAt: trip.updatedAt || trip.createdAt || null,
    };
  }

  const remote = {
    overview: () => TW.get('/api/admin/overview'),
    users: {
      list: (query) => TW.get('/api/admin/users' + qs(query)),
      create: (body) => TW.post('/api/admin/users', body),
      update: (id, body) => TW.put('/api/admin/users/' + encodeURIComponent(id), body),
      remove: (id) => TW.del('/api/admin/users/' + encodeURIComponent(id)),
    },
    trips: {
      list: (query) => TW.get('/api/admin/trips' + qs(query)),
      get: (id) => TW.get('/api/admin/trips/' + encodeURIComponent(id)),
      create: (body) => TW.post('/api/admin/trips', body),
      update: (id, body) => TW.put('/api/admin/trips/' + encodeURIComponent(id), body),
      remove: (id) => TW.del('/api/admin/trips/' + encodeURIComponent(id)),
    },
    destinations: {
      list: (query) => TW.get('/api/admin/destinations' + qs(query)),
      create: (body) => TW.post('/api/admin/destinations', body),
      update: (id, body) => TW.put('/api/admin/destinations/' + encodeURIComponent(id), body),
      remove: (id) => TW.del('/api/admin/destinations/' + encodeURIComponent(id)),
    },
    settings: {
      get: () => TW.get('/api/admin/settings'),
      updateLoginMethods: (body) => TW.put('/api/admin/settings/login-methods', body),
      updateSso: (body) => TW.put('/api/admin/settings/sso', body),
      testSso: (body) => TW.post('/api/admin/settings/sso/test', body === undefined ? {} : body),
      updateAi: (body) => TW.put('/api/admin/settings/ai', body),
      testAi: (body) => TW.post('/api/admin/settings/ai/test', body === undefined ? {} : body),
      updateHuawei: (body) => TW.put('/api/admin/settings/huawei', body),
      updateAccess: (body) => TW.put('/api/admin/settings/access', body),
      updateSessions: (body) => TW.put('/api/admin/settings/sessions', body),
      updateOta: (body) => TW.put('/api/admin/settings/ota', body),
      testOta: (body) => TW.post('/api/admin/settings/ota/test', body === undefined ? {} : body),
    },
    events: { list: (query) => TW.get('/api/admin/events' + qs(query)) },
  };

  /** 演示快照：与服务端形状一致，筛选/分页在内存完成（不区分大小写包含）。 */
  function snapshot() {
    const data = TW.demoAdmin.snapshot();
    const users = data.users || [];
    const trips = data.trips || [];
    return {
      users: users.map((user) => toAdminUser(user, trips)),
      trips: trips.map((trip) => toAdminTrip(trip, users)),
      destinations: clone(data.destinations || []),
      rawTrips: trips,
    };
  }
  const detail = (id) => {
    const snap = snapshot();
    const trip = snap.rawTrips.find((item) => item.id === id);
    if (!trip) throw new TW.ApiError(404, 'not_found', '行程不存在');
    // 与 GET /api/admin/trips/:id 一致：完整行程 + owner。
    const full = clone(trip);
    full.owner = (snap.trips.find((item) => item.id === id) || {}).owner || null;
    return { trip: full };
  };

  // 局部更新：先合并快照里的完整记录，避免只传局部字段时丢掉每日安排、备注或归属。
  const mergeUser = (id, body) => {
    const current = snapshot().users.find((user) => user.id === id);
    const value = current ? { ...current, ...body } : null;
    if (value && body.account === undefined) value.account = current.account;
    return value;
  };
  const mergeTrip = (id, body) => {
    const snap = snapshot();
    const raw = snap.rawTrips.find((trip) => trip.id === id);
    if (!raw) return null;
    const next = { ...clone(raw), ...body };
    if (body.userId === undefined) next.userId = raw.userId;
    return next;
  };
  const mergeDestination = (id, body) => {
    const current = snapshot().destinations.find((item) => item.id === id);
    return current ? { ...clone(current), ...body } : null;
  };

  const demo = {
    overview() {
      const snap = snapshot();
      const counts = { users: snap.users.length, activeUsers: snap.users.filter((u) => !u.disabled).length,
        disabledUsers: snap.users.filter((u) => u.disabled).length, admins: snap.users.filter((u) => u.role === 'admin').length,
        trips: snap.trips.length, upcomingTrips: 0, ongoingTrips: 0, pastTrips: 0,
        destinations: snap.destinations.length, publishedDestinations: 0, draftDestinations: 0 };
      const distribution = new Map();
      for (const trip of snap.trips) {
        if (tripStatus(trip) === 'upcoming') counts.upcomingTrips += 1;
        else if (tripStatus(trip) === 'ongoing') counts.ongoingTrips += 1;
        else counts.pastTrips += 1;
        distribution.set(trip.destination, (distribution.get(trip.destination) || 0) + 1);
      }
      for (const destination of snap.destinations) {
        if (destination.published === false) counts.draftDestinations += 1;
        else counts.publishedDestinations += 1;
      }
      const events = TW.demoAdmin.snapshot().events || [];
      return Promise.resolve({
        counts,
        recentTrips: snap.trips.slice().sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))).slice(0, 5),
        destinationDistribution: [...distribution].map(([destination, count]) => ({ destination, count }))
          .sort((a, b) => b.count - a.count || a.destination.localeCompare(b.destination)),
        events: clone(events.slice(0, 8)),
        attention: { ssoEnabled: false, ssoConfigured: false, passwordLogin: true },
      });
    },
    users: {
      list(query) {
        const q = query || {};
        const items = snapshot().users.filter((user) => hit(q.q, user.account, user.nickname) &&
          (!q.role || q.role === 'all' || user.role === q.role) &&
          (!q.status || q.status === 'all' || (q.status === 'disabled') === user.disabled));
        return Promise.resolve(paged(items, q));
      },
      create(body) {
        const before = snapshot().users.map((user) => user.id);
        // 与服务端一致：role 缺省为 user，不能把创建者自己的管理员角色带过去。
        TW.demoAdmin.saveUser({
          account: body.account, nickname: body.nickname, password: body.password,
          role: body.role === undefined ? 'user' : body.role, disabled: body.disabled === true,
        });
        return Promise.resolve({ user: snapshot().users.find((user) => !before.includes(user.id)) });
      },
      update(id, body) {
        const value = mergeUser(id, body || {});
        if (!value) return Promise.reject(new TW.ApiError(404, 'not_found', '用户不存在'));
        // 与服务端一致：已存在同 id 时仅这些字段可改，其余保留。
        TW.demoAdmin.saveUser({ id, account: value.account, nickname: value.nickname,
          role: value.role, disabled: value.disabled, password: value.password });
        return Promise.resolve({ user: snapshot().users.find((user) => user.id === id) });
      },
      remove(id) {
        TW.demoAdmin.removeUser(id);
        return Promise.resolve({ deleted: true });
      },
    },
    trips: {
      list(query) {
        const q = query || {};
        const snap = snapshot();
        const items = snap.trips.filter((trip) => {
          if (q.status && q.status !== 'all' && tripStatus(trip) !== q.status) return false;
          if (q.userId && (!trip.owner || trip.owner.id !== q.userId)) return false;
          return hit(q.q, trip.title, trip.destination, trip.owner && trip.owner.nickname);
        });
        return Promise.resolve(paged(items, q));
      },
      get: (id) => Promise.resolve(detail(id)),
      create(body) {
        const before = snapshot().rawTrips.map((trip) => trip.id);
        TW.demoAdmin.saveTrip(body);
        const created = snapshot().rawTrips.find((trip) => !before.includes(trip.id));
        return Promise.resolve(detail(created && created.id));
      },
      update(id, body) {
        const value = mergeTrip(id, body || {});
        if (!value) return Promise.reject(new TW.ApiError(404, 'not_found', '行程不存在'));
        TW.demoAdmin.saveTrip(value);
        return Promise.resolve(detail(id));
      },
      remove(id) { TW.demoAdmin.removeTrip(id); return Promise.resolve({ deleted: true }); },
    },
    destinations: {
      list(query) {
        const q = query || {};
        // published 可能是布尔值或 'true'/'false' 字符串：两者都要生效，'all'/空值不过滤。
        const want = q.published === true || q.published === 'true' ? true
          : q.published === false || q.published === 'false' ? false : null;
        const items = snapshot().destinations.filter((item) => {
          if (want !== null && (item.published !== false) !== want) return false;
          return hit(q.q, item.name, item.region, ...(item.tags || []));
        });
        return Promise.resolve(paged(items, q));
      },
      create(body) {
        const before = snapshot().destinations.map((item) => item.id);
        TW.demoAdmin.saveDestination(body);
        const created = snapshot().destinations.find((item) => !before.includes(item.id));
        return Promise.resolve({ destination: created || snapshot().destinations.find((item) => item.name === body.name) });
      },
      update(id, body) {
        const value = mergeDestination(id, body || {});
        if (!value) return Promise.reject(new TW.ApiError(404, 'not_found', '目的地不存在'));
        TW.demoAdmin.saveDestination(value);
        return Promise.resolve({ destination: snapshot().destinations.find((item) => item.id === id) });
      },
      remove(id) { TW.demoAdmin.removeDestination(id); return Promise.resolve({ deleted: true }); },
    },
    settings: { get: unsupported, updateLoginMethods: unsupported, updateSso: unsupported, testSso: unsupported,
      updateAi: unsupported, testAi: unsupported, updateHuawei: unsupported, updateAccess: unsupported, updateSessions: unsupported,
      updateOta: unsupported, testOta: unsupported },
    events: { list: unsupported },
  };

  /** 每次访问按当前连接状态选择实现：切换演示/真实服务后无需重新加载页面。 */
  const pick = (key) => {
    const surface = (isDemo() ? demo : remote)[key];
    if (!surface) throw new Error('未知的管理接口: ' + key);
    if (typeof surface === 'function') return surface;
    const nested = {};
    for (const [name, fn] of Object.entries(surface)) nested[name] = fn;
    return nested;
  };

  window.TW.admin = {
    get overview() { return pick('overview'); },
    get users() { return pick('users'); },
    get trips() { return pick('trips'); },
    get destinations() { return pick('destinations'); },
    get settings() { return pick('settings'); },
    get events() { return pick('events'); },
    queryString: qs,
    toAdminUser,
    toAdminTrip,
  };
})();
