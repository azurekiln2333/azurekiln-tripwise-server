import { S, TW, toast } from './store.js';

/** 弹窗：先取到最新记录再打开；取不到说明记录已被删除。 */
const missing = () => toast('记录已不存在，请刷新列表', true);
export const returnTo = { element: null, action: null, kind: null, id: null };

let key = 0;
function open(name, props) {
  if (!document.getElementById('admin-dialog')?.open) {
    const el = document.activeElement;
    Object.assign(returnTo, { element: el, action: el?.dataset?.action, kind: el?.dataset?.kind, id: el?.dataset?.id });
  }
  S.dialog = { name, props, key: ++key };
}
export function closeDialog() {
  const el = document.getElementById('admin-dialog');
  if (el && el.open) el.close();
}

async function find(kind, id) {
  try {
    if (kind === 'trips') return (await TW.admin.trips.get(id)).trip || null;
    const { items } = await TW.admin[kind].list({ page: 1, pageSize: 100 });
    return (items || []).find((item) => item.id === id) || null;
  } catch (e) { return null; }
}

export async function openDetails(kind, id) {
  const item = await find(kind, id);
  if (!item) { missing(); return; }
  if (kind !== 'users') { open(kind + '-details', { item }); return; }
  let trips = null;
  try { trips = (await TW.admin.trips.list({ userId: id, page: 1, pageSize: 50 })).items || []; } catch (e) { /* 只是读不到关联行程，用户详情照常显示 */ }
  open('users-details', { item, trips });
}

async function owners(selected) {
  try {
    const data = await TW.admin.users.list({ page: 1, pageSize: 100 });
    const options = (data.items || []).map((user) => ({ value: user.id, label: user.nickname + ' · ' + user.account + (user.disabled ? '（已停用）' : '') }));
    if (selected && !options.some((option) => option.value === selected)) options.unshift({ value: selected, label: '当前归属（不在前 100 个账号中）' });
    return options;
  } catch (e) { return []; }
}
export async function openEditor(kind, id = null) {
  const item = id ? await find(kind, id) : {};
  if (!item) { missing(); return; }
  if (kind !== 'trips') { open(kind + '-editor', { id, item }); return; }
  const options = await owners(item.owner?.id);
  if (!options.length) { toast('请先在用户管理中创建至少一个账号', true); return; }
  open('trips-editor', { id, item, owners: options });
}
export function askRemove(kind, id) {
  const item = (S.list.data?.items || []).find((entry) => entry.id === id);
  if (!item) { missing(); return; }
  open('remove', { kind, id, name: item.nickname || item.title || item.name });
}
