<script setup>
defineProps({ id: { type: String, required: true }, label: { type: String, required: true }, help: { type: String, required: true } });
const model = defineModel({ type: Boolean });
</script>

<template><label class="admin-check"><input :id="id" v-model="model" type="checkbox"><span class="od-field"><strong>{{ label }}</strong><small>{{ help }}</small></span></label></template>
