import { toast } from './feedback.js';
import { resetAi } from './ai.js';
import { closeCreateMenu, closeDialog } from './overlays.js';
import { enterApp, setTitle } from './nav.js';
import { S, TW } from './store.js';

/** 启动、登录与连接切换。令牌只由 assets/api.js 保存。 */
const demoLogin = () => ({ nick: '', acc: TW.DEMO_ACCOUNT.account, pw: TW.DEMO_ACCOUNT.password });
const connKey = () => S.conn.mode + '@' + S.conn.base;

export function applyTheme() {
  const root = document.documentElement;
  if (S.theme === 'light' || S.theme === 'dark') root.setAttribute('data-theme', S.theme);
  else root.removeAttribute('data-theme');
}
export function setTheme(theme) {
  S.theme = theme;
  TW.store.set('tw.theme', theme);
  applyTheme();
}

async function loadAuthConfig() {
  try { S.auth = await TW.authConfig(); }
  catch (e) { S.auth = null; if (S.conn.mode === 'remote') S.loginNotice = e.message; }
  if (!S.auth || !S.auth.methods.password || !S.auth.methods.register) S.authMode = 'login';
}

/** 每次进入登录页都重建表单，清掉上一次的报错和密码可见状态。 */
export function showLogin() {
  ++S.seq;
  S.menuOpen = false;
  closeCreateMenu();
  S.phase = 'login';
  S.screen = null;
  S.loginRev += 1;
  setTitle(S.authMode === 'register' ? '注册' : '登录');
}

export async function boot() {
  S.theme = TW.store.get('tw.theme') || 'system';
  applyTheme();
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
  if (returned && returned.ok) { S.user = returned.user; enterApp(); return; }
  if (returned) S.loginNotice = returned.message;
  if (!returned && TW.session()) {
    try {
      S.user = await TW.me();
      enterApp();
      return;
    } catch (e) {
      if (e.code !== 'session_expired') S.loginNotice = e.message;
    }
  }
  if (S.conn.mode === 'demo' && !S.lf.acc) S.lf = demoLogin();
  showLogin();
}

/** 换到另一个服务后清掉旧数据；新服务上已有会话时直接进入，返回 true。 */
async function afterConnect(previous) {
  await loadAuthConfig();
  if (previous === connKey()) return false;
  S.catalog = null;
  S.trip = null;
  S.favs = [];
  resetAi();
  S.ai.status = null;
  S.lf = { nick: '', acc: '', pw: '' };
  if (TW.session()) {
    try {
      S.user = await TW.me();
      enterApp();
      return true;
    } catch (e) { /* 继续走登录 */ }
  }
  if (S.conn.mode === 'demo') S.lf = demoLogin();
  return false;
}

/** target: 'demo' 进入演示，'remote' 退出演示，其他值为服务地址，留空则重新检测当前服务。 */
export async function reconnect(target, fromLogin) {
  const previous = connKey();
  S.conn = target === 'demo' ? await TW.useDemo() : target === 'remote' ? await TW.leaveDemo()
    : await TW.connect(target || (S.conn.explicitBase ? S.conn.base : undefined));
  const changed = previous !== connKey();
  S.loginNotice = null;
  if (fromLogin) {
    if (await afterConnect(previous)) return;
    if (S.conn.mode === 'remote') S.connOpen = false;
    showLogin();
    if (S.conn.mode === 'offline') toast('未连接服务，请稍后重试', 'bad');
    return;
  }
  if (changed) {
    S.user = null;
    S.menuOpen = false;
    if (await afterConnect(previous)) return;
    if (S.conn.mode === 'offline') S.loginNotice = '未连接服务，请重新检测连接或显式选择离线演示。';
    showLogin();
    return;
  }
  // 重建账号菜单，按钮回到初始状态。
  S.menuRev += 1;
  if (S.conn.mode === 'offline') toast('未连接服务，请稍后重试', 'bad');
}

export async function signIn(register, { nick, acc, pw }) {
  S.user = register ? await TW.register(acc, nick, pw) : await TW.login(acc, pw);
  S.lf = { nick: '', acc: '', pw: '' };
  S.authMode = 'login';
  enterApp();
  toast(register ? '注册成功,欢迎你,' + S.user.nickname : '欢迎回来,' + S.user.nickname);
}

export async function signOut() {
  resetAi();
  await TW.logout();
  S.user = null;
  S.trip = null;
  if (S.conn.mode === 'demo') S.lf = { ...demoLogin(), pw: '' };
  showLogin();
  toast('已退出登录');
}

export function resetDemo() {
  resetAi();
  TW.resetDemo();
  S.user = null;
  S.trip = null;
  S.lf = demoLogin();
  S.loginNotice = '演示数据已恢复初始状态,请重新登录。';
  closeDialog();
  showLogin();
}
