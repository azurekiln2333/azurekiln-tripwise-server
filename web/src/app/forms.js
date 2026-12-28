import { nextTick, reactive, ref } from 'vue';
import { EMAIL_RE, PHONE_RE } from './constants.js';

export const required = (msg) => (v) => (String(v).trim() ? '' : msg);
export const positive = (msg) => (v) => {
  const n = Number(String(v).trim());
  return String(v).trim() && Number.isFinite(n) && n > 0 ? '' : msg;
};
export const accountRule = (v) => (!v.trim() ? '请输入账号'
  : !PHONE_RE.test(v.trim()) && !EMAIL_RE.test(v.trim()) ? '请输入正确的手机号或邮箱' : '');

/**
 * 表单草稿与校验。字段 id 固定为「前缀-字段名」。
 * 离开改动过的字段时校验；已报错的字段随输入重新校验；提交时 validate() 校验全部并定位。
 */
export function useForm(prefix, initial, { rules = {}, labels = {}, onInput } = {}) {
  const values = reactive({ ...initial });
  const errors = reactive({});
  const alert = ref(null);
  const dirty = new Set();
  const id = (name) => prefix + '-' + name;

  function check(name) {
    errors[name] = rules[name] ? rules[name](values[name], values) : '';
    return errors[name];
  }
  function set(name, value) {
    values[name] = value;
    dirty.add(name);
    if (errors[name]) check(name);
    if (onInput) onInput(name, form);
  }
  function bind(name) {
    return {
      id: id(name),
      modelValue: values[name],
      error: errors[name],
      'onUpdate:modelValue': (value) => set(name, value),
      onFocusout: (event) => {
        if (!dirty.has(name)) return;
        // 正要关闭对话框时不再弹出校验提示。
        if (event.relatedTarget?.closest?.('[data-act="dlg-close"]')) return;
        check(name);
      },
    };
  }
  function focus(target) {
    nextTick(() => document.getElementById(target)?.focus());
  }
  function validate(names) {
    const bad = names.map((name) => { dirty.add(name); return { name, text: check(name) }; }).filter((x) => x.text);
    alert.value = bad.length >= 2 ? {
      title: '还有 ' + bad.length + ' 处需要修改',
      items: bad.map((x) => ({ id: id(x.name), text: (labels[x.name] ? labels[x.name] + ':' : '') + x.text })),
    } : null;
    if (bad.length) focus(bad.length >= 2 ? prefix + '-sum' : id(bad[0].name));
    return !bad.length;
  }
  function reset(names = Object.keys(initial)) {
    names.forEach((name) => { values[name] = initial[name]; errors[name] = ''; dirty.delete(name); });
  }
  /** 整体换成另一份草稿，例如切换类型后重新填写。 */
  function load(next) {
    Object.assign(values, next);
    Object.keys(errors).forEach((name) => { errors[name] = ''; });
    dirty.clear();
    alert.value = null;
  }
  const fail = (message) => { alert.value = { message }; };
  const form = { values, errors, alert, dirty, id, check, set, bind, validate, reset, load, fail, focus };
  return form;
}
