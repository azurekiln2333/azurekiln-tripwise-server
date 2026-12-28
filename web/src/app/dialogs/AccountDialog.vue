<script setup>
import AppIcon from '../components/AppIcon.vue';
import DialogHead from '../components/DialogHead.vue';
import { initial } from '../format.js';
import { closeDialog } from '../overlays.js';
import { S } from '../store.js';

const SOURCES = { local: '账号密码', huawei: '华为账号', sso: 'SSO 单点登录' };
</script>

<template>
  <DialogHead title="账号信息" />
  <div id="acct-body" class="dlg-body">
    <div v-if="S.account.error" class="alert alert-bad"><AppIcon name="alert" /><span>{{ S.account.error }}</span></div>
    <template v-else-if="S.account.user">
      <div class="od-row" style="--od-gap:14px"><span class="avatar avatar-lg">{{ initial(S.account.user.nickname) }}</span><div class="od-fill"><b>{{ S.account.user.nickname }}</b><span class="muted small" style="display:block">{{ S.account.user.account }}</span></div></div>
      <dl class="kv"><dt>登录方式</dt><dd>{{ SOURCES[S.account.user.source] || S.account.user.source }}</dd><dt>角色</dt><dd>{{ S.account.user.role === 'admin' ? '管理员' : '普通用户' }}</dd><dt>用户 ID</dt><dd class="mono small">{{ S.account.user.id }}</dd><dt>数据来源</dt><dd>{{ S.conn.mode === 'remote' ? '服务端 ' + S.conn.base : '离线演示（本浏览器）' }}</dd></dl>
    </template>
    <div v-else class="skel" style="height:160px"></div>
  </div>
  <div class="dlg-foot"><button type="button" class="btn btn-primary" data-act="dlg-close" @click="closeDialog">好的</button></div>
</template>
