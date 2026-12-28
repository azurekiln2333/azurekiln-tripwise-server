<script setup>
import { signOut } from '../session.js';
import { S } from '../store.js';
</script>

<template>
  <div class="admin-auth-card">
    <div class="admin-auth-head"><h1>当前账号没有管理员权限</h1><p>已登录 <strong>{{ S.me?.nickname || S.me?.account || '当前账号' }}</strong>{{ S.me?.account ? '（' + S.me.account + '）' : '' }}，请使用管理员账号，或返回前台继续使用。</p></div>
    <div class="od-stack admin-auth-fields"><a class="btn btn-primary btn-block" href="index.html">返回前台</a><button type="button" class="btn btn-quiet btn-block" data-action="sign-out" @click="signOut">退出登录</button></div>
  </div>
</template>
