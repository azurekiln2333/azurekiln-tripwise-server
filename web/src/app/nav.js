import { nextTick } from 'vue';
import { TITLES } from './constants.js';
import { closeCreateMenu, disarm } from './overlays.js';
import { loadAi } from './ai.js';
import { S, TW } from './store.js';

/** hash 路由：先取数，再换页；慢于 300 毫秒才显示骨架屏。 */
const VIEWS = ['home', 'trips', 'dests', 'ai'];
const scroll = {};
let pushNav = false;

export function parseHash() {
  try {
    const [view, rawId] = location.hash.replace(/^#\/?/, '').split('/');
    const id = rawId ? decodeURIComponent(rawId) : null;
    if ((view === 'trip' || view === 'dest') && id) return { view, params: { id } };
    if (VIEWS.includes(view)) return { view, params: {} };
  } catch (e) { /* 地址格式错误时仍可进入首页。 */ }
  return { view: 'home', params: {} };
}
const hashOf = (view, params) => '#/' + view + (params && params.id ? '/' + encodeURIComponent(params.id) : '');

export async function catalog() {
  if (!S.catalog) S.catalog = (await TW.get('/api/destinations')).destinations;
  return S.catalog;
}
export async function fetchTrips() {
  const { trips } = await TW.get('/api/trips' + (S.scope === 'all' ? '' : '?scope=' + S.scope));
  S.tripsData = S.scope === 'all' ? trips.slice().sort((a, b) => b.startDate.localeCompare(a.startDate)) : trips;
}

const LOADERS = {
  async home() {
    const [stats, trips, favorites] = await Promise.all([
      TW.get('/api/stats'), TW.get('/api/trips?scope=upcoming'), TW.get('/api/favorites'), catalog(),
    ]);
    S.stats = stats.stats;
    S.upcoming = trips.trips;
    S.favs = favorites.ids;
  },
  trips: fetchTrips,
  async trip({ id }) {
    const [res] = await Promise.all([TW.get('/api/trips/' + encodeURIComponent(id)), catalog().catch(() => null)]);
    S.trip = res.trip;
  },
  async dests() {
    const [, favorites] = await Promise.all([catalog(), TW.get('/api/favorites')]);
    S.favs = favorites.ids;
  },
  async dest({ id }) {
    const [res, favorites] = await Promise.all([TW.get('/api/destinations/' + encodeURIComponent(id)), TW.get('/api/favorites')]);
    S.dest = res.destination;
    S.favs = favorites.ids;
  },
  ai: loadAi,
};

export function go(view, params) {
  S.menuOpen = false;
  if (view === 'ai' && S.view && S.view !== 'ai') S.ai.from = S.view === 'trips' ? 'trips' : 'home';
  const next = { view, params: params || {} };
  if (S.view) scroll[hashOf(S.view, S.params)] = window.scrollY;
  const returning = (S.view === 'trip' && view === 'trips') || (S.view === 'dest' && view === 'dests');
  pushNav = !returning;
  const hash = hashOf(view, next.params);
  try {
    if (location.hash !== hash) window.history.pushState(null, '', hash);
  } catch (e) { /* 内嵌预览可能限制地址更新，界面仍正常切换。 */ }
  return route(next);
}

export function enterApp() {
  S.phase = 'app';
  S.loginNotice = null;
  pushNav = true;
  return route(parseHash());
}

export function setTitle(name) { document.title = name + ' · 行程有谱'; }

export async function route(next) {
  if (!S.user) return;
  const target = next || (S.view ? { view: S.view, params: S.params } : parseHash());
  const isPush = pushNav;
  pushNav = false;
  const seq = ++S.seq;
  if (target.view === 'trip' && (!S.trip || S.trip.id !== target.params.id)) {
    S.tab = 'plan';
    S.day = null;
  }
  S.view = target.view;
  S.params = target.params;
  S.menuOpen = false;
  closeCreateMenu();
  disarm();
  S.loading = true;
  const slow = setTimeout(() => { if (seq === S.seq) S.screen = { name: 'skeleton', view: target.view, key: 'skeleton' + seq }; }, 300);
  let error = null;
  try {
    await LOADERS[target.view](target.params);
  } catch (e) {
    if (e.code === 'session_expired') { clearTimeout(slow); return; }
    error = e;
  }
  clearTimeout(slow);
  if (seq !== S.seq) return;
  S.loading = false;
  S.screen = { name: error ? 'error' : target.view, error, key: seq };
  setTitle(target.view === 'trip' && S.trip ? S.trip.title : target.view === 'dest' && S.dest ? S.dest.name : TITLES[target.view]);
  await nextTick();
  const saved = scroll[hashOf(target.view, target.params)];
  if (!isPush && saved != null) { window.scrollTo(0, saved); return; }
  window.scrollTo(0, 0);
  if (isPush) document.getElementById('main')?.focus({ preventScroll: true });
}

let historyTimer;
/** 浏览器前进后退，或手动改地址。 */
export function restoreHistory() {
  clearTimeout(historyTimer);
  historyTimer = setTimeout(() => {
    if (!S.user || S.phase !== 'app') return;
    const next = parseHash();
    const current = S.view ? hashOf(S.view, S.params) : null;
    if (current === hashOf(next.view, next.params)) return;
    if (current) scroll[current] = window.scrollY;
    pushNav = false;
    route(next);
  }, 0);
}
