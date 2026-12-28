<script setup>
import AdminCheck from '../components/AdminCheck.vue';
import AdminField from '../components/AdminField.vue';
import EditorFrame from '../components/EditorFrame.vue';
import { TW } from '../store.js';
import { useEditor } from './editor.js';

const props = defineProps({ id: { type: String, default: null }, item: { type: Object, required: true } });
const { id, item } = props;
const local = !id || (item.source || 'local') === 'local';
const ROLES = [{ value: 'user', label: '普通用户' }, { value: 'admin', label: '管理员' }];

const editor = useEditor({
  nickname: item.nickname || '', account: item.account || '', role: item.role || 'user', password: '', disabled: Boolean(item.disabled),
}, {
  collect({ nickname, account, role, password, disabled }) {
    const errors = {};
    if (!nickname) errors.nickname = '请填写昵称';
    else if (nickname.length > 20) errors.nickname = '昵称不能超过 20 个字';
    if (local && !account) errors.account = '请填写账号';
    else if (local && !/^1[3-9]\d{9}$/.test(account) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(account)) errors.account = '请输入有效的手机号或邮箱';
    if (!id && !password) errors.password = '请填写初始密码';
    else if (password && password.length < 6) errors.password = '密码至少 6 位';
    return { value: { nickname, ...(local && { account }), role, disabled, ...(password && { password }) }, errors };
  },
  save: (value) => (id ? TW.admin.users.update(id, value) : TW.admin.users.create(value)),
});
const { bind, values } = editor;
</script>

<template>
  <EditorFrame :title="id ? '编辑用户' : '添加用户'" :sub="id ? '修改账号、角色或状态' : '创建后即可登录'" :editor="editor" action="save-user">
    <AdminField v-bind="bind('nickname')" label="昵称" maxlength="20" autocomplete="nickname" />
    <AdminField v-bind="bind('account')" label="账号" :optional="!local" maxlength="100" autocomplete="off" :disabled="!local" :hint="local ? '使用手机号或邮箱；修改后原账号立即失效。' : '仅本地账号可以修改登录账号。'" />
    <AdminField v-bind="bind('role')" label="角色" :options="ROLES" />
    <AdminField v-bind="bind('password')" :label="id ? '重置密码' : '初始密码'" :optional="Boolean(id)" type="password" minlength="6" autocomplete="new-password" :hint="id ? '留空表示不修改；填写后该用户现有登录会话会失效。' : '至少 6 位。'" />
    <AdminCheck id="edit-disabled" v-model="values.disabled" label="停用账号" help="停用后不能登录，现有登录会话也会失效。" />
  </EditorFrame>
</template>
