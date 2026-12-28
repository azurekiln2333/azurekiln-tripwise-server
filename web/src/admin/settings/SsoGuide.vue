<script setup>
import { computed } from 'vue';
import { S } from '../store.js';

const STEPS = ['配置并测试 SSO 提供方', '开启 SSO 登录', '用 SSO 登录一个管理员账号', '关闭账号密码登录与华为登录'];
const hint = computed(() => (S.ssoAdmins.loading ? '正在检查已通过 SSO 登录的管理员…'
  : S.ssoAdmins.count ? '已有 ' + S.ssoAdmins.count + ' 个未停用的 SSO 管理员。'
    : '还没有管理员通过 SSO 登录过，关闭账号密码会被服务端拒绝。'));
</script>

<template>
  <section id="settings-sso-guide" class="admin-panel">
    <header class="admin-panel-head"><h2>只保留 SSO 登录</h2></header>
    <div class="admin-panel-body">
      <ol class="admin-steps"><li v-for="(text, i) in STEPS" :key="i"><span><strong>第 {{ i + 1 }} 步</strong>{{ text }}</span></li></ol>
      <p class="small muted">{{ hint }}</p>
      <p class="admin-settings-note">应急恢复：启动服务时设置环境变量 <span class="mono">FORCE_PASSWORD_LOGIN=1</span>，或在服务器执行 <span class="mono">node scripts/grant-admin.js &lt;账号&gt;</span> 指定一个管理员账号。关闭账号密码前请先确认 SSO 能成功登录。</p>
    </div>
  </section>
</template>
