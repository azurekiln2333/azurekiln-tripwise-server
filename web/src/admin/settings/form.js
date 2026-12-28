import { nextTick, reactive, ref } from 'vue';
import { S, TW, toast } from '../store.js';
import { GROUPS, collect, fieldErrors } from './groups.js';
import { inSettings } from './load.js';
import { testError } from './sso.js';

/** 一组设置的输入、校验、保存与测试；密钥只存在于这个组件里，保存成功后清空。 */
export function useSettingsForm(group) {
  const { title, method, fields, draft: draftOf } = GROUPS[group];
  const draft = S.drafts[group];
  const secret = ref('');
  const errors = reactive({});
  const error = ref('');
  const busy = ref(''); // '' | save | test
  const result = ref(null);

  async function show(found, message = '') {
    const mapped = fieldErrors(group, found);
    Object.keys(errors).forEach((key) => { errors[key] = ''; });
    Object.assign(errors, mapped);
    const first = Object.keys(mapped)[0];
    error.value = message || (first ? '请修正以下字段后重试。' : '');
    if (!first) return;
    await nextTick();
    const input = document.getElementById(fields[first]);
    const details = input?.closest('details');
    if (details) details.open = true;
    input?.focus();
  }
  /** 校验通过后执行；离开设置页或重新读取后才返回的结果直接丢弃。 */
  async function run(kind, task) {
    if (busy.value) return;
    const form = collect(group, draft, secret.value);
    show(form.errors);
    if (Object.keys(form.errors).length) return;
    const seq = S.seq;
    busy.value = kind;
    try { await task(form.body, () => inSettings(seq)); }
    finally { busy.value = ''; }
  }
  const save = () => run('save', async (body, current) => {
    try {
      const saved = (await TW.admin.settings[method](body))[group];
      if (!current()) return;
      S.settings[group] = saved;
      Object.assign(draft, draftOf(saved));
      secret.value = '';
      result.value = null;
      if (group === 'huawei') {
        S.settings.huaweiConfigured = saved.configured === true;
        S.settings.effectiveMethods.huawei = S.settings.loginMethods.huawei === true && S.settings.huaweiConfigured;
      }
      busy.value = '';
      await nextTick();
      document.querySelector('[data-action="save-' + group + '"]')?.focus();
      toast(title + '已保存');
    } catch (e) {
      if (current()) show(e.fields, e.message || '保存失败，请重试。');
    }
  });
  const test = () => run('test', async (body, current) => {
    result.value = null;
    try {
      const res = await TW.admin.settings.testAi(body);
      if (current()) result.value = res?.ok ? { ok: true, text: '连接成功' + (res.model ? '：' + res.model : '') } : { ok: false, text: '连接失败：' + testError(res) };
    } catch (e) {
      if (!current()) return;
      show(e.fields, e.message || '测试失败，请重试。');
      result.value = { ok: false, text: '连接失败：' + (e.message || '未知错误') };
    }
  });
  const bind = (key) => ({ id: fields[key], modelValue: draft[key], error: errors[key], 'onUpdate:modelValue': (value) => { draft[key] = value; } });
  return { group, title, draft, secret, errors, error, busy, result, bind, save, test };
}
