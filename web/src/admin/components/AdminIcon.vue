<script setup>
import BaseIcon from '../../shared/BaseIcon.vue';
import { ICONS } from '../icons.js';

defineProps({ name: { type: String, required: true } });
</script>

<template><BaseIcon :paths="ICONS[name]" /></template>
