/* 行程有谱 · 管理后台
 * 阶段机：boot → offline / login / forbidden / ready。
 * 只有管理员（/api/me 的 role === 'admin'）才会渲染侧栏与数据；
 * 数据一律经 TW.admin（/api/admin/*），演示模式由 admin-api.js 适配。
 */
(function () {
  'use strict';
  const TW = window.TW;
  const $ = (sel, scope) => (scope || document).querySelector(sel);
  const $$ = (sel, scope) => Array.from((scope || document).querySelectorAll(sel));
  const esc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const money = (v) => (v == null || v === '' ? '未设置' : '¥' + Number(v).toLocaleString('zh-CN', { maximumFractionDigits: 2 }));
  const dt = (v) => (v ? new Date(v).toLocaleString('zh-CN', { hour12: false }) : '从未登录');

  const meta = {
    overview: ['工作概览', '查看行程、用户与目的地的最新状态。', 'home'],
    users: ['用户管理', '维护账号、角色与登录状态。', 'users'],
    trips: ['行程管理', '查看、维护行程并调整归属。', 'trip'],
    destinations: ['目的地管理', '整理目的地介绍并控制发布状态。', 'compass'],
    events: ['操作记录', '查看管理员与登录相关的操作。', 'history'],
    settings: ['接入设置', '管理登录方式、SSO、AI、华为账号、跨域与登录会话。', 'settings'],
  };
  const icons = {
    home: '<path d="m3 10 9-7 9 7M5 9v11h14V9m-9 11v-6h4v6"/>',
    users: '<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0M17 5a3 3 0 0 1 0 6m1 3a6 6 0 0 1 3 5"/>',
    trip: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V4h8v3M3 12h18"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="m16 8-3 5-5 3 3-5z"/>',
    settings: '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="10" cy="18" r="2"/>',
    history: '<path d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5"/><path d="M12 8v4l3 2"/>',
    arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
    plus: '<path d="M5 12h14M12 5v14"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10h.01"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 8-8m-3 3 2 2m-5 1 2 2"/>',
  };
  const ic = (name) => '<svg class="od-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (icons[name] || '') + '</svg>';

  const S = {
    phase: 'boot', me: null, conn: null, auth: null, notice: null,
    view: meta[location.hash.slice(1)] ? location.hash.slice(1) : 'overview',
    seq: 0,
    list: { q: '', filter: 'all', page: 1, size: 20, data: null, loading: false, error: null },
    overview: null, settings: null, settingsBody: '', loginDraft: null, ssoDraft: null, ssoTest: null, ssoError: null,
    aiDraft: null, aiTest: null, aiError: null, huaweiDraft: null, huaweiError: null,
    accessDraft: null, accessError: null, sessionsDraft: null, sessionsError: null, settingsBusy: {},
    loginError: null, ssoAdmins: null, events: { items: [], done: false, loading: false, error: null },
    dialog: null, returnTo: null, saving: false,
  };

  function toast(text, bad) {
    const el = $('#admin-toast');
    el.textContent = text;
    el.classList.toggle('is-bad', Boolean(bad));
    el.classList.add('is-on');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => el.classList.remove('is-on'), 3200);
  }

  function show(phase) {
    S.phase = phase;
    $('#admin-boot').hidden = phase !== 'boot';
    $('#admin-auth').hidden = !['login', 'offline', 'forbidden'].includes(phase);
    $('#admin-shell').hidden = phase !== 'ready';
    if (phase !== 'ready') $('#admin-me').textContent = '';
  }

  // ---------- 登录卡片 ----------
  function loginCard() {
    const methods = (S.auth && S.auth.methods) || { password: true };
    const sso = methods.sso && S.auth && S.auth.sso;
    const other = methods.sso || methods.huawei;
    const demo = S.conn && S.conn.mode === 'demo';
    const providerName = esc((sso && sso.providerName) || '统一身份认证');
    let html = '<div class="admin-auth-card">'
      + '<div class="admin-auth-head"><h1>管理后台登录</h1><p>使用管理员账号登录后管理用户、行程与目的地。</p></div>'
      + (S.notice ? '<div class="alert alert-warn" role="status">' + ic('info') + '<span>' + esc(S.notice) + '</span></div>' : '')
      + (demo ? '<div class="admin-auth-demo">' + ic('info') + '<span>本地演示账号 <span class="mono">' + esc(TW.DEMO_ACCOUNT.account) + '</span> / <span class="mono">' + esc(TW.DEMO_ACCOUNT.password) + '</span></span></div>' : '');
    if (methods.password) {
      html += '<div class="od-stack admin-auth-fields">'
        + '<div class="alert alert-bad" id="admin-login-error" role="alert" hidden></div>'
        + '<div class="field"><label for="admin-acc">账号</label><input class="input" id="admin-acc" type="text" autocomplete="username" inputmode="email" placeholder="手机号或邮箱" aria-describedby="admin-login-error"></div>'
        + '<div class="field"><label for="admin-pw">密码</label><input class="input" id="admin-pw" type="password" autocomplete="current-password" placeholder="至少 6 位" aria-describedby="admin-login-error"></div>'
        + '<button type="button" class="btn btn-primary btn-block" data-action="login-submit" id="admin-login-submit">登录</button>'
        + '</div>';
    }
    if (methods.password && other) html += '<p class="admin-auth-or"><span>或</span></p>';
    if (methods.sso) html += '<button type="button" class="btn ' + (methods.password ? 'btn-ghost' : 'btn-primary') + ' btn-block" data-action="login-sso">' + ic('key') + '<span>使用 ' + providerName + ' 登录</span></button>';
    if (methods.huawei) html += '<button type="button" class="btn btn-ghost btn-block" data-action="login-huawei">' + ic('users') + '<span>华为账号登录</span></button>';
    if (!methods.password && !other) html += '<p class="hint" role="status">当前没有可用的登录方式，请联系管理员</p>';
    if (demo) html += '<p class="hint">演示模式下登录只校验本浏览器内的演示账号。</p>';
    else if (methods.password) html += '<p class="hint">首次部署时，初始管理员账号和密码打印在服务启动日志里（Docker：<span class="mono">docker compose logs tripwise</span>）。</p>';
    html += '<p class="admin-auth-foot"><a class="link-btn" href="index.html">返回旅行前台</a></p></div>';
    return html;
  }

  function offlineCard() {
    return '<div class="admin-auth-card"><div class="admin-auth-head"><h1>未连接服务</h1>'
      + '<p>' + (S.notice ? esc(S.notice) : '连不上服务，请确认地址后重试。') + '</p></div>'
      + '<div class="od-stack admin-auth-fields">'
      + '<div class="field"><label for="admin-base">服务地址</label><input class="input" id="admin-base" type="url" value="' + esc((S.conn && S.conn.base) || '') + '" placeholder="https://trip.example.com" autocomplete="url"></div>'
      + '<button type="button" class="btn btn-primary btn-block" data-action="reconnect">重新连接</button>'
      + '<button type="button" class="btn btn-ghost btn-block" data-action="use-demo">使用离线演示</button>'
      + '</div><p class="admin-auth-foot"><a class="link-btn" href="index.html">返回旅行前台</a></p></div>';
  }

  function forbiddenCard() {
    const me = S.me || {};
    return '<div class="admin-auth-card"><div class="admin-auth-head"><h1>当前账号没有管理员权限</h1>'
      + '<p>已登录 <strong>' + esc(me.nickname || me.account || '当前账号') + '</strong>' + (me.account ? '（' + esc(me.account) + '）' : '')
      + '，请使用管理员账号，或返回前台继续使用。</p></div>'
      + '<div class="od-stack admin-auth-fields">'
      + '<a class="btn btn-primary btn-block" href="index.html">返回前台</a>'
      + '<button type="button" class="btn btn-quiet btn-block" data-action="sign-out">退出登录</button>'
      + '</div></div>';
  }

  function renderAuth(phase) {
    const state = phase || S.phase;
    const el = $('#admin-auth');
    el.innerHTML = state === 'login' ? loginCard() : state === 'offline' ? offlineCard() : forbiddenCard();
  }

  // ---------- 引导 ----------
  async function readMe() {
    const me = await TW.me();
    S.me = me;
    return me;
  }

  async function boot() {
    show('boot');
    try { S.conn = await TW.connect(); } catch (e) { S.conn = TW.conn(); }
    const returned = await TW.finishSsoReturn();
    if (returned && !returned.ok) S.notice = returned.message;
    if (S.conn.mode === 'offline') { S.notice = '连不上服务，请稍后重试。'; show('offline'); return renderAuth('offline'); }
    try { S.auth = await TW.authConfig(); } catch (e) { S.auth = null; if (!S.notice) S.notice = e.message; }
    if (!TW.session() && !(returned && returned.ok)) { show('login'); return renderAuth('login'); }
    try {
      const me = await readMe();
      if (me.role !== 'admin') { show('forbidden'); return renderAuth('forbidden'); }
    } catch (e) {
      if (e && e.status === 403) { show('forbidden'); return renderAuth('forbidden'); }
      // 会话已过期或被吊销：清掉本地凭证再登录，不能当成“无权限”。
      if (e && (e.status === 401 || e.code === 'invalid_token' || e.code === 'session_expired')) await TW.logout();
      S.me = null;
      S.notice = '登录已过期，请重新登录。';
      show('login');
      return renderAuth('login');
    }
    S.notice = null;
    await enter();
  }

  async function enter() {
    show('ready');
    $('#admin-sign-out').hidden = false;
    $('#admin-me').textContent = S.me.nickname || S.me.account || '';
    navigation();
    await loadView();
    const start = readHash();
    if (start && start.params.toString()) { applyHash(start.view, start.params); await loadView(); }
  }

  function navigation() {
    $('#admin-nav').innerHTML = Object.keys(meta).map((key) => '<button type="button" data-nav="' + key + '"' + (S.view === key ? ' aria-current="page"' : '') + '>' + ic(meta[key][2]) + '<span>' + meta[key][0] + '</span></button>').join('');
    $('#admin-crumb').textContent = meta[S.view][0];
  }

  function navigate(view) {
    if (!meta[view]) return;
    S.view = view;
    S.list = { q: '', filter: 'all', role: 'all', page: 1, size: 20, data: null, loading: false, error: null };
    S.events = { items: [], done: false, loading: false, error: null };
    location.hash = '#' + view;
    if (matchMedia('(max-width:767px)').matches) {
      $('#admin-sidebar').dataset.open = 'false';
      $('#admin-menu-toggle').setAttribute('aria-expanded', 'false');
    }
    loadView().then(() => $('#admin-main').focus({ preventScroll: true }));
    window.scrollTo(0, 0);
  }

  // ---------- 视图骨架 ----------
  function heading() {
    const [title, sub] = meta[S.view];
    return '<section class="admin-heading"><div><h1 class="h1">' + esc(title) + '</h1><p>' + esc(sub) + '</p></div>'
      + (S.view === 'overview' ? '<time datetime="' + today() + '">' + esc(new Intl.DateTimeFormat('zh-CN', { dateStyle: 'full' }).format(new Date())) + '</time>' : '') + '</section>';
  }

  function notice() {
    if (!S.conn || S.conn.mode !== 'demo') return '';
    return '<div class="admin-notice" role="note">' + ic('info') + '<span>本地演示：' + (['users', 'trips', 'destinations', 'overview'].includes(S.view)
      ? '数据保存在当前浏览器，修改只影响本机。' : '离线演示不支持接入设置与操作记录。') + '</span></div>';
  }

  function loadingBox(text) {
    return '<section class="admin-panel"><div class="admin-empty" role="status"><p>' + esc(text || '正在加载…') + '</p></div></section>';
  }

  function errorBox(message, retry) {
    return '<section class="admin-panel"><div class="admin-empty" role="alert">' + ic('info')
      + '<h3>加载失败</h3><p>' + esc(message || '请求没有成功，请重试。') + '</p>'
      + (retry ? '<button type="button" class="btn btn-quiet" data-action="reload">重试</button>' : '') + '</div></section>';
  }

  function renderMain() {
    const el = $('#admin-main');
    el.innerHTML = heading() + notice() + (S.body || loadingBox());
  }

  async function loadView() {
    const seq = ++S.seq;
    S.body = loadingBox();
    renderMain();
    document.title = meta[S.view][0] + ' · 行程有谱管理后台';
    try {
      if (S.view === 'overview') await loadOverview(seq);
      else if (S.view === 'settings') await loadSettings(seq);
      else if (S.view === 'events') await loadEvents(seq, false);
      else await loadList(seq);
    } catch (e) {
      if (seq !== S.seq) return;
      S.body = errorBox(e.message, true);
      renderMain();
    }
  }

  // ---------- 概览 ----------
  async function loadOverview(seq) {
    const data = await TW.admin.overview();
    if (seq !== S.seq) return;
    S.overview = data;
    S.body = overviewHTML(data);
    renderMain();
  }

  function metric(title, value, caption, view) {
    return '<button type="button" class="admin-metric" data-nav="' + view + '"><span>' + esc(title) + '</span><strong>' + esc(value) + '</strong><span>' + esc(caption) + '</span></button>';
  }

  function distribution(rows) {
    if (!rows || !rows.length) return '<div class="admin-empty"><h3>暂无行程数据</h3><p>添加行程后会显示目的地分布。</p></div>';
    const top = rows.slice(0, 5);
    const max = Math.max(...top.map((r) => r.count)) || 1;
    const height = top.length * 48 + 48;
    const ticks = [...new Set([0, Math.ceil(max / 2), max])];
    return '<div class="admin-panel-body"><svg class="admin-chart" viewBox="0 0 640 ' + height + '" role="img" aria-labelledby="distribution-title distribution-desc">'
      + '<title id="distribution-title">行程目的地分布</title><desc id="distribution-desc">' + esc(top.map((r) => r.destination + ' ' + r.count + ' 段行程').join('，')) + '</desc>'
      + ticks.map((tick) => '<line class="chart-grid" x1="' + (160 + tick / max * 400) + '" y1="8" x2="' + (160 + tick / max * 400) + '" y2="' + (height - 32) + '"/><text x="' + (160 + tick / max * 400) + '" y="' + (height - 8) + '" text-anchor="middle">' + tick + '</text>').join('')
      + top.map((r, index) => {
        const y = index * 48 + 32;
        const name = String(r.destination || '未填写');
        return '<text x="144" y="' + y + '" text-anchor="end"><title>' + esc(name) + '</title>' + esc(name.length > 9 ? name.slice(0, 8) + '…' : name) + '</text>'
          + '<rect class="chart-bar" x="160" y="' + (y - 16) + '" width="' + (r.count / max * 400) + '" height="24" rx="2"/>'
          + '<text class="chart-count" x="' + (176 + r.count / max * 400) + '" y="' + y + '">' + r.count + '</text>';
      }).join('') + '</svg><p class="small muted">按行程数量统计 · 最多显示前 5 个目的地</p></div>';
  }

  const tripStatus = (trip) => (String(trip.endDate).slice(0, 10) < today() ? 'past'
    : String(trip.startDate).slice(0, 10) > today() ? 'upcoming' : 'ongoing');
  const badges = {
    past: ['已结束', 'muted'], ongoing: ['进行中', 'ok'], upcoming: ['待出发', 'warn'],
    active: ['正常', 'ok'], disabled: ['已停用', 'muted'], published: ['已发布', 'ok'], draft: ['草稿', 'muted'],
    admin: ['管理员', 'ok'], user: ['普通用户', 'muted'],
  };
  function badge(key) {
    const b = badges[key] || [String(key), 'muted'];
    return '<span class="badge admin-state-' + b[1] + '">' + b[0] + '</span>';
  }

  function eventLine(event) {
    return '<div class="admin-event"><p>' + esc(eventLabel(event)) + '</p><time datetime="' + esc(event.at) + '">' + esc(dt(event.at)) + '</time></div>';
  }

  const ACTIONS = {
    'user.create': '新增用户', 'user.update': '修改用户', 'user.disable': '停用用户', 'user.delete': '删除用户',
    'trip.create': '新建行程', 'trip.update': '修改行程', 'trip.delete': '删除行程',
    'destination.create': '新增目的地', 'destination.update': '修改目的地', 'destination.delete': '删除目的地',
    'settings.login_methods': '修改登录方式', 'settings.sso': '修改 SSO 设置', 'auth.sso_login': 'SSO 登录',
    'settings.ai': '修改 AI 设置', 'settings.huawei': '修改华为账号设置', 'settings.access': '修改跨域与连接',
    'settings.sessions': '修改登录会话', 'user.bootstrap_admin': '初始化管理员',
  };
  function actionName(action) {
    return Object.prototype.hasOwnProperty.call(ACTIONS, action) ? ACTIONS[action] : String(action || '未知操作');
  }
  function eventLabel(event) {
    const target = event && event.target ? event.target.label || event.target.id || '' : '';
    return actionName(event && event.action) + (target ? '：' + target : '') + (event && event.detail ? '（' + event.detail + '）' : '');
  }

  function overviewHTML(data) {
    const counts = data.counts || {};
    const attention = data.attention || {};
    const recent = data.recentTrips || [];
    const recentHTML = recent.length
      ? '<table class="admin-table"><thead><tr><th>行程</th><th>日期</th><th>状态</th></tr></thead><tbody>'
        + recent.map((t) => '<tr><td data-label="行程"><button type="button" class="admin-record-title" data-action="details" data-kind="trips" data-id="' + esc(t.id) + '"><span class="od-clamp-2">' + esc(t.title) + '</span></button><span class="admin-record-sub">' + esc(t.destination) + ' · ' + esc((t.owner && t.owner.nickname) || '未知用户') + '</span></td>'
          + '<td data-label="日期"><span class="admin-date-range"><span>' + esc(String(t.startDate).slice(0, 10)) + '</span><span>至 ' + esc(String(t.endDate).slice(0, 10)) + '</span></span></td>'
          + '<td data-label="状态">' + badge(tripStatus(t)) + '</td></tr>').join('') + '</tbody></table>'
      : '<div class="admin-empty"><h3>暂无行程</h3><p>前往行程管理新建第一段行程。</p></div>';
    const row = (label, value, view) => '<div class="admin-status-row"><span class="od-field"><strong>' + esc(label) + '</strong><small>' + esc(value) + '</small></span><button type="button" class="link-btn" data-nav="' + view + '">查看' + ic('arrow') + '</button></div>';
    const warn = (attention.ssoEnabled && !attention.ssoConfigured) || attention.passwordLogin === false;
    const events = (data.events || []).length ? data.events.map(eventLine).join('') : '<p class="small muted">暂无管理操作。修改数据后会记录在这里。</p>';
    return '<section class="admin-metrics" aria-label="数据概览">'
      + metric('用户', counts.users || 0, (counts.activeUsers || 0) + ' 个正常账号', 'users')
      + metric('行程', counts.trips || 0, (counts.upcomingTrips || 0) + ' 段待出发', 'trips')
      + metric('在途行程', counts.ongoingTrips || 0, '按出发和返回日期统计', 'trips')
      + metric('已发布目的地', counts.publishedDestinations || 0, (counts.draftDestinations || 0) + ' 个草稿', 'destinations')
      + '</section><div class="admin-overview"><div class="admin-column">'
      + '<section class="admin-panel"><header class="admin-panel-head"><h2>最近更新的行程</h2><button class="link-btn" type="button" data-nav="trips">全部行程' + ic('arrow') + '</button></header>' + recentHTML + '</section>'
      + '<section class="admin-panel"><header class="admin-panel-head"><h2>行程目的地分布</h2></header>' + distribution(data.destinationDistribution) + '</section>'
      + '</div><div class="admin-column">'
      + '<section class="admin-panel"><header class="admin-panel-head"><h2>需要关注</h2></header><div class="admin-panel-body admin-status-list">'
      + row('目的地草稿', (counts.draftDestinations || 0) + ' 个待发布', 'destinations')
      + row('停用账号', (counts.disabledUsers || 0) + ' 个账号', 'users')
      + '</div>' + (warn ? '<div class="admin-panel-body admin-panel-warn" role="note">' + ic('info') + '<span>SSO 已开启但配置不完整，或账号密码登录已关闭，请到接入设置确认至少一种可用登录方式。</span></div>' : '') + '</section>'
      + '<section class="admin-panel"><header class="admin-panel-head"><h2>最近操作</h2><button class="link-btn" type="button" data-nav="events">全部记录' + ic('arrow') + '</button></header><div class="admin-panel-body">' + events + '</div></section>'
      + '</div></div>';
  }

  // ---------- 列表：搜索 / 筛选 / 分页 ----------
  const FILTERS = {
    users: [['all', '全部状态'], ['active', '正常'], ['disabled', '已停用']],
    trips: [['all', '全部状态'], ['upcoming', '待出发'], ['ongoing', '进行中'], ['past', '已结束']],
    destinations: [['all', '全部状态'], ['published', '已发布'], ['draft', '草稿']],
  };
  const SEARCH_HINT = { users: '昵称或账号', trips: '行程、目的地或用户', destinations: '目的地、地区或标签' };
  const NEW_LABEL = { users: '添加用户', trips: '新建行程', destinations: '添加目的地' };

  function query() {
    const q = {};
    if (S.list.q.trim()) q.q = S.list.q.trim();
    if (S.view === 'users' && S.list.filter !== 'all') q.status = S.list.filter;
    if (S.view === 'trips' && S.list.filter !== 'all') q.status = S.list.filter;
    if (S.view === 'users' && S.list.role && S.list.role !== 'all') q.role = S.list.role;
    if (S.view === 'destinations' && S.list.filter !== 'all') q.published = S.list.filter === 'published' ? 'true' : 'false';
    q.page = S.list.page;
    q.pageSize = S.list.size;
    return q;
  }

  async function loadList(seq) {
    const taken = seq || ++S.seq;
    S.list.loading = true;
    S.list.error = null;
    let data;
    try {
      data = await TW.admin[S.view === 'users' ? 'users' : S.view === 'trips' ? 'trips' : 'destinations'].list(query());
    } catch (e) {
      if (taken !== S.seq) return;
      S.list.loading = false;
      S.list.error = e.message || '加载失败';
      S.body = errorBox(S.list.error, true);
      renderMain();
      return;
    }
    if (taken !== S.seq) return;
    S.list.data = data;
    S.list.loading = false;
    S.body = listHTML();
    renderMain();
    writeHash(S.view, S.list.page);
  }

  /** 列表状态写进 hash，刷新或把链接发给同伴可以回到同一筛选与页码。 */
  function writeHash(view, page) {
    const params = new URLSearchParams();
    if (S.list.q.trim()) params.set('q', S.list.q.trim());
    if (S.list.filter && S.list.filter !== 'all') params.set('filter', S.list.filter);
    if (view === 'users' && S.list.role && S.list.role !== 'all') params.set('role', S.list.role);
    if (page > 1) params.set('page', String(page));
    const text = params.toString();
    const hash = '#' + view + (text ? '?' + text : '');
    if (location.hash === hash) return;
    try { history.replaceState(null, '', location.pathname + location.search + hash); } catch (e) { /* 旧浏览器忽略 */ }
  }

  function readHash() {
    const [view, search] = location.hash.slice(1).split('?');
    if (!meta[view]) return null;
    return { view, params: new URLSearchParams(search || '') };
  }

  function applyHash(view, params) {
    S.view = view;
    S.list = {
      q: params.get('q') || '', filter: params.get('filter') || 'all', role: params.get('role') || 'all',
      page: Math.max(1, Number(params.get('page')) || 1), size: 20, data: null, loading: false, error: null,
    };
  }

  function listHTML() {
    const opts = FILTERS[S.view] || [['all', '全部状态']];
    return '<section class="admin-panel"><div class="admin-filters">'
      + '<label class="field" for="admin-search"><span class="label">搜索</span><input class="input" id="admin-search" type="search" placeholder="' + esc(SEARCH_HINT[S.view] || '') + '" value="' + esc(S.list.q) + '"></label>'
      + '<label class="field" for="admin-filter"><span class="label">状态</span><select class="select" id="admin-filter">' + opts.map((o) => '<option value="' + o[0] + '"' + (S.list.filter === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join('') + '</select></label>'
      + (S.view === 'users' ? '<label class="field" for="admin-role"><span class="label">角色</span><select class="select" id="admin-role">' + [['all', '全部角色'], ['admin', '管理员'], ['user', '普通用户']].map((o) => '<option value="' + o[0] + '"' + (S.list.role === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></label>' : '')
      + '<button type="button" class="btn btn-quiet" data-action="clear-filters">清除筛选</button>'
      + '<button type="button" class="btn btn-primary" data-action="new" data-kind="' + S.view + '">' + ic('plus') + '<span>' + esc(NEW_LABEL[S.view] || '新增') + '</span></button>'
      + '</div><div id="admin-records" aria-live="polite">' + recordsHTML() + '</div></section>';
  }

  function recordActions(item) {
    return '<div class="admin-row-actions">' + [['details', '详情'], ['edit', '编辑'], ['remove', '删除']].map((a) => '<button type="button" class="link-btn' + (a[0] === 'remove' ? ' danger' : '') + '" data-action="' + a[0] + '" data-kind="' + S.view + '" data-id="' + esc(item.id) + '">' + a[1] + '</button>').join('') + '</div>';
  }

  function recordsHTML() {
    const data = S.list.data || { items: [], total: 0 };
    const items = data.items || [];
    const pages = Math.max(1, Math.ceil((data.total || 0) / S.list.size));
    const cell = (label, text) => '<td data-label="' + esc(label) + '">' + text + '</td>';
    const filtered = S.list.q || S.list.filter !== 'all' || (S.list.role && S.list.role !== 'all');
    const headers = S.view === 'users' ? ['用户', '角色', '行程', '最近登录', '状态', '操作']
      : S.view === 'trips' ? ['行程', '日期', '归属', '预算', '状态', '操作']
        : ['目的地', '地区', '推荐天数', '状态', '操作'];
    const content = items.length
      ? '<table class="admin-table"><caption class="sr-only">' + esc(meta[S.view][0]) + '</caption><colgroup>'
        + (S.view === 'users' ? '<col style="width:26%"><col style="width:10%"><col style="width:8%"><col style="width:16%"><col style="width:10%"><col style="width:30%">'
          : S.view === 'trips' ? '<col style="width:24%"><col style="width:14%"><col style="width:14%"><col style="width:10%"><col style="width:10%"><col style="width:28%">'
            : '<col style="width:30%"><col style="width:20%"><col style="width:12%"><col style="width:10%"><col style="width:28%">') + '</colgroup>'
        + '<thead><tr>' + headers.map((h) => '<th scope="col">' + esc(h) + '</th>').join('') + '</tr></thead><tbody>'
        + items.map(recordRow).join('') + '</tbody></table>'
      : '<div class="admin-empty"><h3>' + (filtered ? '没有匹配的记录' : '还没有记录') + '</h3><p>' + (filtered ? '调整关键词或清除筛选后再试。' : '使用右侧的添加按钮开始。') + '</p></div>';
    return content + '<div class="admin-list-footer"><span>共 ' + esc(data.total || 0) + ' 条记录' + (items.length ? '，第 ' + S.list.page + ' / ' + pages + ' 页' : '') + '</span><div class="admin-pages">'
      + '<button type="button" class="btn btn-ghost" data-action="page" data-page="' + (S.list.page - 1) + '"' + (S.list.page <= 1 ? ' disabled' : '') + '>上一页</button>'
      + '<span>' + S.list.page + ' / ' + pages + '</span>'
      + '<button type="button" class="btn btn-ghost" data-action="page" data-page="' + (S.list.page + 1) + '"' + (S.list.page >= pages ? ' disabled' : '') + '>下一页</button></div></div>';
  }

  const SOURCE_LABEL = { local: '账号密码', huawei: '华为', sso: 'SSO' };
  const sourceText = (source) => SOURCE_LABEL[source] || source || '未知来源';

  function recordRow(item) {
    const cell = (label, text) => '<td data-label="' + esc(label) + '">' + text + '</td>';
    if (S.view === 'users') {
      return '<tr>' + cell('用户', '<button type="button" class="admin-record-title" data-action="details" data-kind="users" data-id="' + esc(item.id) + '"><span class="od-clamp-2">' + esc(item.nickname) + '</span></button><span class="admin-record-sub">' + esc(item.account) + ' · ' + esc(sourceText(item.source)) + '</span>')
        + cell('角色', badge(item.role === 'admin' ? 'admin' : 'user'))
        + cell('行程', esc(item.tripCount || 0) + ' 段')
        + cell('最近登录', '<span class="admin-nowrap">' + esc(item.lastLoginAt ? new Date(item.lastLoginAt).toLocaleDateString('zh-CN') : '从未登录') + '</span>')
        + cell('状态', badge(item.disabled ? 'disabled' : 'active'))
        + cell('操作', recordActions(item)) + '</tr>';
    }
    if (S.view === 'trips') {
      return '<tr>' + cell('行程', '<button type="button" class="admin-record-title" data-action="details" data-kind="trips" data-id="' + esc(item.id) + '"><span class="od-clamp-2">' + esc(item.title) + '</span></button><span class="admin-record-sub">' + esc(item.destination) + '</span>')
        + cell('日期', '<span class="admin-date-range"><span>' + esc(String(item.startDate).slice(0, 10)) + '</span><span>至 ' + esc(String(item.endDate).slice(0, 10)) + '</span></span>')
        + cell('归属', esc((item.owner && item.owner.nickname) || '未知用户'))
        + cell('预算', '<span class="admin-nowrap">' + esc(money(item.budget)) + '</span>')
        + cell('状态', badge(tripStatus(item)))
        + cell('操作', recordActions(item)) + '</tr>';
    }
    return '<tr>' + cell('目的地', '<button type="button" class="admin-record-title" data-action="details" data-kind="destinations" data-id="' + esc(item.id) + '"><span class="od-clamp-2">' + esc(item.name) + '</span></button><span class="admin-record-sub">' + esc((item.tags || []).join('、')) + '</span>')
      + cell('地区', esc(item.region))
      + cell('推荐天数', esc(item.suggestedDays) + ' 天')
      + cell('状态', badge(item.published === false ? 'draft' : 'published'))
      + cell('操作', recordActions(item)) + '</tr>';
  }

  // ---------- 弹窗 ----------
  function head(title, subtitle) {
    return '<div class="dlg-head"><div class="od-fill"><h2 id="admin-dialog-title">' + esc(title) + '</h2>' + (subtitle ? '<p>' + esc(subtitle) + '</p>' : '') + '</div>'
      + '<button type="button" class="icon-btn" data-action="close-dialog" aria-label="关闭">' + ic('close') + '</button></div>';
  }

  function showDialog(title, body, footer, subtitle) {
    const d = $('#admin-dialog');
    if (!d.open) {
      const active = document.activeElement;
      S.returnTo = active ? { element: active, action: active.dataset && active.dataset.action, kind: active.dataset && active.dataset.kind, id: active.dataset && active.dataset.id } : null;
    }
    d.innerHTML = head(title, subtitle) + '<div class="dlg-body">' + body + '</div><div class="dlg-foot">' + footer + '</div>';
    if (!d.open) d.showModal();
    requestAnimationFrame(() => {
      const first = $('.dlg-body input, .dlg-body select, .dlg-body textarea, .dlg-foot .btn-primary', d);
      if (first) first.focus();
    });
  }

  function closeDialog() {
    const d = $('#admin-dialog');
    if (d.open) d.close();
  }

  const cancelButton = '<button type="button" class="btn btn-quiet" data-action="close-dialog">取消</button>';

  function field(id, label, value, opts) {
    const o = opts || {};
    const described = (o.hint ? id + '-hint ' : '') + id + '-error';
    const attrs = ' id="' + id + '" aria-describedby="' + described + '"' + (o.optional ? '' : ' required') + (o.attrs ? ' ' + o.attrs : '');
    const control = o.options
      ? '<select class="select"' + attrs + '>' + o.options.map((x) => '<option value="' + esc(x.value) + '"' + (String(value) === String(x.value) ? ' selected' : '') + '>' + esc(x.label) + '</option>').join('') + '</select>'
      : o.textarea ? '<textarea class="textarea" rows="' + (o.rows || 3) + '"' + attrs + '>' + esc(value) + '</textarea>'
        : '<input class="input" type="' + (o.type || 'text') + '" value="' + esc(value == null ? '' : value) + '"' + attrs + '>';
    return '<div class="field"><label for="' + id + '">' + esc(label) + (o.optional ? ' <span class="muted">（选填）</span>' : ' <span aria-hidden="true">*</span>') + '</label>'
      + control + (o.hint ? '<p class="hint" id="' + id + '-hint">' + esc(o.hint) + '</p>' : '') + '<p class="err" id="' + id + '-error" hidden></p></div>';
  }

  function check(id, label, help, value) {
    return '<label class="admin-check"><input type="checkbox" id="' + id + '"' + (value ? ' checked' : '') + '><span class="od-field"><strong>' + esc(label) + '</strong><small>' + esc(help) + '</small></span></label>';
  }

  function fieldError(id, message) {
    const el = $('#' + id);
    const feedback = $('#' + id + '-error');
    if (el) { if (message) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid'); }
    if (feedback) { feedback.textContent = message || ''; feedback.hidden = !message; }
  }

  function showErrors(errors, message) {
    $$('#admin-dialog [id$="-error"]').forEach((el) => {
      if (el.id === 'admin-form-error' || el.id === 'admin-remove-error') return;
      fieldError(el.id.replace(/-error$/, ''), '');
    });
    Object.keys(errors).forEach((id) => fieldError(id, errors[id]));
    const summary = $('#admin-form-error');
    if (!summary) return;
    summary.hidden = false;
    summary.innerHTML = '<strong>' + esc(message || '请修正以下内容') + '</strong>'
      + Object.entries(errors).map(([id, text]) => '<button type="button" class="link-btn" data-action="focus-field" data-target="' + id + '">' + esc(text) + '</button>').join('');
    const first = Object.keys(errors)[0];
    if (first && $('#' + first)) $('#' + first).focus();
  }

  const inputValue = (id) => { const el = $('#' + id); return el ? String(el.value).trim() : ''; };
  const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

  // ---------- 用户 ----------
  async function showUserDetails(id) {
    let user = null;
    try {
      const data = await TW.admin.users.list({ q: '', page: 1, pageSize: 100 });
      user = (data.items || []).find((item) => item.id === id) || null;
    } catch (e) { user = null; }
    if (!user) return toast('记录已不存在，请刷新列表', true);
    let trips = null;
    try { trips = (await TW.admin.trips.list({ userId: id, page: 1, pageSize: 50 })).items || []; } catch (e) { trips = null; }
    S.dialog = { mode: 'details', kind: 'users', id };
    const pair = (label, value) => '<li><small>' + esc(label) + '</small><span class="admin-detail-copy">' + esc(value == null || value === '' ? '未填写' : value) + '</span></li>';
    let body = '<ul class="admin-detail-list">' + pair('昵称', user.nickname) + pair('账号', user.account) + pair('来源', sourceText(user.source))
      + pair('角色', user.role === 'admin' ? '管理员' : '普通用户') + pair('状态', user.disabled ? '已停用' : '正常')
      + pair('最近登录', user.lastLoginAt ? dt(user.lastLoginAt) : '从未登录') + pair('创建时间', dt(user.createdAt)) + '</ul><h3 class="h3">关联行程</h3>';
    body += trips === null ? '<p class="small muted">暂时无法读取关联行程。</p>'
      : trips.length ? '<ul class="admin-detail-list">' + trips.map((t) => '<li><button type="button" class="admin-record-title" data-action="details" data-kind="trips" data-id="' + esc(t.id) + '">' + esc(t.title) + '</button><small>' + esc(t.destination) + ' · ' + esc(String(t.startDate).slice(0, 10)) + ' 至 ' + esc(String(t.endDate).slice(0, 10)) + '</small></li>').join('') + '</ul>'
        : '<p class="small muted">该用户还没有行程。</p>';
    showDialog('用户详情', body, '<button type="button" class="btn btn-quiet" data-action="close-dialog">关闭</button><button type="button" class="btn btn-primary" data-action="edit" data-kind="users" data-id="' + esc(id) + '">编辑用户</button>');
  }

  async function showUserEditor(id) {
    let user = {};
    if (id) {
      try {
        const data = await TW.admin.users.list({ q: '', page: 1, pageSize: 100 });
        user = (data.items || []).find((item) => item.id === id) || null;
      } catch (e) { user = null; }
      if (!user) return toast('记录已不存在，请刷新列表', true);
    }
    S.dialog = { mode: 'edit', kind: 'users', id: id || null };
    const local = !id || (user.source || 'local') === 'local';
    const fields = field('edit-nickname', '昵称', user.nickname, { attrs: 'maxlength="20" autocomplete="nickname"' })
      + field('edit-account', '账号', user.account, { optional: !local, attrs: 'maxlength="100" autocomplete="off"' + (local ? '' : ' disabled'), hint: local ? '使用手机号或邮箱；修改后原账号立即失效。' : '仅本地账号可以修改登录账号。' })
      + field('edit-role', '角色', user.role || 'user', { options: [{ value: 'user', label: '普通用户' }, { value: 'admin', label: '管理员' }] })
      + (id ? field('edit-password', '重置密码', '', { optional: true, type: 'password', attrs: 'minlength="6" autocomplete="new-password"', hint: '留空表示不修改；填写后该用户现有登录会话会失效。' })
        : field('edit-password', '初始密码', '', { type: 'password', attrs: 'minlength="6" autocomplete="new-password"', hint: '至少 6 位。' }))
      + check('edit-disabled', '停用账号', '停用后不能登录，现有登录会话也会失效。', user.disabled);
    showDialog((id ? '编辑用户' : '添加用户'), '<div id="admin-form-error" class="alert alert-bad admin-error-summary" role="alert" hidden></div>' + fields,
      cancelButton + '<button type="button" class="btn btn-primary" data-action="save-user">保存</button>', id ? '修改账号、角色或状态' : '创建后即可登录');
  }

  function collectUser() {
    const d = S.dialog;
    const value = { nickname: inputValue('edit-nickname'), account: inputValue('edit-account'), role: inputValue('edit-role'), disabled: $('#edit-disabled').checked };
    const password = inputValue('edit-password');
    if (password) value.password = password;
    const errors = {};
    if (!value.nickname) errors['edit-nickname'] = '请填写昵称';
    else if (value.nickname.length > 20) errors['edit-nickname'] = '昵称不能超过 20 个字';
    const accountEl = $('#edit-account');
    if (accountEl && !accountEl.disabled) {
      if (!value.account) errors['edit-account'] = '请填写账号';
      else if (!/^1[3-9]\d{9}$/.test(value.account) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.account)) errors['edit-account'] = '请输入有效的手机号或邮箱';
    } else delete value.account;
    if (!d.id && !password) errors['edit-password'] = '请填写初始密码';
    if (password && password.length < 6) errors['edit-password'] = '密码至少 6 位';
    return { value, errors };
  }

  async function saveUser() {
    if (S.saving || !S.dialog) return;
    const form = collectUser();
    if (Object.keys(form.errors).length) return showErrors(form.errors);
    S.saving = true;
    const button = $('[data-action="save-user"]');
    if (button) { button.disabled = true; button.textContent = '正在保存…'; }
    try {
      if (S.dialog.id) await TW.admin.users.update(S.dialog.id, form.value);
      else await TW.admin.users.create(form.value);
      closeDialog();
      toast('已保存');
      await loadList();
    } catch (e) {
      showErrors({}, e.message || '保存失败，请重试');
    } finally {
      S.saving = false;
      const again = $('[data-action="save-user"]');
      if (again) { again.disabled = false; again.textContent = '保存'; }
    }
  }

  const REMOVE_COPY = {
    users: () => '该用户的全部行程、收藏与登录会话会一并删除。',
    trips: () => '行程中的安排、待办、预订、花费与日记会一并删除。',
    destinations: () => '目的地会从目录和用户收藏中移除，已创建的行程保留。',
  };

  function confirmRemove(kind, id, name) {
    S.dialog = { mode: 'remove', kind, id };
    showDialog('确认删除', '<p class="admin-detail-copy">删除“' + esc(name) + '”？</p><p class="small muted">' + esc((REMOVE_COPY[kind] || (() => ''))(name)) + ' 此操作无法撤销。</p><p class="err" role="alert" id="admin-remove-error" hidden></p>',
      cancelButton + '<button type="button" class="btn btn-danger" data-action="confirm-remove">确认删除</button>');
  }

  async function removeRecord() {
    const d = S.dialog;
    if (!d || d.mode !== 'remove') return;
    const button = $('[data-action="confirm-remove"]');
    if (button) { button.disabled = true; button.textContent = '正在删除…'; }
    try {
      await TW.admin[d.kind].remove(d.id);
      closeDialog();
      toast('已删除');
      await loadList();
    } catch (e) {
      const el = $('#admin-remove-error');
      if (el) { el.textContent = e.message || '删除失败，请重试'; el.hidden = false; }
      else toast(e.message || '删除失败', true);
    } finally {
      const again = $('[data-action="confirm-remove"]');
      if (again) { again.disabled = false; again.textContent = '确认删除'; }
    }
  }

  // ---------- 行程 ----------
  async function showTripDetails(id) {
    let trip = null;
    try { trip = (await TW.admin.trips.get(id)).trip; } catch (e) { trip = null; }
    if (!trip) return toast('记录已不存在，请刷新列表', true);
    S.dialog = { mode: 'details', kind: 'trips', id };
    const pair = (label, value) => '<li><small>' + esc(label) + '</small><span class="admin-detail-copy">' + esc(value == null || value === '' ? '未填写' : value) + '</span></li>';
    const counts = trip.counts || {};
    let body = '<ul class="admin-detail-list">' + pair('行程', trip.title) + pair('目的地', trip.destination)
      + pair('归属用户', (trip.owner && (trip.owner.nickname + ' · ' + trip.owner.account)) || '未知用户')
      + pair('出行日期', String(trip.startDate).slice(0, 10) + ' 至 ' + String(trip.endDate).slice(0, 10))
      + pair('预算', money(trip.budget)) + pair('备注', trip.note) + '</ul>';
    body += '<h3 class="h3">每日安排</h3>';
    const activities = (trip.activities || []).slice().sort((a, b) => (a.dayIndex || 0) - (b.dayIndex || 0) || String(a.time || '').localeCompare(String(b.time || '')));
    if (!activities.length) body += '<p class="small muted">尚未添加安排。</p>';
    else {
      const days = new Map();
      for (const item of activities) {
        const key = item.dayIndex || 0;
        if (!days.has(key)) days.set(key, []);
        days.get(key).push(item);
      }
      body += [...days.entries()].map(([day, rows]) => '<h4 class="admin-day-head">第 ' + (day + 1) + ' 天</h4><ul class="admin-detail-list">' + rows.map((a) => '<li><small>' + esc([a.date, a.time].filter(Boolean).join(' · ') || '未定时间') + (a.done ? ' · 已完成' : '') + '</small><span>' + esc(a.title) + '</span>' + (a.note ? '<span class="admin-detail-copy">' + esc(a.note) + '</span>' : '') + '</li>').join('') + '</ul>').join('');
    }
    body += '<h3 class="h3">关联内容</h3><ul class="admin-detail-list">'
      + pair('行程子项', '安排 ' + (counts.activities || 0) + ' · 待办 ' + (counts.todos || 0) + ' · 行李 ' + (counts.packing || 0) + ' · 花费 ' + (counts.expenses || 0) + ' · 预订 ' + (counts.bookings || 0) + ' · 日记 ' + (counts.journal || 0) + ' · 成员 ' + (counts.members || 0))
      + '</ul>';
    showDialog('行程详情', body, '<button type="button" class="btn btn-quiet" data-action="close-dialog">关闭</button><button type="button" class="btn btn-primary" data-action="edit" data-kind="trips" data-id="' + esc(id) + '">编辑行程</button>');
  }

  async function userChoices(selected) {
    const data = await TW.admin.users.list({ page: 1, pageSize: 100 });
    const options = (data.items || []).map((user) => ({ value: user.id, label: user.nickname + ' · ' + user.account + (user.disabled ? '（已停用）' : '') }));
    if (selected && !options.some((option) => option.value === selected)) options.unshift({ value: selected, label: '当前归属（不在前 100 个账号中）' });
    return options;
  }

  async function showTripEditor(id) {
    let trip = {};
    if (id) {
      try { trip = (await TW.admin.trips.get(id)).trip; } catch (e) { trip = null; }
      if (!trip) return toast('记录已不存在，请刷新列表', true);
    }
    let owners = [];
    try { owners = await userChoices(trip.owner && trip.owner.id); } catch (e) { owners = []; }
    if (!owners.length) return toast('请先在用户管理中创建至少一个账号', true);
    S.dialog = { mode: 'edit', kind: 'trips', id: id || null };
    S.dialog.userIds = owners.map((option) => option.value);
    const fields = field('edit-title', '行程名称', trip.title, { attrs: 'maxlength="100"' })
      + field('edit-user', '归属用户', (trip.owner && trip.owner.id) || owners[0].value, { options: owners, hint: '选择其他账号即把这段行程转移给该用户。' })
      + field('edit-destination', '目的地', trip.destination, { attrs: 'maxlength="80"' })
      + '<div class="form-grid">' + field('edit-start', '出发日期', String(trip.startDate || today()).slice(0, 10), { type: 'date' }) + field('edit-end', '返回日期', String(trip.endDate || today()).slice(0, 10), { type: 'date' }) + '</div>'
      + field('edit-budget', '预算（元）', trip.budget == null ? '' : trip.budget, { optional: true, type: 'number', attrs: 'min="0.01" step="0.01" inputmode="decimal"' })
      + field('edit-note', '行程备注', trip.note, { optional: true, textarea: true, attrs: 'maxlength="2000"' });
    showDialog((id ? '编辑行程' : '新建行程'), '<div id="admin-form-error" class="alert alert-bad admin-error-summary" role="alert" hidden></div>' + fields,
      cancelButton + '<button type="button" class="btn btn-primary" data-action="save-trip">保存</button>', id ? '可修改基础字段或转移归属' : '为指定用户创建一段新行程');
  }

  function collectTrip() {
    const value = {
      title: inputValue('edit-title'), userId: inputValue('edit-user'), destination: inputValue('edit-destination'),
      startDate: inputValue('edit-start'), endDate: inputValue('edit-end'), note: inputValue('edit-note'),
    };
    const budget = inputValue('edit-budget');
    value.budget = budget === '' ? null : Number(budget);
    const errors = {};
    if (!value.title) errors['edit-title'] = '请填写行程名称';
    else if (value.title.length > 100) errors['edit-title'] = '行程名称不能超过 100 个字';
    if (!value.destination) errors['edit-destination'] = '请填写目的地';
    if (!isDate(value.startDate)) errors['edit-start'] = '请选择有效的出发日期';
    if (!isDate(value.endDate)) errors['edit-end'] = '请选择有效的返回日期';
    else if (isDate(value.startDate) && value.endDate < value.startDate) errors['edit-end'] = '返回日期不能早于出发日期';
    if (!(S.dialog.userIds || []).includes(value.userId)) errors['edit-user'] = '请选择归属用户';
    if (value.budget !== null && (!Number.isFinite(value.budget) || value.budget <= 0)) errors['edit-budget'] = '预算需为大于 0 的数字';
    return { value, errors };
  }

  async function saveTrip() {
    if (S.saving || !S.dialog) return;
    const form = collectTrip();
    if (Object.keys(form.errors).length) return showErrors(form.errors);
    S.saving = true;
    const button = $('[data-action="save-trip"]');
    if (button) { button.disabled = true; button.textContent = '正在保存…'; }
    try {
      if (S.dialog.id) await TW.admin.trips.update(S.dialog.id, form.value);
      else await TW.admin.trips.create(form.value);
      closeDialog();
      toast('已保存');
      await loadList();
    } catch (e) {
      showErrors({}, e.message || '保存失败，请重试');
    } finally {
      S.saving = false;
      const again = $('[data-action="save-trip"]');
      if (again) { again.disabled = false; again.textContent = '保存'; }
    }
  }

  // ---------- 目的地 ----------
  async function findDestination(id) {
    const data = await TW.admin.destinations.list({ page: 1, pageSize: 100 });
    return (data.items || []).find((item) => item.id === id) || null;
  }

  async function showDestinationDetails(id) {
    let item = null;
    try { item = await findDestination(id); } catch (e) { item = null; }
    if (!item) return toast('记录已不存在，请刷新列表', true);
    S.dialog = { mode: 'details', kind: 'destinations', id };
    const pair = (label, value) => '<li><small>' + esc(label) + '</small><span class="admin-detail-copy">' + esc(value == null || value === '' ? '未填写' : value) + '</span></li>';
    let body = '<ul class="admin-detail-list">' + pair('目的地', item.name) + pair('所属地区', item.region)
      + pair('介绍', item.summary) + pair('最佳季节', item.bestSeason) + pair('建议天数', (item.suggestedDays == null ? '未填写' : item.suggestedDays + ' 天'))
      + pair('标签', (item.tags || []).join('、')) + pair('发布状态', item.published === false ? '草稿' : '已发布') + '</ul>';
    const highlights = item.highlights || [];
    body += '<h3 class="h3">推荐亮点</h3>' + (highlights.length ? '<ul class="admin-detail-list">' + highlights.map((h) => '<li><span>' + esc(h) + '</span></li>').join('') + '</ul>' : '<p class="small muted">尚未填写亮点。</p>');
    const plan = item.dailyPlan || [];
    body += '<h3 class="h3">每日安排</h3>' + (plan.length ? plan.map((day, index) => '<h4 class="admin-day-head">第 ' + (index + 1) + ' 天</h4><p class="admin-detail-copy">' + esc((day || []).join('；')) + '</p>').join('') : '<p class="small muted">尚未填写每日安排。</p>');
    showDialog('目的地详情', body, '<button type="button" class="btn btn-quiet" data-action="close-dialog">关闭</button><button type="button" class="btn btn-primary" data-action="edit" data-kind="destinations" data-id="' + esc(id) + '">编辑目的地</button>');
  }

  async function showDestinationEditor(id) {
    let item = {};
    if (id) {
      try { item = await findDestination(id); } catch (e) { item = null; }
      if (!item) return toast('记录已不存在，请刷新列表', true);
    }
    S.dialog = { mode: 'edit', kind: 'destinations', id: id || null };
    const fields = (id ? '' : '<div class="form-grid">' + field('edit-id', '目的地 id', '', { optional: true, attrs: 'maxlength="40" placeholder="例如 kyoto"', hint: '2–40 位小写字母、数字或连字符，留空由服务端生成。' }) + '</div>')
      + '<div class="form-grid">' + field('edit-name', '目的地名称', item.name, { attrs: 'maxlength="40"' }) + field('edit-region', '所属地区', item.region, { attrs: 'maxlength="80"' }) + '</div>'
      + field('edit-summary', '目的地介绍', item.summary, { textarea: true, attrs: 'maxlength="1000"' })
      + '<div class="form-grid">' + field('edit-season', '最佳季节', item.bestSeason, { optional: true, attrs: 'maxlength="100"' }) + field('edit-days', '建议天数', item.suggestedDays || 3, { type: 'number', attrs: 'min="1" max="14" step="1"' }) + '</div>'
      + field('edit-tags', '标签', (item.tags || []).join('、'), { optional: true, attrs: 'maxlength="120"', hint: '用顿号或中英文逗号分隔，最多 8 个。' })
      + field('edit-highlights', '推荐亮点', (item.highlights || []).join('\n'), { optional: true, textarea: true, rows: 4, hint: '每行一条。' })
      + field('edit-plan', '每日安排', (item.dailyPlan || []).map((day) => (day || []).join('；')).join('\n'), { optional: true, textarea: true, rows: 5, hint: '每行一天，同一天的活动用“；”分隔。' })
      + check('edit-published', '发布到目的地目录', '关闭时为草稿，前台目录与生成行程不展示。', id ? item.published !== false : false);
    showDialog((id ? '编辑目的地' : '添加目的地'), '<div id="admin-form-error" class="alert alert-bad admin-error-summary" role="alert" hidden></div>' + fields,
      cancelButton + '<button type="button" class="btn btn-primary" data-action="save-destination">保存</button>', id ? '修改介绍、标签与发布状态' : '新建默认保存为草稿');
  }

  const splitTags = (text) => text.split(/[、,，]/).map((v) => v.trim()).filter(Boolean);
  const lines = (text) => text.split(/\r?\n/).map((v) => v.trim()).filter(Boolean);

  function collectDestination() {
    const value = {
      name: inputValue('edit-name'), region: inputValue('edit-region'), summary: inputValue('edit-summary'),
      bestSeason: inputValue('edit-season'), suggestedDays: Number(inputValue('edit-days')),
      tags: splitTags(inputValue('edit-tags')),
      highlights: lines(inputValue('edit-highlights')),
      dailyPlan: lines(inputValue('edit-plan')).map((day) => day.split(/[；;]/).map((v) => v.trim()).filter(Boolean)),
      published: $('#edit-published').checked,
    };
    if (!S.dialog.id) {
      const custom = inputValue('edit-id');
      if (custom) value.id = custom;
    }
    const errors = {};
    if (value.id && !/^[a-z0-9-]{2,40}$/.test(value.id)) errors['edit-id'] = '目的地 id 需为 2–40 位小写字母、数字或连字符';
    if (!value.name) errors['edit-name'] = '请填写目的地名称';
    else if (value.name.length > 40) errors['edit-name'] = '名称不能超过 40 个字';
    if (!value.region) errors['edit-region'] = '请填写所属地区';
    if (!value.summary) errors['edit-summary'] = '请填写目的地介绍';
    if (!Number.isInteger(value.suggestedDays) || value.suggestedDays < 1 || value.suggestedDays > 14) errors['edit-days'] = '建议天数需为 1 至 14 的整数';
    if (value.tags.length > 8) errors['edit-tags'] = '最多填写 8 个标签';
    return { value, errors };
  }

  async function saveDestination() {
    if (S.saving || !S.dialog) return;
    const form = collectDestination();
    if (Object.keys(form.errors).length) return showErrors(form.errors);
    S.saving = true;
    const button = $('[data-action="save-destination"]');
    if (button) { button.disabled = true; button.textContent = '正在保存…'; }
    try {
      if (S.dialog.id) await TW.admin.destinations.update(S.dialog.id, form.value);
      else await TW.admin.destinations.create(form.value);
      closeDialog();
      toast(form.value.published ? '已保存并发布' : '已保存为草稿');
      await loadList();
    } catch (e) {
      const fieldMap = /名称|id|标签|亮点|天数|同一天/.test(e.message || '') ? 'edit-' + (/名称/.test(e.message) ? 'name' : /id/.test(e.message) ? 'id' : /标签/.test(e.message) ? 'tags' : /亮点/.test(e.message) ? 'highlights' : /同一天|dailyPlan/.test(e.message) ? 'plan' : 'days') : null;
      showErrors(fieldMap && $('#' + fieldMap) ? { [fieldMap]: e.message } : {}, e.message || '保存失败，请重试');
    } finally {
      S.saving = false;
      const again = $('[data-action="save-destination"]');
      if (again) { again.disabled = false; again.textContent = '保存'; }
    }
  }

  async function loadSettings(seq) {
    const taken = seq || ++S.seq;
    S.body = loadingBox('正在读取接入设置…');
    renderMain();
    let data;
    try {
      data = await TW.admin.settings.get();
    } catch (e) {
      if (taken !== S.seq) return;
      S.body = e.code === 'demo_unsupported' ? demoUnsupported() : errorBox(e.message, true);
      renderMain();
      return;
    }
    if (taken !== S.seq) return;
    S.settings = data;
    S.loginDraft = {
      password: data.loginMethods.password === true,
      register: data.loginMethods.register === true,
      huawei: data.loginMethods.huawei === true,
    };
    S.ssoDraft = ssoDraftFrom(data.sso || {});
    S.aiDraft = aiDraftFrom(data.ai || {});
    S.huaweiDraft = huaweiDraftFrom(data.huawei || {});
    S.accessDraft = accessDraftFrom(data.access || {});
    S.sessionsDraft = sessionsDraftFrom(data.sessions || {});
    S.otaDraft = otaDraftFrom(data.ota || {});
    S.ssoTest = null;
    S.ssoError = null;
    S.aiTest = null;
    S.aiError = null;
    S.huaweiError = null;
    S.accessError = null;
    S.sessionsError = null;
    S.otaTest = null;
    S.otaError = null;
    S.loginError = null;
    S.ssoAdmins = { loading: true };
    S.body = settingsHTML();
    renderMain();
    readSsoAdmins(taken);
  }

  const demoUnsupported = () => '<section class="admin-panel"><div class="admin-empty">' + ic('info')
    + '<h3>离线演示不支持接入设置</h3><p>登录方式、SSO、AI、华为账号、跨域与登录会话会直接改变服务行为，演示模式只读取本地数据。请连接真实服务后在设置中修改。</p>'
    + '<a class="btn btn-quiet" href="index.html">返回前台</a></div></section>';

  function ssoDraftFrom(sso) {
    return {
      enabled: sso.enabled === true, providerName: sso.providerName || '', issuer: sso.issuer || '', clientId: sso.clientId || '',
      clientSecret: '', clearSecret: false, secretSaved: sso.hasClientSecret === true,
      scope: sso.scope || 'openid profile email', autoCreateUsers: sso.autoCreateUsers === true,
      allowedEmailDomains: (sso.allowedEmailDomains || []).join('\n'),
      adminSubjects: (sso.adminSubjects || []).join('\n'), adminEmails: (sso.adminEmails || []).join('\n'),
      callbackUrl: sso.callbackUrl || '', customCallback: Boolean(sso.callbackUrl),
    };
  }

  function aiDraftFrom(ai) {
    return { baseUrl: ai.baseUrl || 'https://api.openai.com/v1', model: ai.model || '', timeoutMs: ai.timeoutMs == null ? 60000 : ai.timeoutMs,
      secretSaved: ai.hasApiKey === true, clearSecret: false };
  }

  function huaweiDraftFrom(huawei) {
    return { clientId: huawei.clientId || '', secretSaved: huawei.hasClientSecret === true, clearSecret: false,
      tokenUrl: huawei.tokenUrl || 'https://oauth-login.cloud.huawei.com/oauth2/v3/token',
      userInfoUrl: huawei.userInfoUrl || 'https://account.cloud.huawei.com/oauth2/v3/userinfo' };
  }

  function accessDraftFrom(access) {
    return {
      corsOrigins: (access.corsOrigins || []).join('\n'),
      webApiOrigins: (access.webApiOrigins || []).join('\n'),
      webImageOrigins: (access.webImageOrigins || []).join('\n'),
    };
  }

  function sessionsDraftFrom(sessions) {
    return { accessTokenTtl: sessions.accessTokenTtl == null ? 7200 : sessions.accessTokenTtl,
      refreshTokenTtl: sessions.refreshTokenTtl == null ? 2592000 : sessions.refreshTokenTtl };
  }

  function otaDraftFrom(ota) {
    return {
      ctripEnabled: ota.ctripEnabled === true,
      ctripAllianceId: ota.ctripAllianceId || '',
      ctripSiteId: ota.ctripSiteId || '',
      ctripRealtimePrice: ota.ctripRealtimePrice === true,
      ctripApiBaseUrl: ota.ctripApiBaseUrl || 'https://openservice.ctrip.com',
      ctripApiKeySaved: ota.hasCtripApiKey === true,
      ctripApiSecretSaved: ota.hasCtripApiSecret === true,
      clearCtripApiKey: false,
      clearCtripApiSecret: false,
      fliggyEnabled: ota.fliggyEnabled === true,
      fliggyAppKey: ota.fliggyAppKey || '',
      fliggyAdzoneId: ota.fliggyAdzoneId || '',
      fliggyApiBaseUrl: ota.fliggyApiBaseUrl || 'https://eco.taobao.com/router/rest',
      fliggyAppSecretSaved: ota.hasFliggyAppSecret === true,
      clearFliggyAppSecret: false,
      rail12306Enabled: ota.rail12306Enabled !== false,
      imageOrigins: (ota.imageOrigins || []).join('\n'),
      disclaimerText: ota.disclaimerText || '价格及房态以官方平台实时页面为准，本平台仅提供信息比价与官方跳转，不参与预订及资金结算。',
      disclaimerVersion: ota.disclaimerVersion || 'v1',
    };
  }

  const APP_SETTINGS = {
    ai: { title: 'AI 行程助手', method: 'updateAi', draft: aiDraftFrom,
      fields: { baseUrl: 'ai-base-url', model: 'ai-model', timeoutMs: 'ai-timeout', apiKey: 'ai-api-key' } },
    huawei: { title: '华为账号', method: 'updateHuawei', draft: huaweiDraftFrom,
      fields: { clientId: 'huawei-client-id', clientSecret: 'huawei-client-secret', tokenUrl: 'huawei-token-url', userInfoUrl: 'huawei-userinfo-url' } },
    access: { title: '跨域与连接', method: 'updateAccess', draft: accessDraftFrom,
      fields: { corsOrigins: 'access-cors-origins', webApiOrigins: 'access-web-api-origins', webImageOrigins: 'access-web-image-origins' } },
    sessions: { title: '登录会话', method: 'updateSessions', draft: sessionsDraftFrom,
      fields: { accessTokenTtl: 'sessions-access-ttl', refreshTokenTtl: 'sessions-refresh-ttl' } },
    ota: { title: 'OTA 渠道与比价', method: 'updateOta', draft: otaDraftFrom,
      fields: {
        ctripAllianceId: 'ota-ctrip-alliance-id',
        ctripSiteId: 'ota-ctrip-site-id',
        ctripApiBaseUrl: 'ota-ctrip-api-base-url',
        ctripApiKey: 'ota-ctrip-api-key',
        ctripApiSecret: 'ota-ctrip-api-secret',
        fliggyAppKey: 'ota-fliggy-app-key',
        fliggyAdzoneId: 'ota-fliggy-adzone-id',
        fliggyApiBaseUrl: 'ota-fliggy-api-base-url',
        fliggyAppSecret: 'ota-fliggy-app-secret',
        imageOrigins: 'ota-image-origins',
        disclaimerText: 'ota-disclaimer-text',
        disclaimerVersion: 'ota-disclaimer-version',
      } },
  };

  function secretField(id, label, saved, clearId, clear) {
    return field(id, label, '', { optional: true, type: 'password',
      attrs: 'autocomplete="new-password" placeholder="' + (saved ? '已保存，留空不修改' : '尚未设置') + '"',
      hint: '密钥不回显；留空保持已保存的值，填写新值则替换。' })
      + (saved ? check(clearId, '清除已保存的密钥', '留空并勾选时清除；填写新值则优先替换。', clear) : '');
  }

  function sessionHint(key, value) {
    const seconds = Number(value);
    const amount = Number.isFinite(seconds) && seconds > 0
      ? (key === 'accessTokenTtl' ? seconds / 3600 : seconds / 86400).toLocaleString('zh-CN', { maximumFractionDigits: 2 }) : '—';
    return key === 'accessTokenTtl'
      ? '单位秒，300–86400 秒；当前约 ' + amount + ' 小时。仅影响保存后新签发的令牌。'
      : '单位秒，3600–31536000 秒，且不得短于访问令牌；当前约 ' + amount + ' 天。已有令牌到期时间不变。';
  }

  function aiTestHTML() {
    const result = S.aiTest;
    if (!result) return '';
    return '<div class="alert ' + (result.ok ? 'alert-ok' : 'alert-bad') + '" role="status">' + ic('info') + '<span>'
      + (result.ok ? '连接成功' + (result.model ? '：' + esc(result.model) : '')
        : '连接失败：' + esc(ssoTestError(result))) + '</span></div>';
  }

  function otaTestHTML() {
    const result = S.otaTest;
    if (!result) return '';
    if (result.results && typeof result.results === 'object') {
      const summary = Object.entries(result.results).map(([ch, item]) => {
        const label = ch === 'ctrip' ? '携程' : ch === 'fliggy' ? '飞猪' : '12306';
        return label + '：' + (item.ok ? (item.message || '正常') : ssoTestError(item));
      }).join('；');
      return '<div class="alert ' + (result.ok ? 'alert-ok' : 'alert-bad') + '" role="status">' + ic('info') + '<span>'
        + esc(summary || (result.ok ? '渠道连通正常' : '渠道测试失败')) + '</span></div>';
    }
    return '<div class="alert ' + (result.ok ? 'alert-ok' : 'alert-bad') + '" role="status">' + ic('info') + '<span>'
      + (result.ok ? '渠道连通正常' : '测试失败：' + esc(ssoTestError(result))) + '</span></div>';
  }

  function appSettingsHTML(group) {
    const spec = APP_SETTINGS[group];
    const d = S[group + 'Draft'] || spec.draft((S.settings && S.settings[group]) || {});
    let fields = '';
    if (group === 'ai') {
      fields = field('ai-base-url', 'API 地址', d.baseUrl, { type: 'url', attrs: 'placeholder="https://api.openai.com/v1"', hint: 'OpenAI 兼容 API 的基础地址，支持 HTTP 或 HTTPS。' })
        + '<div class="form-grid">' + field('ai-model', '模型', d.model, { optional: true, attrs: 'maxlength="200" placeholder="例如 gpt-4o-mini"' })
        + field('ai-timeout', '请求超时（毫秒）', d.timeoutMs, { type: 'number', attrs: 'min="1000" max="120000" step="1"', hint: '1000–120000 毫秒，默认 60000 毫秒。' }) + '</div>'
        + secretField('ai-api-key', 'API Key', d.secretSaved, 'ai-clear-secret', d.clearSecret)
        + '<div id="ai-test-result">' + aiTestHTML() + '</div>';
    } else if (group === 'huawei') {
      fields = field('huawei-client-id', 'Client ID', d.clientId, { optional: true, attrs: 'autocomplete="off"', hint: '保存凭据后，还需在登录方式中开启华为账号登录。' })
        + secretField('huawei-client-secret', 'Client Secret', d.secretSaved, 'huawei-clear-secret', d.clearSecret)
        + '<details class="admin-details"><summary>高级地址</summary><div class="od-stack">'
        + field('huawei-token-url', '令牌地址', d.tokenUrl, { type: 'url', hint: '仅支持 HTTPS；通常保留华为默认地址。' })
        + field('huawei-userinfo-url', '用户信息地址', d.userInfoUrl, { type: 'url', hint: '仅支持 HTTPS；通常保留华为默认地址。' }) + '</div></details>';
    } else if (group === 'access') {
      fields = field('access-cors-origins', '允许访问 API 的前端来源（CORS）', d.corsOrigins, { optional: true, textarea: true, rows: 4,
        hint: '每行一个 HTTP(S) origin，例如 https://travel.example.com；最多 50 条，不含凭据、路径或通配符。留空允许所有来源（*）。' })
        + field('access-web-api-origins', '网页允许连接的 API 来源（CSP）', d.webApiOrigins, { optional: true, textarea: true, rows: 4,
          hint: '每行一个 HTTP(S) origin；最多 50 条，不含凭据、路径或通配符。留空只允许同源连接；保存后重新加载网页生效。跨域 API 还需独立允许前端来源。' })
        + field('access-web-image-origins', '网页允许加载的外部图片源（CSP img-src）', d.webImageOrigins, { optional: true, textarea: true, rows: 4,
          hint: '每行一个 HTTPS/HTTP origin，例如 https://dimg04.c-ctrip.com；最多 50 条，不含凭据、路径或通配符。留空仅允许同源图片；保存后刷新页面生效。' });
    } else if (group === 'sessions') {
      fields = '<div class="form-grid">' + field('sessions-access-ttl', '访问令牌有效期（秒）', d.accessTokenTtl,
        { type: 'number', attrs: 'min="300" max="86400" step="1"', hint: sessionHint('accessTokenTtl', d.accessTokenTtl) })
        + field('sessions-refresh-ttl', '刷新令牌有效期（秒）', d.refreshTokenTtl,
          { type: 'number', attrs: 'min="3600" max="31536000" step="1"', hint: sessionHint('refreshTokenTtl', d.refreshTokenTtl) }) + '</div>';
    } else if (group === 'ota') {
      fields = '<div class="admin-toggle-row">' + check('ota-ctrip-enabled', '启用携程分销联盟', '开启后参与酒店参考比价与携程 CPS 官方跳转。', d.ctripEnabled) + '</div>'
        + '<div class="form-grid">' + field('ota-ctrip-alliance-id', '携程 Alliance ID', d.ctripAllianceId, { optional: true, attrs: 'maxlength="100" autocomplete="off"' })
        + field('ota-ctrip-site-id', '携程 Site ID (SID)', d.ctripSiteId, { optional: true, attrs: 'maxlength="100" autocomplete="off"' }) + '</div>'
        + '<div class="admin-toggle-row">' + check('ota-ctrip-realtime', '启用携程实时参考价接口', '关闭或未配置密钥时自动降级为带归因参数的官方 CPS 跳转。', d.ctripRealtimePrice) + '</div>'
        + secretField('ota-ctrip-api-key', '携程 API Key', d.ctripApiKeySaved, 'ota-clear-ctrip-api-key', d.clearCtripApiKey)
        + secretField('ota-ctrip-api-secret', '携程 API Secret', d.ctripApiSecretSaved, 'ota-clear-ctrip-api-secret', d.clearCtripApiSecret)
        + '<div class="admin-toggle-row">' + check('ota-fliggy-enabled', '启用飞猪 / 淘宝联盟', '开启后通过淘宝联盟官方签名接口获取飞猪酒店参考信息与 CPS 链接。', d.fliggyEnabled) + '</div>'
        + '<div class="form-grid">' + field('ota-fliggy-app-key', '淘宝联盟 AppKey', d.fliggyAppKey, { optional: true, attrs: 'maxlength="100" autocomplete="off"' })
        + field('ota-fliggy-adzone-id', '淘宝联盟 AdzoneId', d.fliggyAdzoneId, { optional: true, attrs: 'maxlength="100" autocomplete="off"' }) + '</div>'
        + secretField('ota-fliggy-app-secret', '淘宝联盟 AppSecret', d.fliggyAppSecretSaved, 'ota-clear-fliggy-app-secret', d.clearFliggyAppSecret)
        + '<div class="admin-toggle-row">' + check('ota-rail-enabled', '启用 12306 官方中性跳转', '仅提供官方 H5/App 中性跳转链接，零抓取、非代购。', d.rail12306Enabled) + '</div>'
        + field('ota-image-origins', 'OTA 官方图片 CDN 白名单（CSP img-src）', d.imageOrigins, { optional: true, textarea: true, rows: 3,
          hint: '每行一个 HTTP(S) origin；最多 50 条，自动合并到网页 img-src 白名单。' })
        + '<div class="form-grid">' + field('ota-disclaimer-text', '合规免责声明文案', d.disclaimerText, { optional: true, attrs: 'maxlength="500"' })
        + field('ota-disclaimer-version', '免责声明版本', d.disclaimerVersion, { optional: true, attrs: 'maxlength="32"' }) + '</div>'
        + '<details class="admin-details"><summary>高级接口地址</summary><div class="od-stack">'
        + field('ota-ctrip-api-base-url', '携程分销接口地址', d.ctripApiBaseUrl, { type: 'url' })
        + field('ota-fliggy-api-base-url', '淘宝联盟网关地址', d.fliggyApiBaseUrl, { type: 'url' }) + '</div></details>'
        + '<div id="ota-test-result">' + otaTestHTML() + '</div>';
    }
    const error = S[group + 'Error'];
    return '<section class="admin-panel" id="settings-' + esc(group) + '"><header class="admin-panel-head"><h2>' + esc(spec.title) + '</h2>'
      + '</header><div class="admin-panel-body">' + fields
      + '<p class="err" id="' + esc(group) + '-error" role="alert"' + (error ? '' : ' hidden') + '>' + esc(error || '') + '</p>'
      + '<div class="admin-settings-actions">'
      + (group === 'ai' ? '<button type="button" class="btn btn-quiet" data-action="test-ai">测试连接</button>'
        : group === 'ota' ? '<button type="button" class="btn btn-quiet" data-action="test-ota">测试连接</button>' : '')
      + '<button type="button" class="btn btn-primary" data-action="save-' + esc(group) + '">保存' + esc(spec.title) + '</button></div></div></section>';
  }

  const blank = (v) => String(v == null ? '' : v).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

  function loginPanelHTML() {
    const s = S.settings || {};
    const loginRows = [
      ['password', '账号密码登录', '关闭后只能用 SSO 登录，请先确认已有一个可用的 SSO 管理员。'],
      ['register', '开放注册', '关闭后前台不再显示注册入口。'],
      ['huawei', '华为账号登录', '仅鸿蒙 App 内可用，网页端不支持。'],
    ];
    const loginPanel = '<section class="admin-panel" id="settings-login"><header class="admin-panel-head"><h2>登录方式</h2></header><div class="admin-panel-body">'
      + loginRows.map(([key, label, help]) => {
        const reason = key === 'huawei' && S.loginDraft.huawei && !s.huaweiConfigured
          ? '服务端未配置华为凭据，请先在下方保存 Client ID 与 Client Secret。'
          : key === 'register' && !S.loginDraft.password ? '关闭账号密码登录后注册自动失效。' : '';
        return '<div class="admin-toggle-row">' + check('login-' + key, label, help + (reason ? ' ' + reason : ''), S.loginDraft[key]) + '</div>';
      }).join('')
      + '<p class="err" id="login-method-error" role="alert"' + (S.loginError ? '' : ' hidden') + '>' + esc(S.loginError || '') + '</p>'
      + '<div class="admin-settings-actions"><button type="button" class="btn btn-primary" data-action="save-login-methods">保存登录方式</button>'
      + '<button type="button" class="btn btn-quiet" data-action="undo-settings">撤销修改</button></div></div></section>';
    return loginPanel;
  }

  // 自动生成的地址来自请求头；反向代理没传对外域名时会变成 localhost 或 http，IdP 无法回跳。
  function callbackHint(url, custom) {
    if (custom) return '把这个地址填到 IdP 的回调白名单。保存后生效。';
    const value = String(url || '');
    const local = /^http:\/\//i.test(value) || /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?=[:/]|$)/i.test(value);
    return '把这个地址填到 IdP 的回调白名单。默认按部署地址自动生成。'
      + (local ? '当前地址是 localhost 或 http：请在部署配置里设置 PUBLIC_URL=https://你的域名，或勾选下方的自定义回调地址。' : '');
  }

  function ssoPanelHTML() {
    const s = S.settings || {};
    const ssoPanel = '<section class="admin-panel" id="settings-sso"><header class="admin-panel-head"><h2>SSO 提供方</h2></header><div class="admin-panel-body">'
      + check('sso-enabled', '开启 SSO 登录', '开启后登录页会显示“使用 {提供方} 登录”按钮。', S.ssoDraft.enabled)
      + '<div class="form-grid">' + field('sso-name', '显示名称', S.ssoDraft.providerName, { attrs: 'maxlength="40" placeholder="例如 公司统一认证"' }) + field('sso-issuer', 'Issuer', S.ssoDraft.issuer, { type: 'url', attrs: 'placeholder="https://login.example.com"' }) + '</div>'
      + '<div class="form-grid">' + field('sso-client-id', 'Client ID', S.ssoDraft.clientId, { attrs: 'autocomplete="off"' })
      + '<div class="field"><label for="sso-client-secret">Client Secret</label><input class="input" type="password" id="sso-client-secret" autocomplete="new-password" value="" placeholder="' + (S.ssoDraft.secretSaved ? '已保存，留空不修改' : '未设置（公共客户端可留空）') + '" aria-describedby="sso-client-secret-hint sso-client-secret-error">'
      + '<p class="hint" id="sso-client-secret-hint">密钥只在保存时提交一次，页面与服务端响应都不会回显明文。</p><p class="err" id="sso-client-secret-error" hidden></p>'
      + (S.ssoDraft.secretSaved ? '<label class="admin-check"><input type="checkbox" id="sso-clear-secret"' + (S.ssoDraft.clearSecret ? ' checked' : '') + '><span class="od-field"><strong>清除已保存的密钥</strong><small>切换为公共客户端或重新配置时使用。</small></span></label>' : '')
      + '</div></div>'
      + '<div class="form-grid">' + field('sso-scope', 'Scope', S.ssoDraft.scope, { attrs: 'placeholder="openid profile email"' }) + '</div>'
      + '<div class="field"><label for="sso-callback">回调地址</label><div class="admin-copy-row"><input class="input" id="sso-callback" type="url" value="' + esc(S.ssoDraft.customCallback ? S.ssoDraft.callbackUrl : (s.callbackUrl || '')) + '"' + (S.ssoDraft.customCallback ? '' : ' readonly') + ' placeholder="https://你的域名/api/auth/oidc/callback" aria-describedby="sso-callback-hint sso-callback-error"><button type="button" class="btn btn-quiet" data-action="copy-callback">复制</button></div>'
      + '<p class="hint" id="sso-callback-hint">' + esc(callbackHint(s.callbackUrl, S.ssoDraft.customCallback)) + '</p><p class="err" id="sso-callback-error" hidden></p>'
      + '<details class="admin-details"' + (S.ssoDraft.customCallback ? ' open' : '') + '><summary>自定义回调地址</summary>' + check('sso-custom-callback', '使用自定义回调地址', '勾选后可以直接编辑上面的地址。反向代理改了对外域名时使用。', S.ssoDraft.customCallback) + '</details></div>'
      + check('sso-auto-create', '自动创建用户', '首次 SSO 登录时自动建号（不会按邮箱关联已有本地账号）。', S.ssoDraft.autoCreateUsers)
      + '<div class="form-grid">' + field('sso-domains', '允许的邮箱域名', S.ssoDraft.allowedEmailDomains, { optional: true, textarea: true, rows: 3, hint: '每行一条；留空表示不限制域名。' })
      + field('sso-admin-subjects', '管理员 Subject', S.ssoDraft.adminSubjects, { optional: true, textarea: true, rows: 3, hint: '每行一条，命中即授予管理员。' }) + '</div>'
      + field('sso-admin-emails', '管理员邮箱', S.ssoDraft.adminEmails, { optional: true, textarea: true, rows: 3, hint: '每行一条，需邮箱已验证。' })
      + '<div id="sso-test-result">' + ssoTestHTML() + '</div>'
      + '<p class="err" id="sso-error" role="alert"' + (S.ssoError ? '' : ' hidden') + '>' + esc(S.ssoError || '') + '</p>'
      + '<div class="admin-settings-actions"><button type="button" class="btn btn-quiet" data-action="test-sso">测试连接</button><button type="button" class="btn btn-primary" data-action="save-sso">保存 SSO 设置</button><button type="button" class="btn btn-quiet" data-action="undo-settings">撤销修改</button></div></div></section>';
    return ssoPanel;
  }

  function ssoGuideHTML() {
    const admins = S.ssoAdmins || { loading: true };
    const step3Done = admins.count > 0;
    const steps = ['配置并测试 SSO 提供方', '开启 SSO 登录', '用 SSO 登录一个管理员账号', '关闭账号密码登录与华为登录'];
    const stepHint = admins.loading ? '正在检查已通过 SSO 登录的管理员…'
      : step3Done ? '已有 ' + admins.count + ' 个未停用的 SSO 管理员。'
        : '还没有管理员通过 SSO 登录过，关闭账号密码会被服务端拒绝。';
    const guide = '<section class="admin-panel" id="settings-sso-guide"><header class="admin-panel-head"><h2>只保留 SSO 登录</h2></header><div class="admin-panel-body">'
      + '<ol class="admin-steps">' + steps.map((text, i) => '<li><span><strong>第 ' + (i + 1) + ' 步</strong>' + esc(text) + '</span></li>').join('') + '</ol>'
      + '<p class="small muted">' + esc(stepHint) + '</p>'
      + '<p class="admin-settings-note">应急恢复：启动服务时设置环境变量 <span class="mono">FORCE_PASSWORD_LOGIN=1</span>，或在服务器执行 <span class="mono">node scripts/grant-admin.js &lt;账号&gt;</span> 指定一个管理员账号。关闭账号密码前请先确认 SSO 能成功登录。</p>'
      + '</div></section>';

    return guide;
  }

  function settingsHTML() {
    return '<div class="admin-settings">' + ssoPanelHTML() + loginPanelHTML() + ssoGuideHTML()
      + Object.keys(APP_SETTINGS).map(appSettingsHTML).join('') + '</div>';
  }

  function ssoTestHTML() {
    const result = S.ssoTest;
    if (!result) return '';
    return '<div class="alert ' + (result.ok ? 'alert-ok' : 'alert-bad') + '" role="status">' + ic('info') + '<span>'
      + (result.ok ? '连接成功：' + esc(result.issuer || S.ssoDraft.issuer) + '（授权端点 ' + esc(result.authorizationEndpoint || '未知') + '）'
        : '连接失败：' + esc(ssoTestError(result))) + '</span></div>';
  }

  function refreshLoginPanels() {
    const login = $('#settings-login');
    if (login) login.outerHTML = loginPanelHTML();
    const guide = $('#settings-sso-guide');
    if (guide) guide.outerHTML = ssoGuideHTML();
  }

  function ssoTestError(result) {
    if (!result) return '未知错误';
    return result.error_description || result.errorDescription || result.error || '未知错误';
  }

  async function readSsoAdmins(seq) {
    let count = 0;
    let failed = false;
    try {
      const data = await TW.admin.users.list({ role: 'admin', status: 'active', page: 1, pageSize: 100 });
      count = (data.items || []).filter((user) => user.source === 'sso' && !user.disabled).length;
    } catch (e) { failed = true; }
    if (seq !== S.seq || S.phase !== 'ready' || S.view !== 'settings') return;
    S.ssoAdmins = { loading: false, count, failed };
    // 后台统计只替换说明卡，不能抹掉用户刚输入的设置或密钥。
    const guide = $('#settings-sso-guide');
    if (guide) guide.outerHTML = ssoGuideHTML();
  }

  function settingsError(group, fields, message) {
    const spec = APP_SETTINGS[group];
    Object.values(spec.fields).forEach((id) => fieldError(id, ''));
    const mapped = {};
    for (const [name, value] of Object.entries(fields || {})) {
      const key = name.startsWith(group + '.') ? name.slice(group.length + 1) : name;
      const id = Object.hasOwn(spec.fields, key) ? spec.fields[key] : Object.values(spec.fields).includes(name) ? name : null;
      if (id && typeof value === 'string') { mapped[id] = value; fieldError(id, value); }
    }
    S[group + 'Error'] = message || (Object.keys(mapped).length ? '请修正以下字段后重试。' : null);
    const summary = $('#' + group + '-error');
    if (summary) { summary.textContent = S[group + 'Error'] || ''; summary.hidden = !S[group + 'Error']; }
    const first = Object.keys(mapped)[0];
    if (first) {
      const input = $('#' + first);
      const details = input && input.closest('details');
      if (details) details.open = true;
      if (input) input.focus();
    }
  }

  function validSettingsUrl(value, httpsOnly) {
    try {
      const url = new URL(value);
      return (httpsOnly ? url.protocol === 'https:' : ['http:', 'https:'].includes(url.protocol)) && Boolean(url.hostname);
    } catch (_) { return false; }
  }

  function collectAppSettings(group) {
    const d = S[group + 'Draft'];
    const fields = APP_SETTINGS[group].fields;
    const body = {};
    const errors = {};
    for (const [key, id] of Object.entries(fields)) body[key] = inputValue(id);
    if (group === 'ai') {
      if (!validSettingsUrl(body.baseUrl, false)) errors.baseUrl = '请输入有效的 HTTP(S) API 地址。';
      if (body.model.length > 200) errors.model = '模型名称最多 200 个字符。';
      body.timeoutMs = Number(body.timeoutMs);
      if (!Number.isInteger(body.timeoutMs) || body.timeoutMs < 1000 || body.timeoutMs > 120000) errors.timeoutMs = '请求超时须为 1000–120000 之间的整数毫秒。';
    } else if (group === 'huawei') {
      if (!validSettingsUrl(body.tokenUrl, true)) errors.tokenUrl = '令牌地址须为有效的 HTTPS URL。';
      if (!validSettingsUrl(body.userInfoUrl, true)) errors.userInfoUrl = '用户信息地址须为有效的 HTTPS URL。';
    } else if (group === 'access') {
      for (const key of Object.keys(fields)) {
        const lines = blank(body[key]);
        const origins = [];
        if (lines.length > 50) errors[key] = '最多填写 50 个 origin，每行一条。';
        for (const [index, entry] of lines.entries()) {
          try {
            const url = new URL(entry);
            if (!/^https?:\/\/[^/?#]+\/?$/i.test(entry) || !['http:', 'https:'].includes(url.protocol) || url.username || url.password
              || url.pathname !== '/' || url.search || url.hash || url.hostname.includes('*')) throw new Error('invalid origin');
            origins.push(url.origin);
          } catch (_) {
            if (!errors[key]) errors[key] = '第 ' + (index + 1) + ' 行须为纯 HTTP(S) origin，不含凭据、路径、参数或通配符。';
          }
        }
        body[key] = [...new Set(origins)];
      }
    } else if (group === 'sessions') {
      body.accessTokenTtl = Number(body.accessTokenTtl);
      body.refreshTokenTtl = Number(body.refreshTokenTtl);
      if (!Number.isInteger(body.accessTokenTtl) || body.accessTokenTtl < 300 || body.accessTokenTtl > 86400) errors.accessTokenTtl = '访问令牌有效期须为 300–86400 之间的整数秒。';
      if (!Number.isInteger(body.refreshTokenTtl) || body.refreshTokenTtl < 3600 || body.refreshTokenTtl > 31536000) errors.refreshTokenTtl = '刷新令牌有效期须为 3600–31536000 之间的整数秒。';
      else if (body.refreshTokenTtl < body.accessTokenTtl) errors.refreshTokenTtl = '刷新令牌有效期不得短于访问令牌。';
    } else if (group === 'ota') {
      body.ctripEnabled = Boolean(($('#ota-ctrip-enabled') || {}).checked);
      body.ctripRealtimePrice = Boolean(($('#ota-ctrip-realtime') || {}).checked);
      body.fliggyEnabled = Boolean(($('#ota-fliggy-enabled') || {}).checked);
      body.rail12306Enabled = Boolean(($('#ota-rail-enabled') || {}).checked);
      if (!validSettingsUrl(body.ctripApiBaseUrl, false)) errors.ctripApiBaseUrl = '请输入有效的携程分销 HTTP(S) 地址。';
      if (!validSettingsUrl(body.fliggyApiBaseUrl, false)) errors.fliggyApiBaseUrl = '请输入有效的淘宝联盟 HTTP(S) 地址。';
      const lines = blank(body.imageOrigins);
      const origins = [];
      if (lines.length > 50) errors.imageOrigins = '最多填写 50 个 origin，每行一条。';
      for (const [index, entry] of lines.entries()) {
        try {
          const url = new URL(entry);
          if (!/^https?:\/\/[^/?#]+\/?$/i.test(entry) || !['http:', 'https:'].includes(url.protocol) || url.username || url.password
            || url.pathname !== '/' || url.search || url.hash || url.hostname.includes('*')) throw new Error('invalid origin');
          origins.push(url.origin);
        } catch (_) {
          if (!errors.imageOrigins) errors.imageOrigins = '第 ' + (index + 1) + ' 行须为纯 HTTP(S) origin，不含凭据、路径、参数或通配符。';
        }
      }
      body.imageOrigins = [...new Set(origins)];
      for (const [key, clearId, draftFlag] of [
        ['ctripApiKey', 'ota-clear-ctrip-api-key', 'clearCtripApiKey'],
        ['ctripApiSecret', 'ota-clear-ctrip-api-secret', 'clearCtripApiSecret'],
        ['fliggyAppSecret', 'ota-clear-fliggy-app-secret', 'clearFliggyAppSecret'],
      ]) {
        const clear = Boolean(($('#' + clearId) || {}).checked);
        if (d) d[draftFlag] = clear;
        if (!body[key]) { if (clear) body[key] = null; else delete body[key]; }
      }
    }
    if (group === 'ai' || group === 'huawei') {
      const key = group === 'ai' ? 'apiKey' : 'clientSecret';
      d.clearSecret = Boolean(($('#' + group + '-clear-secret') || {}).checked);
      // 空值不进入请求；仅显式勾选才发送 null，明文不进入持久状态或 HTML。
      if (!body[key]) { if (d.clearSecret) body[key] = null; else delete body[key]; }
    }
    return { body, errors };
  }

  function currentSettings(seq) {
    return seq === S.seq && S.phase === 'ready' && S.view === 'settings';
  }

  function setSettingsBusy(group, busy, testing) {
    S.settingsBusy[group] = busy;
    const save = $('[data-action="save-' + group + '"]');
    if (save) { save.disabled = busy; save.textContent = busy && !testing ? '正在保存…' : '保存' + APP_SETTINGS[group].title; }
    if (group === 'ai' || group === 'ota') {
      const test = $('[data-action="test-' + group + '"]');
      if (test) { test.disabled = busy; test.textContent = busy && testing ? '正在测试…' : '测试连接'; }
    }
  }

  async function saveAppSettings(group) {
    if (S.settingsBusy[group]) return;
    const form = collectAppSettings(group);
    settingsError(group, form.errors);
    if (Object.keys(form.errors).length) return;
    const seq = S.seq;
    setSettingsBusy(group, true, false);
    try {
      const result = await TW.admin.settings[APP_SETTINGS[group].method](form.body);
      if (!currentSettings(seq)) return;
      S.settings[group] = result[group];
      S[group + 'Draft'] = APP_SETTINGS[group].draft(result[group]);
      S[group + 'Error'] = null;
      if (group === 'ai') S.aiTest = null;
      if (group === 'ota') S.otaTest = null;
      const panel = $('#settings-' + group);
      if (panel) panel.outerHTML = appSettingsHTML(group);
      if (group === 'huawei') {
        S.settings.huaweiConfigured = result.huawei.configured === true;
        S.settings.effectiveMethods.huawei = S.settings.loginMethods.huawei === true && S.settings.huaweiConfigured;
        const login = $('#settings-login');
        if (login) login.outerHTML = loginPanelHTML();
      }
      const button = $('[data-action="save-' + group + '"]');
      if (button) button.focus();
      toast(APP_SETTINGS[group].title + '已保存');
    } catch (e) {
      if (currentSettings(seq)) settingsError(group, e.fields, e.message || '保存失败，请重试。');
    } finally {
      S.settingsBusy[group] = false;
      if (currentSettings(seq)) setSettingsBusy(group, false, false);
    }
  }

  async function testAi() {
    if (S.settingsBusy.ai) return;
    const form = collectAppSettings('ai');
    settingsError('ai', form.errors);
    if (Object.keys(form.errors).length) return;
    const seq = S.seq;
    S.aiTest = null;
    const output = $('#ai-test-result');
    if (output) output.innerHTML = '';
    setSettingsBusy('ai', true, true);
    try {
      const result = await TW.admin.settings.testAi(form.body);
      if (currentSettings(seq)) S.aiTest = result && result.ok ? { ok: true, model: result.model } : { ok: false, error_description: ssoTestError(result) };
    } catch (e) {
      if (currentSettings(seq)) {
        settingsError('ai', e.fields, e.message || '测试失败，请重试。');
        S.aiTest = { ok: false, error_description: e.message };
      }
    } finally {
      S.settingsBusy.ai = false;
      if (currentSettings(seq)) {
        setSettingsBusy('ai', false, true);
        const result = $('#ai-test-result');
        if (result) result.innerHTML = aiTestHTML();
      }
    }
  }

  async function testOta() {
    if (S.settingsBusy.ota) return;
    const form = collectAppSettings('ota');
    settingsError('ota', form.errors);
    if (Object.keys(form.errors).length) return;
    const seq = S.seq;
    S.otaTest = null;
    const output = $('#ota-test-result');
    if (output) output.innerHTML = '';
    setSettingsBusy('ota', true, true);
    try {
      const result = await TW.admin.settings.testOta(form.body);
      if (currentSettings(seq)) S.otaTest = result && typeof result === 'object' ? result : { ok: false, error_description: '未知响应' };
    } catch (e) {
      if (currentSettings(seq)) {
        settingsError('ota', e.fields, e.message || '测试失败，请重试。');
        S.otaTest = { ok: false, error_description: e.message };
      }
    } finally {
      S.settingsBusy.ota = false;
      if (currentSettings(seq)) {
        setSettingsBusy('ota', false, true);
        const result = $('#ota-test-result');
        if (result) result.innerHTML = otaTestHTML();
      }
    }
  }

  function collectSso() {
    const d = S.ssoDraft;
    d.providerName = inputValue('sso-name');
    d.issuer = inputValue('sso-issuer');
    d.clientId = inputValue('sso-client-id');
    d.clientSecret = inputValue('sso-client-secret');
    d.scope = inputValue('sso-scope');
    d.allowedEmailDomains = inputValue('sso-domains');
    d.adminSubjects = inputValue('sso-admin-subjects');
    d.adminEmails = inputValue('sso-admin-emails');
    if ($('#sso-custom-callback')) d.customCallback = $('#sso-custom-callback').checked;
    if (d.customCallback && $('#sso-callback')) d.callbackUrl = $('#sso-callback').value.trim();
    const errors = {};
    if (d.enabled || d.issuer || d.clientId) {
      if (!d.providerName) errors['sso-name'] = '请填写显示名称';
      if (!d.issuer) errors['sso-issuer'] = '请填写 Issuer';
      else if (!/^https?:\/\//.test(d.issuer)) errors['sso-issuer'] = 'Issuer 需为完整 URL';
      if (!d.clientId) errors['sso-client-id'] = '请填写 Client ID';
    }
    if (d.customCallback && !/^https?:\/\//.test(d.callbackUrl || '')) errors['sso-callback'] = '回调地址需为完整 URL';
    return { value: d, errors };
  }

  function ssoPayload(d) {
    const body = {
      enabled: d.enabled, providerName: d.providerName, issuer: d.issuer, clientId: d.clientId, scope: d.scope,
      autoCreateUsers: d.autoCreateUsers,
      allowedEmailDomains: blank(d.allowedEmailDomains), adminSubjects: blank(d.adminSubjects), adminEmails: blank(d.adminEmails),
    };
    if (d.clientSecret) body.clientSecret = d.clientSecret;
    else if (d.clearSecret) body.clientSecret = null;
    // 取消自定义时显式提交空值，服务端才会清掉已保存的自定义地址。
    if (d.customCallback && d.callbackUrl) body.callbackUrl = d.callbackUrl;
    else if (!d.customCallback) body.callbackUrl = '';
    return body;
  }

  function setSsoError(message) {
    S.ssoError = message || null;
    const el = $('#sso-error');
    if (el) { el.textContent = message || ''; el.hidden = !message; }
  }

  function showSsoErrors(errors) {
    const fields = ['sso-name', 'sso-issuer', 'sso-client-id', 'sso-callback'];
    fields.forEach((id) => fieldError(id, errors[id]));
    const first = Object.keys(errors)[0];
    setSsoError(first ? '请修正以下字段后重试。' : null);
    if (first && $('#' + first)) $('#' + first).focus();
    return Boolean(first);
  }

  async function testSso() {
    const button = $('[data-action="test-sso"]');
    if (S.saving || (button && button.disabled)) return;
    const form = collectSso();
    if (showSsoErrors(form.errors)) return;
    const seq = S.seq;
    S.ssoTest = null;
    if (button) { button.disabled = true; button.textContent = '正在测试…'; }
    try {
      const result = await TW.admin.settings.testSso(ssoPayload(form.value));
      if (currentSettings(seq)) S.ssoTest = result && result.ok ? result : { ok: false, ...(result || {}) };
    } catch (e) {
      if (currentSettings(seq)) {
        if (e.status === 404 || e.code === 'not_found') setSsoError('服务端尚未支持 SSO 设置，请升级服务端后重试。');
        else S.ssoTest = { ok: false, error_description: e.message };
      }
    } finally {
      if (currentSettings(seq)) {
        const output = $('#sso-test-result');
        if (output) output.innerHTML = ssoTestHTML();
        const again = $('[data-action="test-sso"]');
        if (again) { again.disabled = false; again.textContent = '测试连接'; }
      }
      S.ssoDraft.clientSecret = '';
    }
  }

  async function saveSso() {
    const testing = $('[data-action="test-sso"]');
    if (S.saving || (testing && testing.disabled)) return;
    const form = collectSso();
    if (showSsoErrors(form.errors)) return;
    S.saving = true;
    const seq = S.seq;
    const button = $('[data-action="save-sso"]');
    if (button) { button.disabled = true; button.textContent = '正在保存…'; }
    try {
      const result = await TW.admin.settings.updateSso(ssoPayload(form.value));
      if (!currentSettings(seq)) return;
      S.settings.sso = result.sso;
      S.ssoDraft = ssoDraftFrom(result.sso);
      S.ssoTest = null; S.ssoError = null;
      S.settings.effectiveMethods.sso = result.sso.enabled === true && result.sso.configured === true;
      const panel = $('#settings-sso');
      if (panel) panel.outerHTML = ssoPanelHTML();
      refreshLoginPanels();
      toast('SSO 设置已保存');
    } catch (e) {
      if (currentSettings(seq)) setSsoError(e.message || '保存失败，请重试');
    } finally {
      S.saving = false;
      S.ssoDraft.clientSecret = '';
      if (currentSettings(seq)) {
        const again = $('[data-action="save-sso"]');
        if (again) { again.disabled = false; again.textContent = '保存 SSO 设置'; }
      }
    }
  }

  async function saveLoginMethods() {
    if (S.saving) return;
    const next = { password: S.loginDraft.password, register: S.loginDraft.register, huawei: S.loginDraft.huawei };
    const admins = S.ssoAdmins || { count: 0 };
    S.loginError = null;
    // 被拦下时界面必须回到服务端真实状态，不能停在“已关闭”的假象上。
    const restore = () => {
      const saved = S.settings && S.settings.loginMethods ? S.settings.loginMethods : {};
      S.loginDraft = { password: saved.password === true, register: saved.register === true, huawei: saved.huawei === true };
      refreshLoginPanels();
    };
    if (!next.password && !(S.ssoDraft && S.ssoDraft.enabled)) {
      S.loginError = '关闭账号密码登录前请先开启 SSO 登录，否则将无法登录。';
      restore(); return;
    }
    if (!next.password && !admins.count) {
      S.loginError = '还没有管理员通过 SSO 登录过，关闭账号密码登录会被服务端拒绝。请先用 SSO 登录一个管理员账号。';
      restore(); return;
    }
    S.saving = true;
    const seq = S.seq;
    const button = $('[data-action="save-login-methods"]');
    if (button) { button.disabled = true; button.textContent = '正在保存…'; }
    try {
      const result = await TW.admin.settings.updateLoginMethods(next);
      if (!currentSettings(seq)) return;
      S.settings.loginMethods = result.loginMethods;
      S.settings.effectiveMethods = result.effectiveMethods;
      S.loginDraft = { ...result.loginMethods };
      refreshLoginPanels();
      toast('登录方式已保存');
    } catch (e) {
      if (currentSettings(seq)) {
        S.loginError = e.message || '保存失败，请重试';
        refreshLoginPanels();
      }
    } finally {
      S.saving = false;
    }
  }

  async function copyCallback() {
    const value = ($('#sso-callback') || {}).value || '';
    if (!value) return toast('还没有回调地址', true);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(value);
      else throw new Error('clipboard');
      toast('回调地址已复制');
    } catch (e) {
      const el = $('#sso-callback');
      if (el) { el.removeAttribute('readonly'); el.select(); toast('请手动复制已选中的地址'); el.setAttribute('readonly', 'readonly'); }
      else toast('请手动复制回地址', true);
    }
  }

  async function loadEvents(seq) {
    const taken = seq || ++S.seq;
    S.events = { items: [], done: false, loading: true, error: null };
    try {
      const data = await TW.admin.events.list({ limit: 30 });
      if (taken !== S.seq) return;
      S.events = { items: data.items || [], done: (data.items || []).length < 30, loading: false, error: null };
    } catch (e) {
      if (taken !== S.seq) return;
      S.events = { items: [], done: true, loading: false, error: e.code === 'demo_unsupported' ? '离线演示不记录管理操作' : (e.message || '读取失败') };
    }
    S.body = eventsHTML();
    renderMain();
  }

  async function loadMoreEvents() {
    if (S.events.loading || S.events.done) return;
    const last = S.events.items[S.events.items.length - 1];
    S.events.loading = true;
    S.body = eventsHTML();
    renderMain();
    try {
      const data = await TW.admin.events.list({ limit: 30, before: last && last.at });
      const added = (data.items || []).filter((event) => !S.events.items.some((item) => item.id === event.id));
      S.events.items = S.events.items.concat(added);
      S.events.done = added.length < 30;
    } catch (e) { S.events.done = true; toast(e.message || '读取失败', true); }
    S.events.loading = false;
    S.body = eventsHTML();
    renderMain();
  }

  function eventsHTML() {
    if (S.events.error) return errorBox(S.events.error, true);
    if (!S.events.items.length) {
      return '<section class="admin-panel"><div class="admin-empty">' + ic('history') + '<h3>还没有操作记录</h3><p>管理员修改用户、行程、目的地或登录方式后会记录在这里。</p></div></section>';
    }
    const rows = S.events.items.map((event) => {
      const actor = event.actor || {};
      const target = event.target || {};
      return '<tr><td data-label="时间"><span class="admin-nowrap">' + esc(dt(event.at)) + '</span></td>'
        + '<td data-label="操作者">' + esc(actor.nickname || actor.account || '未知') + '</td>'
        + '<td data-label="动作">' + esc(actionName(event.action)) + '</td>'
        + '<td data-label="对象">' + esc(target.label || target.id || '—') + '<span class="admin-record-sub">' + esc(target.type || '') + '</span></td>'
        + '<td data-label="描述">' + esc(event.detail || '—') + '</td></tr>';
    }).join('');
    return '<section class="admin-panel"><table class="admin-table admin-table-events"><caption class="sr-only">操作记录</caption><colgroup><col style="width:18%"><col style="width:16%"><col style="width:14%"><col style="width:22%"><col style="width:30%"></colgroup>'
      + '<thead><tr><th scope="col">时间</th><th scope="col">操作者</th><th scope="col">动作</th><th scope="col">对象</th><th scope="col">描述</th></tr></thead><tbody>' + rows + '</tbody></table>'
      + '<div class="admin-list-footer"><span>共 ' + S.events.items.length + ' 条' + (S.events.done ? '' : '，还有更早的记录') + '</span>'
      + (S.events.done ? '' : '<button type="button" class="btn btn-ghost" data-action="more-events"' + (S.events.loading ? ' disabled' : '') + '>' + (S.events.loading ? '正在加载…' : '加载更多') + '</button>')
      + '</div></section>';
  }

  function openDetails(kind, id) {
    if (kind === 'users') return showUserDetails(id);
    if (kind === 'trips') return showTripDetails(id);
    return showDestinationDetails(id);
  }

  function openEditor(kind, id) {
    if (kind === 'users') return showUserEditor(id);
    if (kind === 'trips') return showTripEditor(id);
    return showDestinationEditor(id);
  }

  function askRemove(kind, id) {
    const known = ((S.list.data && S.list.data.items) || []).find((entry) => entry.id === id);
    if (!known) return toast('记录已不存在，请刷新列表', true);
    confirmRemove(kind, id, known.nickname || known.title || known.name);
  }

  // ---------- 交互 ----------
  function loginError(message) {
    const el = $('#admin-login-error');
    if (!el) return toast(message, true);
    el.textContent = message;
    el.hidden = false;
  }

  async function submitLogin() {
    const button = $('#admin-login-submit');
    const account = ($('#admin-acc') || {}).value || '';
    const password = ($('#admin-pw') || {}).value || '';
    if (!account.trim() || !password) return loginError('请输入账号和密码');
    if (button) { button.disabled = true; button.textContent = '正在登录…'; }
    try {
      await TW.login(account.trim(), password);
      S.notice = null;
      const me = await readMe();
      if (me.role !== 'admin') { show('forbidden'); return renderAuth('forbidden'); }
      await enter();
    } catch (e) {
      loginError(e.message || '登录失败，请重试');
    } finally {
      const again = $('#admin-login-submit');
      if (again) { again.disabled = false; again.textContent = '登录'; }
    }
  }

  async function reconnect() {
    const base = ($('#admin-base') || {}).value || '';
    show('boot');
    TW.connect(base.trim() || undefined).then(() => boot()).catch(() => boot());
  }

  async function signOut() {
    await TW.logout();
    S.me = null;
    S.notice = '已退出登录。';
    // 登出后重读登录方式：期间可能在设置页开启或关闭了 SSO/华为登录（authConfig 有缓存，必须强制刷新）。
    try { S.auth = await TW.authConfig({ force: true }); } catch (_) { /* 保留旧快照，至少不阻断登录 */ }
    show('login');
    renderAuth('login');
  }

  function applyTheme(value) {
    const mode = ['light', 'dark'].includes(value) ? value : 'system';
    if (mode === 'system') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', mode);
    const select = $('#admin-theme');
    if (select) select.value = mode;
  }

  document.addEventListener('click', (event) => {
    const nav = event.target.closest('[data-nav]');
    if (nav) {
      if (S.phase !== 'ready') return;
      navigate(nav.dataset.nav);
      return;
    }
    const button = event.target.closest('[data-action]');
    if (!button || button.disabled) return;
    event.preventDefault();
    const action = button.dataset.action;
    if (action === 'login-submit') submitLogin();
    else if (action === 'login-sso') TW.ssoLogin('/admin');
    else if (action === 'login-huawei') loginError('华为账号登录需要在鸿蒙 App 内拉起授权，网页版暂不支持，请使用其他登录方式。');
    else if (action === 'reconnect') reconnect();
    else if (action === 'use-demo') { show('boot'); TW.useDemo().then(() => boot()).catch(() => boot()); }
    else if (action === 'sign-out') signOut();
    else if (action === 'reload') loadView();
    else if (action === 'new') openEditor(button.dataset.kind || S.view);
    else if (action === 'details') openDetails(button.dataset.kind || S.view, button.dataset.id);
    else if (action === 'edit') openEditor(button.dataset.kind || S.view, button.dataset.id);
    else if (action === 'remove') askRemove(button.dataset.kind || S.view, button.dataset.id);
    else if (action === 'save-user') saveUser();
    else if (action === 'save-trip') saveTrip();
    else if (action === 'save-destination') saveDestination();
    else if (action === 'save-login-methods') saveLoginMethods();
    else if (action === 'save-sso') saveSso();
    else if (action === 'test-sso') testSso();
    else if (/^save-(ai|huawei|access|sessions|ota)$/.test(action)) saveAppSettings(action.slice(5));
    else if (action === 'test-ai') testAi();
    else if (action === 'test-ota') testOta();
    else if (action === 'copy-callback') copyCallback();
    else if (action === 'more-events') loadMoreEvents();
    else if (action === 'undo-settings') {
      S.loginDraft = { password: S.settings.loginMethods.password === true, register: S.settings.loginMethods.register === true, huawei: S.settings.loginMethods.huawei === true };
      S.ssoDraft = ssoDraftFrom(S.settings.sso || {});
      S.ssoTest = null; S.ssoError = null; S.loginError = null;
      const panel = $('#settings-sso');
      if (panel) panel.outerHTML = ssoPanelHTML();
      refreshLoginPanels();
    }
    else if (action === 'confirm-remove') removeRecord();
    else if (action === 'close-dialog') closeDialog();
    else if (action === 'focus-field') { const el = $('#' + button.dataset.target); if (el) el.focus(); }
    else if (action === 'clear-filters') {
      S.list = { q: '', filter: 'all', role: 'all', page: 1, size: S.list.size, data: null, loading: false, error: null };
      loadList().then(() => $('#admin-search').focus());
    }
    else if (action === 'page') { S.list.page = Number(button.dataset.page); loadList().then(() => { const next = $$('#admin-records [data-action="page"]').find((el) => !el.disabled); if (next) next.focus(); }); }
    else if (action === 'toggle-nav') {
      const sidebar = $('#admin-sidebar');
      const open = sidebar.dataset.open !== 'true';
      sidebar.dataset.open = String(open);
      button.setAttribute('aria-expanded', String(open));
    }
  });

  document.addEventListener('change', (event) => {
    const el = event.target;
    if (el.id === 'admin-theme') { TW.store.set('tw.theme', el.value); applyTheme(el.value); }
    else if (el.id === 'admin-filter') { S.list.filter = el.value; S.list.page = 1; loadList(); }
    else if (el.id === 'admin-role') { S.list.role = el.value; S.list.page = 1; loadList(); }
    else if (/^login-(password|register|huawei)$/.test(el.id)) { S.loginDraft[el.id.replace('login-', '')] = el.checked; }
    else if (el.id === 'sso-enabled') { S.ssoDraft.enabled = el.checked; }
    else if (el.id === 'sso-auto-create') { S.ssoDraft.autoCreateUsers = el.checked; }
    else if (el.id === 'sso-clear-secret') { S.ssoDraft.clearSecret = el.checked; }
    else if (el.id === 'sso-custom-callback') {
      // 原地切换只读，不重绘面板：重绘会丢掉尚未保存的 Issuer、Client ID 与密钥输入。
      const derived = (S.settings && S.settings.callbackUrl) || '';
      const input = $('#sso-callback');
      S.ssoDraft.customCallback = el.checked;
      if (input) {
        input.readOnly = !el.checked;
        if (el.checked) input.removeAttribute('readonly'); else input.setAttribute('readonly', '');
        if (!el.checked) input.value = derived;
        else input.focus();
      }
      S.ssoDraft.callbackUrl = el.checked && input ? input.value.trim() : '';
      const hint = $('#sso-callback-hint');
      if (hint) hint.textContent = callbackHint(derived, el.checked);
      fieldError('sso-callback', '');
    }
  });

  let searchTimer = null;
  document.addEventListener('input', (event) => {
    const el = event.target;
    if (S.phase === 'ready' && S.view === 'settings') {
      const key = el.id === 'sessions-access-ttl' ? 'accessTokenTtl' : el.id === 'sessions-refresh-ttl' ? 'refreshTokenTtl' : null;
      if (key) {
        S.sessionsDraft[key] = el.value;
        const hint = $('#' + el.id + '-hint');
        if (hint) hint.textContent = sessionHint(key, el.value);
        return;
      }
    }
    if (el.id !== 'admin-search') return;
    S.list.q = el.value;
    S.list.page = 1;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => loadList(), 260);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    if (S.phase === 'login' && (event.target.id === 'admin-acc' || event.target.id === 'admin-pw')) { event.preventDefault(); submitLogin(); return; }
    if (S.phase === 'ready' && S.view === 'settings' && event.target.tagName === 'INPUT') {
      const panel = event.target.closest('.admin-panel');
      const group = panel && panel.id.replace('settings-', '');
      if (Object.hasOwn(APP_SETTINGS, group)) { event.preventDefault(); saveAppSettings(group); return; }
    }
    const dialog = $('#admin-dialog');
    if (dialog.open && S.dialog && S.dialog.mode === 'edit' && /^(INPUT|SELECT)$/.test(event.target.tagName)) {
      const action = { users: 'save-user', trips: 'save-trip', destinations: 'save-destination' }[S.dialog.kind];
      if (action && $('[data-action="' + action + '"]')) {
        event.preventDefault();
        if (action === 'save-user') saveUser();
        else if (action === 'save-trip') saveTrip();
        else saveDestination();
      }
    }
  });

  $('#admin-dialog').addEventListener('click', (event) => { if (event.target === $('#admin-dialog')) closeDialog(); });
  $('#admin-dialog').addEventListener('close', () => {
    const prior = S.returnTo;
    S.returnTo = null;
    S.dialog = null;
    $('#admin-dialog').innerHTML = '';
    requestAnimationFrame(() => {
      if ($('#admin-dialog').open) return;
      let target = prior && prior.element && prior.element.isConnected ? prior.element : null;
      if (!target && prior && prior.id) target = $$('[data-action]').find((el) => el.dataset.action === prior.action && el.dataset.kind === prior.kind && el.dataset.id === prior.id);
      (target || $('#admin-main .btn-primary') || $('#admin-main')).focus({ preventScroll: true });
    });
  });

  window.addEventListener('hashchange', () => {
    const target = readHash();
    if (!target || S.phase !== 'ready') return;
    applyHash(target.view, target.params);
    navigation();
    loadView().then(() => $('#admin-main').focus({ preventScroll: true }));
  });

  TW.onAuthLost(() => {
    if (!['ready', 'forbidden'].includes(S.phase)) return;
    S.notice = '登录已过期，请重新登录。';
    S.me = null;
    show('login');
    renderAuth('login');
  });

  document.addEventListener('DOMContentLoaded', () => { show('boot'); applyTheme(TW.store.get('tw.theme')); boot(); });
})();
