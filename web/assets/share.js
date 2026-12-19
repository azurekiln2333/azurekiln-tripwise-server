/* Share only an explicit, public snapshot. Never serialize a trip object or session into a URL. */
(function () {
  'use strict';
  const $ = (selector, scope) => (scope || document).querySelector(selector);
  const esc = (value) => String(value == null ? '' : value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const types = { sightseeing: '观光', location: '地点', transport: '交通', food: '美食', hotel: '住宿', shopping: '购物', free: '自由活动' };
  const icon = (name) => '<svg class="od-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ({ close: '<path d="m6 6 12 12M18 6 6 18"/>', copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>', share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 10.5 6.8-4m-6.8 7 6.8 4"/>' })[name] + '</svg>';
  const validDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
  function text(value, limit, label, required) {
    if (value == null && !required) return '';
    if (typeof value !== 'string' || value.length > limit || (required && !value.trim())) throw new Error(label + '为空或过长，无法放入分享链接');
    return value.trim();
  }
  function normalize(raw) {
    if (!raw || raw.v !== 1 || !Number.isInteger(raw.c) || raw.c < 1 || raw.c > 366) throw new Error('分享内容格式无效，或行程超过 366 天');
    const out = { v: 1, t: text(raw.t, 100, '行程名称', true), d: text(raw.d, 80, '目的地', true), c: raw.c, a: [] };
    if (raw.s != null || raw.e != null) {
      if (!validDate(raw.s) || !validDate(raw.e) || raw.e < raw.s || Math.round((Date.parse(raw.e) - Date.parse(raw.s)) / 86400000) + 1 !== raw.c) throw new Error('分享的出行日期无效');
      out.s = raw.s; out.e = raw.e;
    }
    if (!Array.isArray(raw.a) || raw.a.length > 200) throw new Error('一次最多分享 200 项安排，请精简安排或取消公开每日安排');
    out.a = raw.a.map((row) => {
      if (!Array.isArray(row) || !Number.isInteger(row[0]) || row[0] < 0 || row[0] > 3660) throw new Error('每日安排的天数格式无效');
      const time = text(row[1], 5, '安排时间');
      if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('安排时间格式无效');
      return [row[0], time, text(row[2], 160, '安排标题', true), Object.prototype.hasOwnProperty.call(types, row[3]) ? row[3] : 'free', text(row[4], 1000, '安排备注')];
    }).sort((a, b) => a[0] - b[0] || (a[1] || '99:99').localeCompare(b[1] || '99:99'));
    out.p = raw.p === true;
    if (raw.n) out.n = text(raw.n, 2000, '行程备注');
    if (raw.b != null) { if (typeof raw.b !== 'number' || !Number.isFinite(raw.b) || raw.b <= 0 || raw.b > 1e12) throw new Error('分享的总预算无效'); out.b = raw.b; }
    return out;
  }
  function encode(snapshot) {
    const bytes = new TextEncoder().encode(JSON.stringify(snapshot));
    let binary = ''; for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function decode(value) {
    if (!value || value.length > 30000 || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('分享链接不完整或过长，请向分享者重新索取');
    const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4));
    const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
    return normalize(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
  }
  const dateAt = (start, day) => new Date(Date.parse(start) + day * 86400000).toISOString().slice(0, 10);
  const displayDate = (iso) => new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'short', timeZone: 'UTC' }).format(new Date(iso));
  function article(snapshot, preview) {
    const prefix = preview ? 'preview-day-' : 'shared-day-';
    const rows = (items) => '<ol class="share-activities">' + items.map((row) => '<li><span class="share-activity-time">' + esc(row[1] || '时间待定') + '</span><div class="od-field share-activity-copy"><span class="share-activity-title">' + esc(row[2]) + '</span><span class="share-activity-type">' + types[row[3]] + '</span>' + (row[4] ? '<p>' + esc(row[4]) + '</p>' : '') + '</div></li>').join('') + '</ol>';
    let days = '';
    if (snapshot.p) {
      for (let i = 0; i < snapshot.c; i++) { const entries = snapshot.a.filter((a) => a[0] === i); days += '<section class="share-day" id="' + prefix + i + '" aria-labelledby="' + prefix + i + '-title"><header><h2 id="' + prefix + i + '-title" tabindex="-1">第 ' + (i + 1) + ' 天</h2>' + (snapshot.s ? '<time datetime="' + dateAt(snapshot.s, i) + '">' + displayDate(dateAt(snapshot.s, i)) + '</time>' : '') + '</header>' + (entries.length ? rows(entries) : '<p class="share-day-empty">这一天暂未安排活动</p>') + '</section>'; }
      const outside = snapshot.a.filter((a) => a[0] >= snapshot.c);
      if (outside.length) days += '<section class="share-day"><header><h2>日期范围外的安排</h2></header>' + rows(outside.map((a) => [a[0], a[1], '第 ' + (a[0] + 1) + ' 天 · ' + a[2], a[3], a[4]])) + '</section>';
    } else days = '<section class="share-day"><h2>每日安排未公开</h2><p class="share-day-empty">分享者仅公开了这段旅行的基本信息。</p></section>';
    return '<article class="share-article"><header class="share-heading"><span class="share-kicker">行程分享 <span aria-hidden="true">/</span> 只读</span><h1>' + esc(snapshot.t) + '</h1><p class="share-destination">' + esc(snapshot.d) + '</p><div class="share-facts"><span>' + snapshot.c + ' 天行程</span>' + (snapshot.s ? '<span>' + snapshot.s + ' 至 ' + snapshot.e + '</span>' : '<span>出行日期未公开</span>') + (snapshot.b ? '<span>总预算 ¥' + Number(snapshot.b).toLocaleString('zh-CN', { maximumFractionDigits: 2 }) + '</span>' : '') + '</div>' + (snapshot.n ? '<p class="share-intro">' + esc(snapshot.n) + '</p>' : '') + '</header>' + (snapshot.p && snapshot.c > 1 ? '<nav class="share-day-nav od-rail" aria-label="跳转到某一天">' + Array.from({ length: snapshot.c }, (_, i) => '<button type="button" data-share-day="' + prefix + i + '">第 ' + (i + 1) + ' 天</button>').join('') + '</nav>' : '') + '<div class="share-days">' + days + '</div><footer class="share-footnote"><p>这是分享时保存的行程副本，可能与后续安排不同。</p><p>由分享者提供内容，出发前请自行确认营业时间、交通与预订信息。</p></footer></article>';
  }
  let source = null; let current = null; let returnTo = null; let dialog = null; let generation = 0;
  function notify(message, error) { const el = $('#share-message'); if (el) { el.textContent = message; el.classList.toggle('err', Boolean(error)); } }
  const checkbox = (key, title, helper, checked) => '<label class="share-option"><input type="checkbox" id="share-' + key + '"' + (checked ? ' checked' : '') + '><span class="od-field"><strong>' + title + '</strong><small>' + helper + '</small></span></label>';
  function mount() {
    if (dialog) return;
    dialog = document.createElement('dialog'); dialog.className = 'dlg share-dialog'; dialog.id = 'share-dialog'; dialog.setAttribute('aria-labelledby', 'share-title'); document.body.appendChild(dialog);
    dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => { generation++; source = null; current = null; dialog.innerHTML = ''; const target = returnTo && returnTo.isConnected ? returnTo : $('[data-act="share-trip"]') || $('#main'); returnTo = null; if (target) target.focus({ preventScroll: true }); });
    dialog.addEventListener('change', (event) => { if (event.target.id.startsWith('share-')) update(); });
    dialog.addEventListener('input', (event) => { if (event.target.id === 'share-base') update(); });
    dialog.addEventListener('keydown', (event) => { if (event.key === 'Enter' && event.target.id === 'share-base' && !event.isComposing) { event.preventDefault(); update(); } });
  }
  function snapshot() {
    const includePlan = $('#share-plan').checked; const notes = $('#share-notes').checked;
    const out = { v: 1, t: source.title, d: source.destination, c: Math.round((Date.parse(source.endDate) - Date.parse(source.startDate)) / 86400000) + 1, p: includePlan, a: [] };
    if ($('#share-dates').checked) { out.s = source.startDate; out.e = source.endDate; }
    if (includePlan) out.a = (source.activities || []).map((a) => [a.dayIndex, a.time || '', a.title, a.type || 'free', notes ? a.note || '' : '']);
    if (notes && source.note) out.n = source.note;
    if ($('#share-budget').checked && source.budget != null) out.b = Number(source.budget);
    return normalize(out);
  }
  function update() {
    if (!source || !dialog || !dialog.open) return;
    generation++; current = null; notify('');
    try {
      const data = snapshot(); const base = $('#share-base').value.trim();
      const url = new URL('share.html', base || document.baseURI);
      if (!['https:', 'http:', 'file:'].includes(url.protocol) || url.username || url.password) throw new Error('请填写完整的网页首页地址，例如 https://trip.example.com/index.html');
      url.search = ''; url.hash = 's=' + encode(data);
      if (url.href.length > 30000) throw new Error('分享链接太长，请先取消公开备注，或取消公开每日安排后再试');
      current = { data, url: url.href };
      const link = $('#share-link'); link.value = current.url;
      $('#share-open').href = current.url; $('#share-open').removeAttribute('aria-disabled'); $('#share-open').removeAttribute('tabindex');
      $('#share-copy').disabled = false; $('#share-preview-toggle').disabled = false; const native = $('#share-native'); if (native) native.disabled = false;
      const local = url.protocol === 'file:' || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
      $('#share-hosting').textContent = local ? '当前是本机地址，其他人通常无法打开。将整个项目部署为可访问的网站，再填写部署后的首页地址即可分享。' : '请确认此地址已公开部署，且包含 share.html 和 assets 目录。预览环境的地址不一定能让其他人访问。';
      $('#share-length').textContent = '链接包含所选内容的副本' + (current.url.length > 8000 ? '，链接较长，发送时请保持完整' : '');
      const preview = $('#share-preview'); if (!preview.hidden) preview.innerHTML = article(data, true);
    } catch (e) {
      $('#share-link').value = ''; $('#share-open').removeAttribute('href'); $('#share-open').setAttribute('aria-disabled', 'true'); $('#share-open').setAttribute('tabindex', '-1'); $('#share-copy').disabled = true; $('#share-preview-toggle').disabled = true; const native = $('#share-native'); if (native) native.disabled = true; $('#share-preview').innerHTML = ''; $('#share-length').textContent = ''; notify(e.message || '暂时无法生成分享链接', true);
    }
  }
  function open(trip, trigger) {
    mount(); returnTo = trigger || document.activeElement; source = JSON.parse(JSON.stringify(trip));
    const base = location.protocol === 'http:' || location.protocol === 'https:' ? location.origin + '/'
      : window.TW ? TW.store.get('tw.share.base.v1') || document.baseURI : document.baseURI;
    dialog.innerHTML = '<div class="dlg-head"><div class="od-fill"><h2 id="share-title">分享行程</h2><p>先选择公开内容，再预览分享页。</p></div><button type="button" class="icon-btn" data-share-act="close" aria-label="关闭分享窗口">' + icon('close') + '</button></div><div class="dlg-body"><div class="share-selection">' + checkbox('dates', '出行日期', '显示具体的出发和返回日期', true) + checkbox('plan', '每日安排', '公开时间和活动标题，请留意住宿地点等信息', true) + checkbox('notes', '行程与安排备注', '备注可能含有私人信息，建议检查后再公开', false) + checkbox('budget', '总预算', '只显示总预算，不包含花费明细', false) + '</div><p class="share-privacy">预订及确认号、花费明细、日记、同行人和账号信息始终不包含在此链接中。</p><details class="share-deployment"><summary>本地演示如何分享给别人？</summary><p>需要先将整个项目部署到可访问的网站。可在下方填入部署后的首页地址，生成对应的分享链接。</p><label class="field" for="share-base"><span>已部署的首页地址（选填）</span><input class="input" type="url" id="share-base" value="' + esc(base) + '" placeholder="https://trip.example.com/index.html" aria-describedby="share-hosting share-message"></label></details><p class="hint" id="share-hosting"></p><div class="field"><label for="share-link">分享链接</label><input class="input share-link" id="share-link" type="text" readonly spellcheck="false" aria-describedby="share-length share-message"><p class="hint" id="share-length"></p></div><p class="share-privacy">任何拿到链接的人都能查看。链接是内容副本，之后修改或删除原行程不会撤回已发出的链接。</p><p id="share-message" class="hint" role="status" aria-live="polite"></p><div class="share-preview-actions"><button type="button" class="link-btn" id="share-preview-toggle" data-share-act="preview" aria-controls="share-preview" aria-expanded="false">预览公开内容</button><a class="link-btn" id="share-open" target="_blank" rel="noopener noreferrer">新窗口打开分享页</a></div><section class="share-preview" id="share-preview" aria-label="分享内容预览" hidden></section></div><div class="dlg-foot"><button type="button" class="btn btn-quiet" data-share-act="close">完成</button>' + (typeof navigator.share === 'function' ? '<button type="button" class="btn btn-ghost" id="share-native" data-share-act="native">系统分享</button>' : '') + '<button type="button" class="btn btn-primary" id="share-copy" data-share-act="copy">' + icon('copy') + '<span>复制链接</span></button></div>';
    dialog.showModal(); update(); $('#share-dates').focus();
  }
  async function copyLink(value, element, publicPage) {
    try { if (!navigator.clipboard || !window.isSecureContext) throw new Error('clipboard_unavailable'); await navigator.clipboard.writeText(value); if (publicPage) $('#shared-message').textContent = '分享链接已复制'; else if (dialog && dialog.open && current && current.url === value) notify('分享链接已复制'); }
    catch (e) { if (!publicPage && (!dialog || !dialog.open)) return; const field = element || $('#share-link'); if (field) { field.hidden = false; field.value = value; field.focus(); field.select(); field.setSelectionRange(0, value.length); } const message = '浏览器限制自动复制，已选中链接，请手动复制。'; if (publicPage) $('#shared-message').textContent = message; else notify(message); }
  }
  document.addEventListener('click', async (event) => {
    const day = event.target.closest('[data-share-day]');
    if (day) { const section = document.getElementById(day.dataset.shareDay); if (section) { section.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); const title = $('h2', section); if (title) title.focus({ preventScroll: true }); } return; }
    const button = event.target.closest('[data-share-act]'); if (!button || button.disabled) return;
    const action = button.dataset.shareAct;
    if (action === 'copy-public') { await copyLink(location.href, $('#shared-link'), true); return; }
    if (action === 'close') { if (dialog && dialog.open) dialog.close(); return; }
    if (!current || !dialog || !dialog.open) return;
    if (action === 'preview') { const el = $('#share-preview'); el.hidden = !el.hidden; if (!el.hidden) el.innerHTML = article(current.data, true); button.setAttribute('aria-expanded', String(!el.hidden)); button.textContent = el.hidden ? '预览公开内容' : '收起预览'; }
    else if (action === 'copy') { if (window.TW) TW.store.set('tw.share.base.v1', $('#share-base').value.trim()); await copyLink(current.url); }
    else if (action === 'native' && navigator.share) { const ticket = generation; const value = current.url; try { await navigator.share({ title: current.data.t, text: '查看这段旅行的行程安排', url: value }); if (ticket === generation && dialog.open) notify('已交给系统分享'); } catch (e) { if (e.name !== 'AbortError' && ticket === generation && dialog.open) notify('系统分享未完成，可以使用复制链接。', true); } }
  });
  function loadShared() {
    const main = $('#shared-main'); if (!main) return;
    try {
      const value = new URLSearchParams(location.hash.slice(1)).get('s');
      if (!value) { main.innerHTML = '<section class="share-unavailable"><span class="share-kicker">行程分享</span><h1>从一段行程开始分享</h1><p>在行程详情页点击“分享”，选择公开内容后复制链接。完整的分享链接会直接显示每日安排。</p><a class="btn btn-primary" href="/">打开我的行程</a></section>'; $('#shared-tools').hidden = true; document.title = '行程分享 · 行程有谱'; return; }
      const data = decode(value); main.innerHTML = article(data, false); document.title = data.t + ' · 行程分享'; $('#shared-tools').hidden = false; $('#shared-message').textContent = ''; $('#shared-link').hidden = true;
    } catch (e) { main.innerHTML = '<section class="share-unavailable"><span class="share-kicker">无法读取行程</span><h1>分享链接无法打开</h1><p>' + esc(e.message || '链接可能不完整或格式不正确，请向分享者重新索取。') + '</p><a class="btn btn-ghost" href="/">返回行程有谱</a></section>'; $('#shared-tools').hidden = true; document.title = '无效的分享链接 · 行程有谱'; }
  }
  window.TripShare = { open };
  if ($('#shared-main')) { try { const theme = localStorage.getItem('tw.theme'); const parsed = theme ? JSON.parse(theme) : null; if (parsed === 'light' || parsed === 'dark') document.documentElement.dataset.theme = parsed; } catch (e) {} loadShared(); window.addEventListener('hashchange', loadShared); }
})();
