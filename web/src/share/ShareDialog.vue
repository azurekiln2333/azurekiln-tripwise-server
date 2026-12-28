<script setup>
import { ref, watch } from 'vue';
import ShareForm from './ShareForm.vue';
import { share } from './dialog.js';

const el = ref(null);
watch(() => share.trip, (trip) => {
  if (!trip || el.value.open) return;
  el.value.showModal();
  document.getElementById('share-dates').focus();
}, { flush: 'post' });

function closed() {
  const target = share.trigger?.isConnected ? share.trigger
    : document.querySelector('[data-act="share-trip"]') || document.getElementById('main');
  share.trip = null;
  share.trigger = null;
  target?.focus({ preventScroll: true });
}
</script>

<template>
  <dialog id="share-dialog" ref="el" class="dlg share-dialog" aria-labelledby="share-title" @click.self="el.close()" @close="closed"><ShareForm v-if="share.trip" :trip="share.trip" @close="el.close()" /></dialog>
</template>
