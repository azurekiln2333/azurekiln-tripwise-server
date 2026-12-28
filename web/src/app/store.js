import { reactive } from 'vue';

/** 接口层是普通脚本（assets/api.js），在 Vue 之前加载。 */
export const TW = window.TW;

const emptyAi = () => ({
  status: null, prompt: '', locale: 'zh-CN', result: null, model: null,
  messages: [], sending: false, editing: false, invalid: null, from: 'home', pane: 'chat',
  request: 0, nextId: 0, owner: null, scrollTop: 0, atBottom: true,
});

/** 用户网页的全部共享状态。只在一个界面里用到的草稿放在各自组件里。 */
export const S = reactive({
  phase: 'boot', // boot | login | app
  conn: null,
  auth: null,
  user: null,
  theme: 'system',
  // 路由：view / params 是目标页，screen 是已经加载完、正在显示的页。
  view: null,
  params: {},
  seq: 0,
  loading: false,
  screen: null,
  // 页面数据
  catalog: null,
  favs: [],
  stats: null,
  upcoming: [],
  scope: 'upcoming',
  tripsData: [],
  trip: null,
  tripRev: 0,
  tab: 'plan',
  day: null,
  actType: 'sightseeing',
  bkType: 'flight',
  jnMood: 'happy',
  dest: null,
  destQ: '',
  destTag: '全部',
  favOnly: false,
  ai: emptyAi(),
  // 登录
  authMode: 'login',
  loginRev: 0,
  lf: { nick: '', acc: '', pw: '' },
  loginNotice: null,
  connOpen: false,
  // 浮层
  dlg: null,
  account: { user: null, error: '' },
  menuOpen: false,
  menuRev: 0,
  toast: { text: '', bad: false, on: false },
});
