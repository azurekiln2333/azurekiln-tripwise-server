import { loadSettings } from './settings/load.js';
import { S, TW, VIEWS, emptyList, toast } from './store.js';

/* ---------- 地址：列表状态写进 hash，刷新或把链接发给同伴可以回到同一筛选与页码 ---------- */
export function readHash() {
  const [view, search] = location.hash.slice(1).split('?');
  return Object.hasOwn(VIEWS, view) ? { view, params: new URLSearchParams(search || '') } : null;
}
export function applyHash({ view, params }) {
  S.view = view;
  S.list = {
    ...emptyList(), q: params.get('q') || '', filter: params.get('filter') || 'all', role: params.get('role') || 'all',
    page: Math.max(1, Number(params.get('page')) || 1),
  };
}
function writeHash() {
  const { q, filter, role, page } = S.list;
  const params = new URLSearchParams();
  if (q.trim()) params.set('q', q.trim());
  if (filter !== 'all') params.set('filter', filter);
  if (S.view === 'users' && role !== 'all') params.set('role', role);
  if (page > 1) params.set('page', String(page));
  const text = params.toString();
  const hash = '#' + S.view + (text ? '?' + text : '');
  if (location.hash === hash) return;
  try { history.replaceState(null, '', location.pathname + location.search + hash); } catch (e) { /* 内嵌预览可能限制地址更新 */ }
}

const focusMain = () => document.getElementById('admin-main')?.focus({ preventScroll: true });
export function navigate(view) {
  S.view = view;
  S.list = emptyList();
  if (matchMedia('(max-width:767px)').matches) S.navOpen = false;
  try { if (location.hash !== '#' + view) history.pushState(null, '', '#' + view); } catch (e) { /* 同上 */ }
  loadView().then(focusMain);
  window.scrollTo(0, 0);
}
/** 浏览器前进后退，或手动改地址。 */
export function hashChanged() {
  const target = readHash();
  if (!target || S.phase !== 'ready') return;
  applyHash(target);
  loadView().then(focusMain);
}

/* ---------- 取数：seq 用来丢弃切换页面后才到的旧结果 ---------- */
const fail = (e) => { S.body = { state: 'error', text: e.message || '' }; };

export async function loadView() {
  const seq = ++S.seq;
  S.body = { state: 'loading', text: '' };
  document.title = VIEWS[S.view].title + ' · 行程有谱管理后台';
  const load = { overview: loadOverview, settings: loadSettings, events: loadEvents }[S.view] || loadList;
  try { await load(seq); } catch (e) { if (seq === S.seq) fail(e); }
}
async function loadOverview(seq) {
  const data = await TW.admin.overview();
  if (seq !== S.seq) return;
  S.overview = data;
  S.body = { state: 'ready' };
}

function query() {
  const { q, filter, role, page, size } = S.list;
  const out = {};
  if (q.trim()) out.q = q.trim();
  if (filter !== 'all') {
    if (S.view === 'destinations') out.published = filter === 'published' ? 'true' : 'false';
    else out.status = filter;
  }
  if (S.view === 'users' && role !== 'all') out.role = role;
  return { ...out, page, pageSize: size };
}
export async function loadList(seq = ++S.seq) {
  try {
    const data = await TW.admin[S.view].list(query());
    if (seq !== S.seq) return;
    S.list.data = data;
    S.body = { state: 'ready' };
    writeHash();
  } catch (e) {
    if (seq === S.seq) fail({ message: e.message || '加载失败' });
  }
}

const EVENT_PAGE = 30;
async function loadEvents(seq) {
  S.events = { items: [], done: false, loading: true };
  try {
    const items = (await TW.admin.events.list({ limit: EVENT_PAGE })).items || [];
    if (seq !== S.seq) return;
    S.events = { items, done: items.length < EVENT_PAGE, loading: false };
    S.body = { state: 'ready' };
  } catch (e) {
    if (seq === S.seq) fail({ message: e.code === 'demo_unsupported' ? '离线演示不记录管理操作' : e.message || '读取失败' });
  }
}
export async function loadMoreEvents() {
  const { events } = S;
  if (events.loading || events.done) return;
  events.loading = true;
  try {
    const data = await TW.admin.events.list({ limit: EVENT_PAGE, before: events.items.at(-1)?.at });
    const added = (data.items || []).filter((event) => !events.items.some((item) => item.id === event.id));
    events.items.push(...added);
    events.done = added.length < EVENT_PAGE;
  } catch (e) {
    events.done = true;
    toast(e.message || '读取失败', true);
  }
  events.loading = false;
}
