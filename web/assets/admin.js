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
    settings: ['接入设置', '配置登录方式、SSO 提供方与查看 AI 服务状态。', 'settings'],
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
    check: '<path d="m4 12 5 5L20 6"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  };
  const ic = (name) => '<svg class="od-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (icons[name] || '') + '</svg>';

  const S = {
    phase: 'boot', me: null, conn: null, auth: null, notice: null,
    view: meta[location.hash.slice(1)] ? location.hash.slice(1) : 'overview',
    seq: 0,
    list: { q: '', filter: 'all', page: 1, size: 20, data: null, loading: false, error: null },
    overview: null, settings: null, events: { items: [], done: false, loading: false, error: null },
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

  function renderAuth() {
    const el = $('#admin-auth');
    el.innerHTML = S.phase === 'login' ? loginCard() : S.phase === 'offline' ? offlineCard() : forbiddenCard();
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
    if (S.conn.mode === 'offline') { S.notice = '连不上服务，请稍后重试。'; renderAuth(); return show('offline'); }
    try { S.auth = await TW.authConfig(); } catch (e) { S.auth = null; if (!S.notice) S.notice = e.message; }
    if (!TW.session() && !(returned && returned.ok)) { renderAuth(); return show('login'); }
    try {
      const me = await readMe();
      if (me.role !== 'admin') { renderAuth(); return show('forbidden'); }
    } catch (e) {
      if (e && e.status === 403) { renderAuth(); return show('forbidden'); }
      S.notice = '登录已过期，请重新登录。';
      renderAuth();
      return show('login');
    }
    S.notice = null;
    await enter();
  }

  async function enter() {
    show('ready');
    $('#admin-mode-badge').hidden = !(S.conn && S.conn.mode === 'demo');
    $('#admin-sign-out').hidden = false;
    $('#admin-side-note').textContent = S.conn && S.conn.mode === 'demo' ? '演示数据仅保存在当前浏览器。' : '';
    $('#admin-me').innerHTML = esc(S.me.nickname || S.me.account || '') + (S.me.role === 'admin' ? '<span class="badge admin-state-ok">管理员</span>' : '');
    navigation();
    await loadView();
  }

  function navigation() {
    $('#admin-nav').innerHTML = Object.keys(meta).map((key) => '<button type="button" data-nav="' + key + '"' + (S.view === key ? ' aria-current="page"' : '') + '>' + ic(meta[key][2]) + '<span>' + meta[key][0] + '</span></button>').join('');
    $('#admin-crumb').textContent = meta[S.view][0];
  }

  function navigate(view) {
    if (!meta[view]) return;
    S.view = view;
    S.list = { q: '', filter: 'all', page: 1, size: 20, data: null, loading: false, error: null };
    S.events = { items: [], done: false, loading: false, error: null };
    if (!/^#(users|trips)/.test(location.hash)) S.list.q = S.list.q || '';
    navigation();
    try { history.replaceState(null, '', '#' + view); } catch (e) { /* 老浏览器忽略 */ }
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
      ? '数据保存在当前浏览器，修改只影响本机。' : '离线演示不支持登录方式、SSO 与操作记录。') + '</span></div>';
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
    if (S.view === 'settings') { el.innerHTML = heading() + notice() + (S.settingsBody || loadingBox()); return; }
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
    const ssoLine = !attention.ssoEnabled ? '未开启' : attention.ssoConfigured ? '已开启并配置完成' : '已开启但未配置完成';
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
      + row('SSO 登录', ssoLine, 'settings')
      + row('账号密码登录', attention.passwordLogin === false ? '已关闭，仅 SSO 可用' : attention.passwordLogin ? '已开启' : '状态未知', 'settings')
      + row('目的地草稿', (counts.draftDestinations || 0) + ' 个待发布', 'destinations')
      + row('停用账号', (counts.disabledUsers || 0) + ' 个账号', 'users')
      + '</div>' + (warn ? '<div class="admin-panel-body admin-panel-warn" role="note">' + ic('info') + '<span>SSO 已开启但配置不完整，或账号密码登录已关闭，请到接入设置确认至少一种可用登录方式。</span></div>' : '') + '</section>'
      + '<section class="admin-panel"><header class="admin-panel-head"><h2>最近操作</h2><button class="link-btn" type="button" data-nav="events">全部记录' + ic('arrow') + '</button></header><div class="admin-panel-body">' + events + '</div></section>'
      + '</div></div>';
  }

  // ---------- 占位：后续小步填充 ----------
  async function loadList() { S.body = errorBox('该列表尚未接入', false); renderMain(); }
  async function loadSettings() { S.settingsBody = loadingBox(); renderMain(); }
  async function loadEvents() { S.body = errorBox('操作记录尚未接入', false); renderMain(); }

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
      if (me.role !== 'admin') { renderAuth(); return show('forbidden'); }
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
    renderAuth();
    show('login');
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
    else if (action === 'toggle-nav') {
      const sidebar = $('#admin-sidebar');
      const open = sidebar.dataset.open !== 'true';
      sidebar.dataset.open = String(open);
      button.setAttribute('aria-expanded', String(open));
    }
  });

  document.addEventListener('change', (event) => {
    if (event.target.id === 'admin-theme') { TW.store.set('tw.theme', event.target.value); applyTheme(event.target.value); }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing || S.phase !== 'login') return;
    if (event.target.id === 'admin-acc' || event.target.id === 'admin-pw') { event.preventDefault(); submitLogin(); }
  });

  window.addEventListener('hashchange', () => {
    const view = location.hash.slice(1);
    if (S.phase === 'ready' && meta[view] && view !== S.view) navigate(view);
  });

  TW.onAuthLost(() => {
    if (S.phase !== 'ready') return;
    S.notice = '登录已过期，请重新登录。';
    S.me = null;
    renderAuth();
    show('login');
  });

  applyTheme(TW.store.get('tw.theme'));
  renderAuth();
  boot();
})();
