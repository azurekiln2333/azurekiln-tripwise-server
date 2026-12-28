<script setup>
import { ref } from 'vue';
import BusyButton from '../components/BusyButton.vue';
import DialogHead from '../components/DialogHead.vue';
import FormAlert from '../components/FormAlert.vue';
import { useBusy } from '../feedback.js';
import { closeDialog } from '../overlays.js';

const props = defineProps({
  title: { type: String, required: true },
  text: { type: String, required: true },
  ok: { type: String, default: '确定' },
  danger: Boolean,
  onOk: { type: Function, required: true },
});
const alert = ref(null);
const { busy, run } = useBusy();
const confirm = () => run(async () => {
  try { await props.onOk(); }
  catch (e) { if (e.code !== 'session_expired') alert.value = { message: e.message }; }
});
</script>

<template>
  <DialogHead :title="title" />
  <div class="dlg-body"><p class="lead">{{ text }}</p><FormAlert id="cf-sum" :alert="alert" /></div>
  <div class="dlg-foot"><button type="button" class="btn btn-quiet" data-act="dlg-close" @click="closeDialog">取消</button><BusyButton :class="['btn', danger ? 'btn-danger' : 'btn-primary']" data-act="dlg-ok" :busy="busy" @click="confirm">{{ ok }}</BusyButton></div>
</template>
