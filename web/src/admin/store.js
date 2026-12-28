import { reactive } from 'vue';

/** 接口层是普通脚本（assets/api.js、assets/admin-api.js），在 Vue 之前加载。 */
export const TW = window.TW;

export const VIEWS = {
  overview: { title: '工作概览', sub: '查看行程、用户与目的地的最新状态。', icon: 'home' },
  users: { title: '用户管理', sub: '维护账号、角色与登录状态。', icon: 'users' },
  trips: { title: '行程管理', sub: '查看、维护行程并调整归属。', icon: 'trip' },
  destinations: { title: '目的地管理', sub: '整理目的地介绍并控制发布状态。', icon: 'compass' },
  events: { title: '操作记录', sub: '查看管理员与登录相关的操作。', icon: 'history' },
  settings: { title: '接入设置', sub: '管理登录方式、SSO、AI、华为账号、跨域与登录会话。', icon: 'settings' },
};
export const emptyList = () => ({ q: '', filter: 'all', role: 'all', page: 1, size: 20, data: null });

/** 管理后台共享状态。阶段机：boot → offline / login / forbidden / ready。 */
export const S = reactive({
  phase: 'boot',
  me: null,
  conn: null,
  auth: null,
  notice: null,
  theme: 'system',
  view: 'overview',
  navOpen: false,
  seq: 0,
  body: { state: 'loading', text: '' }, // loading | error | ready | unsupported
  overview: null,
  list: emptyList(),
  events: { items: [], done: false, loading: false },
  // 接入设置：settings 是服务端已保存的值，drafts 是未保存的修改。密钥只留在输入框里，不进这里。
  settings: null,
  drafts: {},
  draftRev: 0,
  ssoAdmins: { loading: true },
  savingLogin: false, // SSO 与登录方式互相依赖，同一时间只保存其中一个
  dialog: null,
  toast: { text: '', bad: false, on: false },
});

let toastTimer = null;
export function toast(text, bad = false) {
  S.toast = { text, bad, on: true };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { S.toast.on = false; }, 3200);
}
