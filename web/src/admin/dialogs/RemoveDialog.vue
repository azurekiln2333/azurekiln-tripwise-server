<script setup>
import { ref } from 'vue';
import DialogFrame from '../components/DialogFrame.vue';
import { closeDialog } from '../dialog.js';
import { loadList } from '../nav.js';
import { TW, toast } from '../store.js';

const props = defineProps({ kind: { type: String, required: true }, id: { type: String, required: true }, name: { type: String, required: true } });
const EFFECT = {
  users: '该用户的全部行程、收藏与登录会话会一并删除。',
  trips: '行程中的安排、待办、预订、花费与日记会一并删除。',
  destinations: '目的地会从目录和用户收藏中移除，已创建的行程保留。',
};
const busy = ref(false);
const error = ref('');
async function remove() {
  if (busy.value) return;
  busy.value = true;
  try {
    await TW.admin[props.kind].remove(props.id);
    closeDialog();
    toast('已删除');
    await loadList();
  } catch (e) {
    error.value = e.message || '删除失败，请重试';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <DialogFrame title="确认删除">
    <p class="admin-detail-copy">删除“{{ name }}”？</p>
    <p class="small muted">{{ EFFECT[kind] }} 此操作无法撤销。</p>
    <p id="admin-remove-error" class="err" role="alert" :hidden="!error">{{ error }}</p>
    <template #action><button type="button" class="btn btn-danger" data-action="confirm-remove" :disabled="busy" @click="remove">{{ busy ? '正在删除…' : '确认删除' }}</button></template>
  </DialogFrame>
</template>
