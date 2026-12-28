<script setup>
import { ref, watch } from 'vue';
import AccountDialog from '../dialogs/AccountDialog.vue';
import ActivityDialog from '../dialogs/ActivityDialog.vue';
import ConfirmDialog from '../dialogs/ConfirmDialog.vue';
import TripFormDialog from '../dialogs/TripFormDialog.vue';
import { closeDialog, returnFocus } from '../overlays.js';
import { S } from '../store.js';

// 全站共用一个原生 <dialog>，按 S.dlg.kind 切换内容；关闭后焦点回到打开它的控件。
const contents = { confirm: ConfirmDialog, trip: TripFormDialog, activity: ActivityDialog, account: AccountDialog };
const el = ref(null);

watch(() => S.dlg, (dialog) => {
  if (!dialog) return;
  if (!el.value.open) el.value.showModal();
  requestAnimationFrame(() => {
    if (!el.value.open) return;
    const first = el.value.querySelector('.dlg-body input, .dlg-body textarea, .dlg-body select')
      || el.value.querySelector('.dlg-foot .btn-primary, .dlg-foot .btn-danger');
    if (first) first.focus({ preventScroll: true });
  });
}, { flush: 'post' });

function closed() {
  if (el.value.open) return;
  S.dlg = null;
  const { element, selector } = returnFocus;
  returnFocus.element = null;
  returnFocus.selector = null;
  requestAnimationFrame(() => {
    if (el.value.open) return;
    let target = element && element.isConnected ? element : selector ? document.querySelector(selector) : null;
    if (!target || target.disabled || target.closest('[hidden]')) {
      target = S.phase === 'app' ? document.querySelector('#main .btn-primary') || document.getElementById('me-btn')
        : document.querySelector('#login [data-act="auth-submit"]');
    }
    if (target) target.focus({ preventScroll: true });
  });
}
</script>

<template>
  <dialog id="dlg" ref="el" :class="['dlg', S.dlg?.cls]" aria-labelledby="dlg-title" @click.self="closeDialog" @close="closed">
    <component :is="contents[S.dlg.kind]" v-if="S.dlg" :key="S.dlg.key" v-bind="S.dlg.props" />
  </dialog>
</template>
