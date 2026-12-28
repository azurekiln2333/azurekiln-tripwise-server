<script setup>
import DetailList from '../components/DetailList.vue';
import DialogFrame from '../components/DialogFrame.vue';
import { openDetails, openEditor } from '../dialog.js';
import { dateOnly, dateTime, sourceText } from '../format.js';

// trips 为 null 表示关联行程没读到。
defineProps({ item: { type: Object, required: true }, trips: { type: Array, default: null } });
</script>

<template>
  <DialogFrame title="用户详情" cancel="关闭">
    <DetailList :items="[['昵称', item.nickname], ['账号', item.account], ['来源', sourceText(item.source)], ['角色', item.role === 'admin' ? '管理员' : '普通用户'], ['状态', item.disabled ? '已停用' : '正常'], ['最近登录', dateTime(item.lastLoginAt)], ['创建时间', dateTime(item.createdAt)]]" />
    <h3 class="h3">关联行程</h3>
    <p v-if="!trips" class="small muted">暂时无法读取关联行程。</p>
    <ul v-else-if="trips.length" class="admin-detail-list"><li v-for="t in trips" :key="t.id"><button type="button" class="admin-record-title" data-action="details" data-kind="trips" :data-id="t.id" @click="openDetails('trips', t.id)">{{ t.title }}</button><small>{{ t.destination }} · {{ dateOnly(t.startDate) }} 至 {{ dateOnly(t.endDate) }}</small></li></ul>
    <p v-else class="small muted">该用户还没有行程。</p>
    <template #action><button type="button" class="btn btn-primary" data-action="edit" data-kind="users" :data-id="item.id" @click="openEditor('users', item.id)">编辑用户</button></template>
  </DialogFrame>
</template>
