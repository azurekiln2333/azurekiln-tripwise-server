<script setup>
import AppIcon from './AppIcon.vue';

defineProps({ checked: Boolean, label: { type: String, required: true } });
</script>

<template>
  <button type="button" class="check" role="checkbox" :aria-checked="checked ? 'true' : 'false'" :aria-label="label"><span class="box"><AppIcon name="check" /></span></button>
</template>
