<script setup>
import { ref, watch } from 'vue';
import DestinationDetails from './DestinationDetails.vue';
import DestinationEditor from './DestinationEditor.vue';
import RemoveDialog from './RemoveDialog.vue';
import TripDetails from './TripDetails.vue';
import TripEditor from './TripEditor.vue';
import UserDetails from './UserDetails.vue';
import UserEditor from './UserEditor.vue';
import { closeDialog, returnTo } from '../dialog.js';
import { S } from '../store.js';

// 后台共用一个原生 <dialog>；关闭后焦点回到打开它的按钮，按钮已被列表刷新替换时按 data-* 找回。
const contents = {
  'users-details': UserDetails, 'users-editor': UserEditor, 'trips-details': TripDetails, 'trips-editor': TripEditor,
  'destinations-details': DestinationDetails, 'destinations-editor': DestinationEditor, remove: RemoveDialog,
};
const el = ref(null);

watch(() => S.dialog, (dialog) => {
  if (!dialog) return;
  if (!el.value.open) el.value.showModal();
  requestAnimationFrame(() => {
    el.value.querySelector('.dlg-body input, .dlg-body select, .dlg-body textarea, .dlg-foot .btn-primary')?.focus();
  });
}, { flush: 'post' });

function closed() {
  if (el.value.open) return;
  S.dialog = null;
  const { element, action, kind, id } = returnTo;
  returnTo.element = null;
  requestAnimationFrame(() => {
    if (el.value.open) return;
    let target = element?.isConnected ? element : null;
    if (!target && id) target = [...document.querySelectorAll('[data-action]')].find(({ dataset: d }) => d.action === action && d.kind === kind && d.id === id);
    (target || document.querySelector('#admin-main .btn-primary') || document.getElementById('admin-main')).focus({ preventScroll: true });
  });
}
</script>

<template>
  <dialog id="admin-dialog" ref="el" class="dlg admin-dialog" aria-labelledby="admin-dialog-title" @click.self="closeDialog" @close="closed"><component :is="contents[S.dialog.name]" v-if="S.dialog" :key="S.dialog.key" v-bind="S.dialog.props" /></dialog>
</template>
