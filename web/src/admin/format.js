export const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
export const money = (v) => (v == null || v === '' ? '未设置' : '¥' + Number(v).toLocaleString('zh-CN', { maximumFractionDigits: 2 }));
export const dateTime = (v) => (v ? new Date(v).toLocaleString('zh-CN', { hour12: false }) : '从未登录');
export const dateOnly = (v) => String(v).slice(0, 10);
export const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
export const lines = (text) => String(text == null ? '' : text).split(/\r?\n/).map((v) => v.trim()).filter(Boolean);

export const tripStatus = (trip) => (dateOnly(trip.endDate) < today() ? 'past' : dateOnly(trip.startDate) > today() ? 'upcoming' : 'ongoing');

const SOURCE_LABEL = { local: '账号密码', huawei: '华为', sso: 'SSO' };
export const sourceText = (source) => SOURCE_LABEL[source] || source || '未知来源';

const ACTIONS = {
  'user.create': '新增用户', 'user.update': '修改用户', 'user.disable': '停用用户', 'user.delete': '删除用户',
  'trip.create': '新建行程', 'trip.update': '修改行程', 'trip.delete': '删除行程',
  'destination.create': '新增目的地', 'destination.update': '修改目的地', 'destination.delete': '删除目的地',
  'settings.login_methods': '修改登录方式', 'settings.sso': '修改 SSO 设置', 'auth.sso_login': 'SSO 登录',
  'settings.ai': '修改 AI 设置', 'settings.huawei': '修改华为账号设置', 'settings.access': '修改跨域与连接',
  'settings.sessions': '修改登录会话', 'user.bootstrap_admin': '初始化管理员',
};
export const actionName = (action) => (Object.hasOwn(ACTIONS, action) ? ACTIONS[action] : String(action || '未知操作'));
export function eventLabel(event) {
  const target = event?.target ? event.target.label || event.target.id || '' : '';
  return actionName(event?.action) + (target ? '：' + target : '') + (event?.detail ? '（' + event.detail + '）' : '');
}
