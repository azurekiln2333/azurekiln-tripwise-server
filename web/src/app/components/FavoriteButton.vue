<script setup>
import { computed } from 'vue';
import AppIcon from './AppIcon.vue';
import { S } from '../store.js';
import { setFavorite } from '../trip.js';

const props = defineProps({ dest: { type: Object, required: true }, labelled: Boolean });
const on = computed(() => S.favs.includes(props.dest.id));
</script>

<template>
  <button type="button" data-act="fav" :data-id="dest.id" :aria-pressed="on ? 'true' : 'false'" :aria-label="'收藏' + dest.name" @click="setFavorite(dest.id, !on)"><AppIcon name="heart" /><span v-if="labelled" class="fav-label">{{ on ? '已收藏' : '收藏' }}</span></button>
</template>
