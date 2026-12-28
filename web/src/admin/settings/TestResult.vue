<script setup>
import AdminIcon from '../components/AdminIcon.vue';

defineProps({ result: { type: Object, default: null } });
</script>

<template><div v-if="result" :class="['alert', result.ok ? 'alert-ok' : 'alert-bad']" role="status"><AdminIcon name="info" /><span>{{ result.text }}</span></div></template>
