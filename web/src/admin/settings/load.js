import { S, TW } from '../store.js';
import { GROUPS } from './groups.js';
import { ssoDraft } from './sso.js';

export const loginDraft = (methods = {}) => ({
  password: methods.password === true, register: methods.register === true, huawei: methods.huawei === true,
});
export const inSettings = (seq) => seq === S.seq && S.phase === 'ready' && S.view === 'settings';

export function useServerSettings(data) {
  S.settings = data;
  S.drafts = {
    login: loginDraft(data.loginMethods),
    sso: ssoDraft(data.sso),
    ...Object.fromEntries(Object.entries(GROUPS).map(([group, { draft }]) => [group, draft(data[group])])),
  };
  S.draftRev += 1;
}

export async function loadSettings(seq) {
  S.body = { state: 'loading', text: '正在读取接入设置…' };
  let data;
  try {
    data = await TW.admin.settings.get();
  } catch (e) {
    if (seq !== S.seq) return;
    if (e.code !== 'demo_unsupported') throw e;
    S.body = { state: 'unsupported' };
    return;
  }
  if (seq !== S.seq) return;
  useServerSettings(data);
  S.ssoAdmins = { loading: true };
  S.body = { state: 'ready' };
  readSsoAdmins(seq);
}

/** 后台统计只更新说明卡，不影响正在填写的设置或密钥。 */
export async function readSsoAdmins(seq) {
  let count = 0;
  try {
    const { items } = await TW.admin.users.list({ role: 'admin', status: 'active', page: 1, pageSize: 100 });
    count = (items || []).filter((user) => user.source === 'sso' && !user.disabled).length;
  } catch (e) { /* 读不到时按 0 处理，关闭密码登录仍由服务端把关 */ }
  if (inSettings(seq)) S.ssoAdmins = { loading: false, count };
}
