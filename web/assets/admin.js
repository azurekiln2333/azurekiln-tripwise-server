(function () {
  'use strict';
  const TW = window.TW;
  const $ = (selector, scope) => (scope || document).querySelector(selector);
  const $$ = (selector, scope) => Array.from((scope || document).querySelectorAll(selector));
  const esc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const money = (v) => v == null ? '未设置' : '¥' + Number(v).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
  const meta = { overview: ['工作概览', '查看行程、用户与目的地的最新状态。', 'home'], users: ['用户管理', '维护本浏览器的演示账号与使用状态。', 'users'], trips: ['行程管理', '查看和维护演示行程及其关联内容。', 'trip'], destinations: ['目的地管理', '整理目的地介绍，并控制前台演示目录的发布状态。', 'compass'], settings: ['接入设置', '查看 AI 服务状态，配置 SSO 登录入口。', 'settings'] };
  const paths = {
    home: '<path d="m3 10 9-7 9 7M5 9v11h14V9m-9 11v-6h4v6"/>',
    users: '<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0M17 5a3 3 0 0 1 0 6m1 3a6 6 0 0 1 3 5"/>',
    trip: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V4h8v3M3 12h18"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="m16 8-3 5-5 3 3-5z"/>',
    settings: '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="10" cy="18" r="2"/>',
    arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>', plus: '<path d="M5 12h14M12 5v14"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>', info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10h.01"/>'
  };
  const ic = (name) => '<svg class="od-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (paths[name] || '') + '</svg>';
  const S = { view: meta[location.hash.slice(1)] ? location.hash.slice(1) : 'overview', data: null, query: '', filter: 'all', page: 1, size: 8, dialog: null, returnTo: null, settingsDraft: null, ai: null, connection: null, aiBusy: false, saving: false };
  const refresh = () => { S.data = TW.demoAdmin.snapshot(); };
  const find = (kind, id) => S.data[kind].find((x) => x.id === id);
  const owner = (id) => find('users', id) || { nickname: '用户已移除', account: '' };
  const status = (trip) => trip.endDate < today() ? 'past' : trip.startDate <= today() ? 'ongoing' : 'upcoming';
  const badges = { past: ['已结束', 'muted'], ongoing: ['进行中', 'ok'], upcoming: ['待出发', 'warn'], active: ['正常', 'ok'], disabled: ['已停用', 'muted'], published: ['已发布', 'ok'], draft: ['草稿', 'muted'] };
  function badge(key) { const b = badges[key]; return '<span class="badge admin-state-' + b[1] + '">' + b[0] + '</span>'; }
  function toast(text, error) { const e = $('#admin-toast'); e.textContent = text; e.classList.toggle('is-bad', Boolean(error)); e.classList.add('is-on'); clearTimeout(toast.timer); toast.timer = setTimeout(() => e.classList.remove('is-on'), 3000); }
  function navigation() {
    $('#admin-nav').innerHTML = Object.keys(meta).map((key) => '<button type="button" data-nav="' + key + '"' + (S.view === key ? ' aria-current="page"' : '') + '>' + ic(meta[key][2]) + '<span>' + meta[key][0] + '</span>' + (S.data[key] ? '<span class="admin-nav-count">' + S.data[key].length + '</span>' : '') + '</button>').join('');
    $('#admin-crumb').textContent = meta[S.view][0];
  }
  function navigate(view) { if (!meta[view]) return; S.view = view; S.query = ''; S.filter = 'all'; S.page = 1; refresh(); render(); $('#admin-main').focus({ preventScroll: true }); window.scrollTo(0, 0); try { history.replaceState(null, '', '#' + view); } catch (e) {} }
  function heading() { return '<section class="admin-heading"><div><h1 class="h1">' + meta[S.view][0] + '</h1><p>' + meta[S.view][1] + '</p></div>' + (S.view === 'overview' ? '<time>' + esc(new Intl.DateTimeFormat('zh-CN', { dateStyle: 'full' }).format(new Date())) + '</time>' : ['users', 'trips', 'destinations'].includes(S.view) ? '<button type="button" class="btn btn-primary" data-action="new" data-kind="' + S.view + '">' + ic('plus') + '<span>' + ({ users: '添加用户', trips: '新建行程', destinations: '添加目的地' })[S.view] + '</span></button>' : '') + '</section>'; }
  function render() { navigation(); $('#admin-main').innerHTML = heading() + '<div class="admin-notice" role="note">' + ic('info') + '<span>本地管理演示：表内数据保存在当前浏览器，尚未接入服务端管理接口。</span></div>' + (S.view === 'overview' ? overview() : S.view === 'settings' ? settings() : list()); document.title = meta[S.view][0] + ' · 行程有谱管理后台'; }
  function panel(title, body, action) { return '<section class="admin-panel"><header class="admin-panel-head"><h2>' + title + '</h2>' + (action || '') + '</header>' + body + '</section>'; }
  function metric(title, value, caption, view) { return '<button type="button" class="admin-metric" data-nav="' + view + '"><span>' + title + '</span><strong>' + value + '</strong><span>' + caption + '</span></button>'; }
  function distribution() {
    const counts = {};
    S.data.trips.forEach((trip) => { counts[trip.destination] = (counts[trip.destination] || 0) + 1; });
    const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5);
    if (!rows.length) return '<div class="admin-empty"><h3>暂无行程数据</h3><p>添加行程后会显示目的地分布。</p></div>';
    const max = Math.max(...rows.map((r) => r[1]));
    const height = rows.length * 48 + 48;
    const ticks = [...new Set([0, Math.ceil(max / 2), max])];
    return '<div class="admin-panel-body"><svg class="admin-chart" viewBox="0 0 640 ' + height + '" role="img" aria-labelledby="distribution-title distribution-desc"><title id="distribution-title">行程目的地分布</title><desc id="distribution-desc">' + esc(rows.map((r) => r[0] + ' ' + r[1] + ' 段行程').join('，')) + '</desc>' + ticks.map((tick) => '<line class="chart-grid" x1="' + (160 + tick / max * 400) + '" y1="8" x2="' + (160 + tick / max * 400) + '" y2="' + (height - 32) + '"/><text x="' + (160 + tick / max * 400) + '" y="' + (height - 8) + '" text-anchor="middle">' + tick + '</text>').join('') + rows.map((r, index) => { const y = index * 48 + 32; return '<text x="144" y="' + y + '" text-anchor="end"><title>' + esc(r[0]) + '</title>' + esc(r[0].length > 9 ? r[0].slice(0, 8) + '…' : r[0]) + '</text><rect class="chart-bar" x="160" y="' + (y - 16) + '" width="' + (r[1] / max * 400) + '" height="24" rx="2"/><text class="chart-count" x="' + (176 + r[1] / max * 400) + '" y="' + y + '">' + r[1] + '</text>'; }).join('') + '</svg><p class="small muted">按行程数量统计 · 最多显示前 5 个目的地</p></div>';
  }
  function overview() {
    const d = S.data;
    const ongoing = d.trips.filter((x) => status(x) === 'ongoing').length;
    const recent = d.trips.slice().sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt))).slice(0, 5);
    const config = TW.sso.get();
    const recentHTML = recent.length ? '<table class="admin-table"><thead><tr><th>行程</th><th>日期</th><th>状态</th></tr></thead><tbody>' + recent.map((t) => '<tr><td data-label="行程"><button type="button" class="admin-record-title" data-action="details" data-kind="trips" data-id="' + esc(t.id) + '">' + esc(t.title) + '</button><span class="admin-record-sub">' + esc(t.destination) + ' · ' + esc(owner(t.userId).nickname) + '</span></td><td data-label="日期"><span class="admin-date-range"><span>' + t.startDate + '</span><span>至 ' + t.endDate + '</span></span></td><td data-label="状态">' + badge(status(t)) + '</td></tr>').join('') + '</tbody></table>' : '<div class="admin-empty"><h3>暂无行程</h3><p>前往行程管理添加第一段行程。</p></div>';
    const row = (label, value, view) => '<div class="admin-status-row"><span class="od-field"><strong>' + label + '</strong><small>' + value + '</small></span><button type="button" class="link-btn" data-nav="' + view + '">查看' + ic('arrow') + '</button></div>';
    const events = d.events.length ? d.events.slice(0, 6).map((event) => '<div class="admin-event"><p>' + esc(event.label) + '</p><time datetime="' + esc(event.at) + '">' + esc(new Date(event.at).toLocaleString('zh-CN', { hour12: false })) + '</time></div>').join('') : '<p class="small muted">暂无管理操作。修改本地数据后会记录在这里。</p>';
    return '<section class="admin-metrics" aria-label="数据概览">' + metric('用户', d.users.length, d.users.filter((x) => !x.disabled).length + ' 个正常账号', 'users') + metric('行程', d.trips.length, d.trips.filter((x) => status(x) === 'upcoming').length + ' 段待出发', 'trips') + metric('在途行程', ongoing, '按出发和返回日期统计', 'trips') + metric('已发布目的地', d.destinations.filter((x) => x.published !== false).length, d.destinations.filter((x) => x.published === false).length + ' 个草稿', 'destinations') + '</section><div class="admin-overview"><div class="admin-column">' + panel('最近更新的行程', recentHTML, '<button class="link-btn" type="button" data-nav="trips">全部行程' + ic('arrow') + '</button>') + panel('行程目的地分布', distribution()) + '</div><div class="admin-column">' + panel('需要关注', '<div class="admin-panel-body admin-status-list">' + row('SSO 登录入口', config.enabled && config.startUrl ? '已填写授权发起地址' : '尚未配置', 'settings') + row('目的地草稿', d.destinations.filter((x) => x.published === false).length + ' 个待发布', 'destinations') + row('停用账号', d.users.filter((x) => x.disabled).length + ' 个账号', 'users') + '</div>') + panel('最近操作', '<div class="admin-panel-body">' + events + '</div>') + '</div></div>';
  }
  function filtered() {
    const q = S.query.trim().toLowerCase();
    return S.data[S.view].filter((item) => { const key = S.view === 'users' ? item.disabled ? 'disabled' : 'active' : S.view === 'trips' ? status(item) : item.published === false ? 'draft' : 'published'; const text = S.view === 'users' ? [item.nickname, item.account] : S.view === 'trips' ? [item.title, item.destination, owner(item.userId).nickname] : [item.name, item.region, ...(item.tags || [])]; return (S.filter === 'all' || key === S.filter) && (!q || text.join(' ').toLowerCase().includes(q)); });
  }
  function list() {
    const opts = S.view === 'users' ? [['active', '正常'], ['disabled', '已停用']] : S.view === 'trips' ? [['upcoming', '待出发'], ['ongoing', '进行中'], ['past', '已结束']] : [['published', '已发布'], ['draft', '草稿']];
    return '<section class="admin-panel"><div class="admin-filters"><label class="field" for="admin-search"><span class="label">搜索</span><input class="input" id="admin-search" type="search" placeholder="' + ({ users: '昵称或账号', trips: '行程、目的地或用户', destinations: '目的地、地区或标签' })[S.view] + '" value="' + esc(S.query) + '"></label><label class="field" for="admin-filter"><span class="label">状态</span><select class="select" id="admin-filter"><option value="all">全部状态</option>' + opts.map((o) => '<option value="' + o[0] + '"' + (S.filter === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></label><button type="button" class="btn btn-quiet" data-action="clear-filters">清除筛选</button></div><div id="admin-records" aria-live="polite">' + records() + '</div></section>';
  }
  function recordActions(item) { return '<div class="admin-row-actions">' + [['details', '详情'], ['edit', '编辑'], ['remove', '删除']].map((a) => '<button type="button" class="link-btn' + (a[0] === 'remove' ? ' danger' : '') + '" data-action="' + a[0] + '" data-kind="' + S.view + '" data-id="' + esc(item.id) + '">' + a[1] + '</button>').join('') + '</div>'; }
  function records() {
    const all = filtered(); const pages = Math.max(1, Math.ceil(all.length / S.size)); S.page = Math.max(1, Math.min(S.page, pages)); const rows = all.slice((S.page - 1) * S.size, S.page * S.size);
    const headers = S.view === 'users' ? ['用户', '行程', '状态', '操作'] : S.view === 'trips' ? ['行程', '日期', '预算', '状态', '操作'] : ['目的地', '推荐天数', '状态', '操作'];
    const cell = (label, text) => '<td data-label="' + label + '">' + text + '</td>';
    const content = rows.length ? '<table class="admin-table"><caption class="sr-only">' + meta[S.view][0] + '</caption><colgroup><col style="width:32%">' + (headers.length === 5 ? '<col style="width:18%"><col style="width:14%"><col style="width:12%"><col style="width:24%">' : '<col style="width:18%"><col style="width:18%"><col style="width:32%">') + '</colgroup><thead><tr>' + headers.map((h) => '<th scope="col">' + h + '</th>').join('') + '</tr></thead><tbody>' + rows.map((item) => { const name = S.view === 'users' ? item.nickname : S.view === 'trips' ? item.title : item.name; const sub = S.view === 'users' ? item.account : S.view === 'trips' ? item.destination + ' · ' + owner(item.userId).nickname : item.region; const first = '<button type="button" class="admin-record-title" data-action="details" data-kind="' + S.view + '" data-id="' + esc(item.id) + '"><span class="od-clamp-2">' + esc(name) + '</span></button><span class="admin-record-sub">' + esc(sub) + '</span>'; return '<tr>' + cell(headers[0], first) + (S.view === 'users' ? cell('行程', S.data.trips.filter((t) => t.userId === item.id).length + ' 段') + cell('状态', badge(item.disabled ? 'disabled' : 'active')) : S.view === 'trips' ? cell('日期', '<span class="admin-date-range"><span>' + item.startDate + '</span><span>至 ' + item.endDate + '</span></span>') + cell('预算', '<span class="admin-nowrap">' + money(item.budget) + '</span>') + cell('状态', badge(status(item))) : cell('推荐天数', item.suggestedDays + ' 天') + cell('状态', badge(item.published === false ? 'draft' : 'published'))) + cell('操作', recordActions(item)) + '</tr>'; }).join('') + '</tbody></table>' : '<div class="admin-empty"><h3>' + (S.query || S.filter !== 'all' ? '没有匹配的记录' : '还没有记录') + '</h3><p>' + (S.query || S.filter !== 'all' ? '调整关键词或清除筛选后再试。' : '使用页面上方的添加按钮开始。') + '</p></div>';
    return content + '<div class="admin-list-footer"><span>共 ' + all.length + ' 条记录</span><div class="admin-pages"><button type="button" class="btn btn-ghost" data-action="page" data-page="' + (S.page - 1) + '"' + (S.page === 1 ? ' disabled' : '') + '>上一页</button><span>' + S.page + ' / ' + pages + '</span><button type="button" class="btn btn-ghost" data-action="page" data-page="' + (S.page + 1) + '"' + (S.page === pages ? ' disabled' : '') + '>下一页</button></div></div>';
  }
  function renderRecords() { const e = $('#admin-records'); if (e) e.innerHTML = records(); }
  function field(id, label, value, opts) {
    const o = opts || {}; const help = (o.hint ? id + '-hint ' : '') + id + '-error';
    const attrs = ' id="' + id + '" aria-describedby="' + help + '"' + (o.optional ? '' : ' required') + (o.attrs ? ' ' + o.attrs : '');
    const control = o.options ? '<select class="select"' + attrs + '>' + o.options.map((x) => '<option value="' + esc(x.value) + '"' + (String(value) === String(x.value) ? ' selected' : '') + '>' + esc(x.label) + '</option>').join('') + '</select>' : o.textarea ? '<textarea class="textarea" rows="3"' + attrs + '>' + esc(value) + '</textarea>' : '<input class="input" type="' + (o.type || 'text') + '" value="' + esc(value) + '"' + attrs + '>';
    return '<div class="field"><label for="' + id + '">' + label + (o.optional ? ' <span class="muted">（选填）</span>' : ' <span aria-hidden="true">*</span>') + '</label>' + control + (o.hint ? '<p class="hint" id="' + id + '-hint">' + o.hint + '</p>' : '') + '<p class="err" id="' + id + '-error" hidden></p></div>';
  }
  function check(id, label, help, value) { return '<label class="admin-check"><input type="checkbox" id="' + id + '"' + (value ? ' checked' : '') + '><span class="od-field"><strong>' + label + '</strong><small>' + help + '</small></span></label>'; }
  function settings() {
    const cfg = S.settingsDraft || TW.sso.get();
    return '<div class="admin-settings">' + panel('SSO 登录入口', '<div class="admin-panel-body">' + check('sso-enabled', '开启统一认证入口', '登录页会显示已配置的认证入口。', cfg.enabled) + field('sso-name', '认证名称', cfg.organization, { attrs: 'maxlength="40" autocomplete="organization"' }) + field('sso-url', '授权发起地址', cfg.startUrl, { optional: true, type: 'url', attrs: 'placeholder="https://login.example.com/authorize"', hint: '填写后端提供的完整地址。保存只影响本浏览器的登录入口。' }) + '<p class="admin-settings-note">真实 SSO 登录还需要服务端完成授权回调及会话建立，此处仅配置跳转入口。</p><p id="sso-error" class="err" role="alert" hidden></p><div class="admin-settings-actions"><button type="button" class="btn btn-primary" data-action="save-sso">保存登录入口</button><button type="button" class="btn btn-quiet" data-action="undo-sso">撤销修改</button></div></div>') + '<div class="admin-column">' + panel('AI 服务状态', '<div class="admin-panel-body" id="admin-ai-status">' + aiStatusHTML() + '</div>', '<button type="button" class="link-btn" data-action="refresh-ai">刷新状态</button>') + panel('接入范围', '<div class="admin-panel-body"><p class="admin-settings-note">用户、行程和目的地的管理操作目前只应用于本地演示。前台已有的个人行程接口仍按原方式连接服务端。</p></div>') + '</div></div>';
  }
  function aiStatusHTML() {
    if (S.aiBusy) return '<p role="status" class="small muted">正在读取 AI 服务状态…</p>';
    if (!S.connection || S.connection.mode === 'demo') return '<div class="od-field"><strong>本地示例生成</strong><span class="small muted">根据已发布的目的地目录生成示例，不调用大模型。</span></div><span class="badge admin-state-' + (S.data.destinations.some((d) => d.published !== false) ? 'ok' : 'warn') + '">' + (S.data.destinations.some((d) => d.published !== false) ? '演示可用' : '请先发布目的地') + '</span>';
    if (!S.ai) return '<p class="small muted">前台服务已连接。请先在前台登录，再读取当前账号的 AI 服务状态。</p>';
    return '<div class="od-field"><strong>' + (S.ai.configured ? '服务端已配置' : '服务端未配置') + '</strong><span class="small muted">' + esc(S.ai.model || '尚无模型信息') + '</span></div>';
  }
  async function readAI() { S.aiBusy = true; const el = $('#admin-ai-status'); if (el) el.innerHTML = aiStatusHTML(); try { if (S.connection && S.connection.mode === 'remote' && TW.session()) S.ai = await TW.get('/api/ai/status'); } catch (e) { S.ai = null; toast(e.message || '暂时无法读取状态', true); } finally { S.aiBusy = false; const target = $('#admin-ai-status'); if (target) target.innerHTML = aiStatusHTML(); } }
  function head(title, subtitle) { return '<div class="dlg-head"><div class="od-fill"><h2 id="admin-dialog-title">' + esc(title) + '</h2>' + (subtitle ? '<p>' + esc(subtitle) + '</p>' : '') + '</div><button type="button" class="icon-btn" data-action="close-dialog" aria-label="关闭">' + ic('close') + '</button></div>'; }
  function showDialog(title, body, footer, subtitle) {
    const d = $('#admin-dialog');
    if (!d.open) { const a = document.activeElement; S.returnTo = { element: a, action: a && a.dataset.action, kind: a && a.dataset.kind, id: a && a.dataset.id }; }
    d.innerHTML = head(title, subtitle) + '<div class="dlg-body">' + body + '</div><div class="dlg-foot">' + footer + '</div>';
    if (!d.open) d.showModal();
    requestAnimationFrame(() => { const first = $('.dlg-body input, .dlg-body select, .dlg-body textarea, .dlg-foot .btn-primary, .dlg-foot .btn-quiet', d); if (first) first.focus(); });
  }
  function closeDialog() { const d = $('#admin-dialog'); if (d.open) d.close(); }
  const closeButton = '<button type="button" class="btn btn-quiet" data-action="close-dialog">取消</button>';
  function showDetails(kind, id) {
    refresh(); const item = find(kind, id); if (!item) return toast('记录已不存在，请刷新列表', true);
    S.dialog = { mode: 'details', kind, id };
    const pair = (label, value) => '<li><small>' + label + '</small><span class="admin-detail-copy">' + esc(value == null || value === '' ? '未填写' : value) + '</span></li>';
    let body = '';
    if (kind === 'users') {
      body = '<ul class="admin-detail-list">' + pair('昵称', item.nickname) + pair('账号', item.account) + pair('状态', item.disabled ? '已停用' : '正常') + '</ul><h3 class="h3">关联行程</h3>';
      const trips = S.data.trips.filter((t) => t.userId === id);
      body += trips.length ? '<ul class="admin-detail-list">' + trips.map((t) => '<li><span>' + esc(t.title) + '</span><small>' + esc(t.destination) + ' · ' + t.startDate + ' 至 ' + t.endDate + '</small></li>').join('') + '</ul>' : '<p class="small muted">该用户还没有行程。</p>';
    } else if (kind === 'trips') {
      body = '<ul class="admin-detail-list">' + pair('行程', item.title) + pair('目的地', item.destination) + pair('所属用户', owner(item.userId).nickname) + pair('出行日期', item.startDate + ' 至 ' + item.endDate) + pair('预算', money(item.budget)) + pair('备注', item.note) + '</ul><h3 class="h3">每日安排</h3>';
      const acts = (item.activities || []).slice().sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || String(a.time || '').localeCompare(String(b.time || '')));
      body += acts.length ? '<ul class="admin-detail-list">' + acts.map((a) => '<li><small>' + esc([a.date, a.time].filter(Boolean).join(' · ')) + '</small><span>' + esc(a.title) + '</span>' + (a.note ? '<span class="admin-detail-copy">' + esc(a.note) + '</span>' : '') + '</li>').join('') + '</ul>' : '<p class="small muted">尚未添加安排。</p>';
      body += '<p class="small muted">待办 ' + (item.todos || []).length + ' 项 · 行李 ' + (item.packing || []).length + ' 项 · 预订 ' + (item.bookings || []).length + ' 条</p>';
    } else {
      body = '<ul class="admin-detail-list">' + pair('目的地', item.name) + pair('所属地区', item.region) + pair('介绍', item.summary) + pair('最佳季节', item.bestSeason) + pair('建议天数', item.suggestedDays + ' 天') + pair('标签', (item.tags || []).join('、')) + pair('发布状态', item.published === false ? '草稿' : '已发布') + pair('推荐亮点', (item.highlights || []).join('、')) + '</ul>';
    }
    showDialog('记录详情', body, '<button type="button" class="btn btn-quiet" data-action="close-dialog">关闭</button><button type="button" class="btn btn-primary" data-action="edit" data-kind="' + kind + '" data-id="' + esc(id) + '">编辑记录</button>');
  }
  function showEditor(kind, id) {
    refresh(); const item = id ? find(kind, id) : {}; if (!item) return toast('记录已不存在，请刷新列表', true);
    if (kind === 'trips' && !S.data.users.length) return toast('请先在用户管理中添加一个用户', true);
    S.dialog = { mode: 'edit', kind, id: id || null };
    let fields = '';
    if (kind === 'users') {
      fields = field('edit-nickname', '昵称', item.nickname, { attrs: 'maxlength="20" autocomplete="nickname"' }) + field('edit-account', '账号', item.account, { attrs: 'maxlength="100" autocomplete="off"', hint: '使用手机号或邮箱。' }) + (!id ? field('edit-password', '初始密码', '', { type: 'password', attrs: 'minlength="6" autocomplete="new-password"', hint: '至少 6 位，仅用于本地演示账号。' }) : '') + check('edit-disabled', '停用账号', '停用后不能登录，现有登录会话也会失效。', item.disabled);
    } else if (kind === 'trips') {
      fields = field('edit-title', '行程名称', item.title, { attrs: 'maxlength="100"' }) + field('edit-user', '所属用户', item.userId || S.data.users[0].id, { options: S.data.users.map((u) => ({ value: u.id, label: u.nickname + ' · ' + u.account + (u.disabled ? '（已停用）' : '') })) }) + field('edit-destination', '目的地', item.destination, { attrs: 'maxlength="80"' }) + '<div class="form-grid">' + field('edit-start', '出发日期', item.startDate || today(), { type: 'date' }) + field('edit-end', '返回日期', item.endDate || today(), { type: 'date' }) + '</div>' + field('edit-budget', '预算（元）', item.budget, { optional: true, type: 'number', attrs: 'min="0.01" step="0.01" inputmode="decimal"' }) + field('edit-note', '行程备注', item.note, { optional: true, textarea: true, attrs: 'maxlength="2000"' });
    } else {
      fields = '<div class="form-grid">' + field('edit-name', '目的地名称', item.name, { attrs: 'maxlength="40"' }) + field('edit-region', '所属地区', item.region, { attrs: 'maxlength="80"' }) + '</div>' + field('edit-summary', '目的地介绍', item.summary, { textarea: true, attrs: 'maxlength="1000"' }) + '<div class="form-grid">' + field('edit-season', '最佳季节', item.bestSeason, { optional: true, attrs: 'maxlength="100"' }) + field('edit-days', '建议天数', item.suggestedDays || 3, { type: 'number', attrs: 'min="1" max="14" step="1"' }) + '</div>' + field('edit-tags', '标签', (item.tags || []).join('、'), { optional: true, attrs: 'maxlength="120"', hint: '用顿号或逗号分隔，最多 8 个标签。' }) + check('edit-published', '发布到目的地目录', '关闭后作为草稿保存，前台不再展示。', id ? item.published !== false : false);
    }
    showDialog((id ? '编辑' : '添加') + ({ users: '用户', trips: '行程', destinations: '目的地' })[kind], '<div id="admin-form-error" class="alert alert-bad admin-error-summary" role="alert" hidden></div>' + fields, closeButton + '<button type="button" class="btn btn-primary" data-action="save-record">保存</button>', '只修改当前浏览器内的演示数据');
  }
  const inputValue = (id) => { const el = $('#' + id); return el ? el.value.trim() : ''; };
  const isDate = (value) => /^d{4}-d{2}-d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
  function collect() {
    const d = S.dialog; const value = { id: d.id }; const errors = {};
    const required = (id, key, label) => { value[key] = inputValue(id); if (!value[key]) errors[id] = '请填写' + label; };
    if (d.kind === 'users') {
      required('edit-nickname', 'nickname', '昵称'); required('edit-account', 'account', '账号');
      if (value.nickname.length > 20) errors['edit-nickname'] = '昵称不能超过 20 个字';
      if (value.account && !/^1d{10}$/.test(value.account) && !/^[^s@]+@[^s@]+.[^s@]+$/.test(value.account)) errors['edit-account'] = '请输入有效的手机号或邮箱';
      if (S.data.users.some((u) => u.id !== d.id && u.account.toLowerCase() === value.account.toLowerCase())) errors['edit-account'] = '该账号已存在，请更换';
      if (!d.id) { value.password = inputValue('edit-password'); if (value.password.length < 6) errors['edit-password'] = '初始密码至少需要 6 位'; }
      value.disabled = $('#edit-disabled').checked;
    } else if (d.kind === 'trips') {
      required('edit-title', 'title', '行程名称'); required('edit-destination', 'destination', '目的地');
      value.userId = inputValue('edit-user'); value.startDate = inputValue('edit-start'); value.endDate = inputValue('edit-end');
      if (!isDate(value.startDate)) errors['edit-start'] = '请选择有效的出发日期';
      if (!isDate(value.endDate)) errors['edit-end'] = '请选择有效的返回日期';
      else if (isDate(value.startDate) && value.endDate < value.startDate) errors['edit-end'] = '返回日期不能早于出发日期';
      if (!find('users', value.userId)) errors['edit-user'] = '请选择所属用户';
      const budget = inputValue('edit-budget'); value.budget = budget ? Number(budget) : null;
      if (budget && (!Number.isFinite(value.budget) || value.budget <= 0)) errors['edit-budget'] = '预算需为大于 0 的数字';
      value.note = inputValue('edit-note');
    } else {
      required('edit-name', 'name', '目的地名称'); required('edit-region', 'region', '所属地区'); required('edit-summary', 'summary', '目的地介绍');
      if (value.name.length > 40) errors['edit-name'] = '名称不能超过 40 个字';
      if (S.data.destinations.some((x) => x.id !== d.id && x.name === value.name)) errors['edit-name'] = '该目的地已存在';
      value.bestSeason = inputValue('edit-season'); value.suggestedDays = Number(inputValue('edit-days'));
      if (!Number.isInteger(value.suggestedDays) || value.suggestedDays < 1 || value.suggestedDays > 14) errors['edit-days'] = '建议天数需为 1 至 14 的整数';
      value.tags = inputValue('edit-tags').split(/[、,，]/).map((v) => v.trim()).filter(Boolean);
      if (value.tags.length > 8) errors['edit-tags'] = '最多填写 8 个标签';
      value.published = $('#edit-published').checked;
    }
    return { value, errors };
  }
  function fieldError(id, message) { const el = $('#' + id); const feedback = $('#' + id + '-error'); if (el) { if (message) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid'); } if (feedback) { feedback.textContent = message || ''; feedback.hidden = !message; } }
  function showErrors(errors, message) {
    $$('#admin-dialog [id^="edit-"]').filter((el) => /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)).forEach((el) => fieldError(el.id, errors[el.id]));
    const summary = $('#admin-form-error'); summary.hidden = false; summary.innerHTML = '<strong>' + esc(message || '请修正以下内容') + '</strong>' + Object.entries(errors).map(([id, text]) => '<button type="button" class="link-btn" data-action="focus-field" data-target="' + id + '">' + esc(text) + '</button>').join('');
    const target = Object.keys(errors)[0]; if (target) $('#' + target).focus();
  }
  function saveRecord() {
    if (S.saving || !S.dialog || S.dialog.mode !== 'edit') return;
    const form = collect(); if (Object.keys(form.errors).length) return showErrors(form.errors);
    S.saving = true;
    try { const method = { users: 'saveUser', trips: 'saveTrip', destinations: 'saveDestination' }[S.dialog.kind]; TW.demoAdmin[method](form.value); refresh(); render(); closeDialog(); toast('已保存到本地演示数据'); }
    catch (e) { showErrors({}, e.message || '保存失败，请重试'); }
    finally { S.saving = false; }
  }
  function confirmRemove(kind, id) {
    refresh(); const item = find(kind, id); if (!item) return toast('记录已不存在', true);
    S.dialog = { mode: 'remove', kind, id };
    const name = item.nickname || item.title || item.name;
    const consequence = kind === 'users' ? '该用户的全部本地行程、收藏和登录会话会一并删除。' : kind === 'trips' ? '行程中的安排、待办、预订、花费和日记会一并删除。' : '目的地会从演示目录和收藏中移除，已创建的行程保留。';
    showDialog('确认删除', '<p class="admin-detail-copy">删除“' + esc(name) + '”？</p><p class="small muted">' + consequence + ' 此操作无法撤销。</p><p class="err" role="alert" id="admin-remove-error" hidden></p>', closeButton + '<button type="button" class="btn btn-danger" data-action="confirm-remove">确认删除</button>');
  }
  function removeRecord() {
    const d = S.dialog; if (!d || d.mode !== 'remove') return;
    try { TW.demoAdmin[({ users: 'removeUser', trips: 'removeTrip', destinations: 'removeDestination' })[d.kind]](d.id); refresh(); render(); closeDialog(); toast('已删除本地记录'); }
    catch (e) { const el = $('#admin-remove-error'); el.textContent = e.message || '删除失败，请重试'; el.hidden = false; }
  }
  function draftSSO() { S.settingsDraft = { enabled: $('#sso-enabled').checked, organization: inputValue('sso-name'), startUrl: inputValue('sso-url') }; }
  function saveSSO() {
    draftSSO(); const errors = {};
    if (!S.settingsDraft.organization) errors['sso-name'] = '请填写认证名称';
    if (S.settingsDraft.enabled && !S.settingsDraft.startUrl) errors['sso-url'] = '开启入口前，请填写后端提供的授权地址';
    ['sso-name', 'sso-url'].forEach((id) => fieldError(id, errors[id]));
    if (Object.keys(errors).length) { $('#' + Object.keys(errors)[0]).focus(); return; }
    try { TW.sso.save(S.settingsDraft); S.settingsDraft = null; render(); $('#sso-name').focus(); toast('SSO 登录入口已保存'); }
    catch (e) { const el = $('#sso-error'); el.textContent = e.message || '保存失败'; el.hidden = false; }
  }
  function applyTheme(value) { const mode = ['light', 'dark'].includes(value) ? value : 'system'; if (mode === 'system') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', mode); $('#admin-theme').value = mode; }
  document.addEventListener('click', (event) => {
    const nav = event.target.closest('[data-nav]');
    if (nav) { navigate(nav.dataset.nav); if (matchMedia('(max-width:767px)').matches) { $('#admin-sidebar').dataset.open = 'false'; $('#admin-menu-toggle').setAttribute('aria-expanded', 'false'); } return; }
    const button = event.target.closest('[data-action]'); if (!button || button.disabled) return; event.preventDefault();
    const { action, kind, id } = button.dataset;
    if (action === 'new') showEditor(kind);
    else if (action === 'details') showDetails(kind, id);
    else if (action === 'edit') showEditor(kind, id);
    else if (action === 'remove') confirmRemove(kind, id);
    else if (action === 'close-dialog') closeDialog();
    else if (action === 'save-record') saveRecord();
    else if (action === 'confirm-remove') removeRecord();
    else if (action === 'focus-field') { const el = $('#' + button.dataset.target); if (el) el.focus(); }
    else if (action === 'clear-filters') { S.query = ''; S.filter = 'all'; S.page = 1; $('#admin-search').value = ''; $('#admin-filter').value = 'all'; renderRecords(); $('#admin-search').focus(); }
    else if (action === 'page') { S.page = Number(button.dataset.page); renderRecords(); const next = $$('#admin-records [data-action="page"]').find((el) => !el.disabled); if (next) next.focus(); }
    else if (action === 'save-sso') saveSSO();
    else if (action === 'undo-sso') { S.settingsDraft = null; render(); $('#sso-name').focus(); }
    else if (action === 'refresh-ai') readAI();
    else if (action === 'toggle-nav') { const sidebar = $('#admin-sidebar'); const open = sidebar.dataset.open !== 'true'; sidebar.dataset.open = String(open); button.setAttribute('aria-expanded', String(open)); }
  });
  document.addEventListener('input', (event) => {
    const el = event.target; if (el.id === 'admin-search') { S.query = el.value; S.page = 1; renderRecords(); }
    if (el.id.startsWith('sso-') && $('#sso-enabled')) draftSSO();
    if (el.id.startsWith('edit-')) el.dataset.dirty = 'true';
  });
  document.addEventListener('change', (event) => {
    const el = event.target; if (el.id === 'admin-filter') { S.filter = el.value; S.page = 1; renderRecords(); }
    else if (el.id === 'admin-theme') { TW.store.set('tw.theme', el.value); applyTheme(el.value); }
    else if (el.id.startsWith('sso-') && $('#sso-enabled')) draftSSO();
  });
  document.addEventListener('focusout', (event) => { const el = event.target; if (S.dialog && S.dialog.mode === 'edit' && el.dataset.dirty && el.id.startsWith('edit-') && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) fieldError(el.id, collect().errors[el.id]); });
  document.addEventListener('keydown', (event) => { if (event.key !== 'Enter' || event.isComposing || !/^(INPUT|SELECT)$/.test(event.target.tagName)) return; if ($('#admin-dialog').open && S.dialog && S.dialog.mode === 'edit') { event.preventDefault(); saveRecord(); } else if (event.target.id.startsWith('sso-')) { event.preventDefault(); saveSSO(); } });
  $('#admin-dialog').addEventListener('click', (event) => { if (event.target === $('#admin-dialog')) closeDialog(); });
  $('#admin-dialog').addEventListener('close', () => {
    const prior = S.returnTo; S.returnTo = null; S.dialog = null; $('#admin-dialog').innerHTML = '';
    requestAnimationFrame(() => { if ($('#admin-dialog').open) return; let target = prior && prior.element && prior.element.isConnected ? prior.element : null; if (!target && prior && prior.id) target = $$('[data-action]').find((el) => el.dataset.action === prior.action && el.dataset.kind === prior.kind && el.dataset.id === prior.id); (target || $('#admin-main .btn-primary') || $('#admin-main')).focus({ preventScroll: true }); });
  });
  window.addEventListener('hashchange', () => { const view = location.hash.slice(1); if (meta[view] && view !== S.view) navigate(view); });
  window.addEventListener('storage', (event) => { if (event.key === 'tw.demo.changed' && !$('#admin-dialog').open) { refresh(); if (['users', 'trips', 'destinations'].includes(S.view)) { navigation(); renderRecords(); } else render(); } else if (event.key === 'tw.theme') applyTheme(TW.store.get('tw.theme')); });
  refresh(); applyTheme(TW.store.get('tw.theme')); render();
  TW.connect().then((connection) => { S.connection = connection; if (S.view === 'settings') readAI(); }).catch(() => {});
})();

