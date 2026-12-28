import { nextTick, reactive, ref } from 'vue';
import { closeDialog } from '../dialog.js';
import { loadList } from '../nav.js';
import { toast } from '../store.js';

/**
 * 编辑弹窗的草稿、校验和保存。字段 id 固定为「edit-字段名」。
 * collect(values) 返回 { value, errors }；errors 以字段名为键。
 */
export function useEditor(initial, { collect, save, saved = () => '已保存', fieldOf = () => null }) {
  const values = reactive({ ...initial });
  const errors = reactive({});
  const summary = ref(null);
  const saving = ref(false);
  const id = (name) => 'edit-' + name;
  const focus = (name) => document.getElementById(id(name))?.focus();

  async function show(found, message) {
    Object.keys(errors).forEach((name) => { errors[name] = ''; });
    Object.assign(errors, found);
    summary.value = { message: message || '请修正以下内容', items: Object.entries(found) };
    await nextTick();
    const first = Object.keys(found)[0];
    if (first) focus(first);
  }
  function bind(name) {
    return { id: id(name), modelValue: values[name], error: errors[name], 'onUpdate:modelValue': (value) => { values[name] = value; } };
  }
  async function submit() {
    if (saving.value) return;
    const trimmed = Object.fromEntries(Object.entries(values).map(([name, v]) => [name, typeof v === 'string' ? v.trim() : v]));
    const { value, errors: found } = collect(trimmed);
    if (Object.keys(found).length) { show(found); return; }
    saving.value = true;
    try {
      await save(value);
      closeDialog();
      toast(saved(value));
      await loadList();
    } catch (e) {
      const name = fieldOf(e.message || '');
      show(name && name in values ? { [name]: e.message } : {}, e.message || '保存失败，请重试');
    } finally {
      saving.value = false;
    }
  }
  return { values, errors, summary, saving, bind, submit, focus };
}
