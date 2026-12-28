<script setup>
defineProps({ view: { type: String, required: true } });
</script>

<template>
  <template v-if="view === 'trip' || view === 'dest'">
    <div class="skel" style="height:320px;border-radius:0"></div>
    <div class="wrap" style="padding-top:32px"><div class="od-stack" style="--od-gap:14px"><div class="skel" style="height:64px"></div><div class="skel skel-line" style="width:60%"></div><div class="skel skel-line" style="width:40%"></div><div class="skel" style="height:200px"></div></div></div>
  </template>
  <div v-else class="wrap">
    <div class="od-stack" style="--od-gap:12px;padding-top:36px"><div class="skel skel-line" style="width:120px"></div><div class="skel" style="height:40px;width:min(420px,80%)"></div></div>
    <div class="od-grid cards" style="margin-top:32px"><div v-for="i in 3" :key="i" class="skel" style="height:300px"></div></div>
  </div>
</template>
