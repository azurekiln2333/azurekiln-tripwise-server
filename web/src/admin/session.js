import { applyHash, loadView, readHash } from './nav.js';
import { S, TW } from './store.js';

export function applyTheme(value) {
  S.theme = ['light', 'dark'].includes(value) ? value : 'system';
  if (S.theme === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', S.theme);
}
export function setTheme(value) {
  TW.store.set('tw.theme', value);
  applyTheme(value);
}

async function enter() {
  S.phase = 'ready';
  const start = readHash();
  if (start) applyHash(start);
  await loadView();
}

export async function boot() {
  S.phase = 'boot';
  try { S.conn = await TW.connect(); } catch (e) { S.conn = TW.conn(); }
  const returned = await TW.finishSsoReturn();
  if (returned && !returned.ok) S.notice = returned.message;
  if (S.conn.mode === 'offline') {
    S.notice = '连不上服务，请稍后重试。';
    S.phase = 'offline';
    return;
  }
  try { S.auth = await TW.authConfig(); } catch (e) { S.auth = null; if (!S.notice) S.notice = e.message; }
  if (!TW.session() && !returned?.ok) { S.phase = 'login'; return; }
  try {
    S.me = await TW.me();
    if (S.me.role !== 'admin') { S.phase = 'forbidden'; return; }
  } catch (e) {
    if (e?.status === 403) { S.phase = 'forbidden'; return; }
    // 会话已过期或被吊销：清掉本地凭证再登录，不能当成“无权限”。
    if (e && (e.status === 401 || e.code === 'invalid_token' || e.code === 'session_expired')) await TW.logout();
    S.me = null;
    S.notice = '登录已过期，请重新登录。';
    S.phase = 'login';
    return;
  }
  S.notice = null;
  await enter();
}

export async function signIn(account, password) {
  await TW.login(account, password);
  S.notice = null;
  S.me = await TW.me();
  if (S.me.role !== 'admin') { S.phase = 'forbidden'; return; }
  await enter();
}
export async function signOut() {
  await TW.logout();
  S.me = null;
  S.notice = '已退出登录。';
  // 登出后重读登录方式：期间可能在设置页开启或关闭了 SSO/华为登录（authConfig 有缓存，必须强制刷新）。
  try { S.auth = await TW.authConfig({ force: true }); } catch (_) { /* 保留旧快照，至少不阻断登录 */ }
  S.phase = 'login';
}
export function authLost() {
  if (!['ready', 'forbidden'].includes(S.phase)) return;
  S.notice = '登录已过期，请重新登录。';
  S.me = null;
  S.phase = 'login';
}

/** 换连接方式后重新走一遍启动流程，连接失败也由启动流程给出提示。 */
function restart(connect) {
  S.phase = 'boot';
  connect.catch(() => {}).then(boot);
}
export const reconnect = (base) => restart(TW.connect(base.trim() || undefined));
export const useDemo = () => restart(TW.useDemo());
