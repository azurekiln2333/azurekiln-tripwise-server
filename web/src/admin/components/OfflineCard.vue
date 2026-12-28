<script setup>
import { ref } from 'vue';
import { reconnect, useDemo } from '../session.js';
import { S } from '../store.js';

const base = ref(S.conn?.base || '');
</script>

<template>
  <div class="admin-auth-card">
    <div class="admin-auth-head"><h1>未连接服务</h1><p>{{ S.notice || '连不上服务，请确认地址后重试。' }}</p></div>
    <div class="od-stack admin-auth-fields">
      <div class="field"><label for="admin-base">服务地址</label><input id="admin-base" v-model="base" class="input" type="url" placeholder="https://trip.example.com" autocomplete="url"></div>
      <button type="button" class="btn btn-primary btn-block" data-action="reconnect" @click="reconnect(base)">重新连接</button>
      <button type="button" class="btn btn-ghost btn-block" data-action="use-demo" @click="useDemo">使用离线演示</button>
    </div>
    <p class="admin-auth-foot"><a class="link-btn" href="index.html">返回旅行前台</a></p>
  </div>
</template>
