<script setup>
import AdminIcon from '../components/AdminIcon.vue';
import AccessPanel from '../settings/AccessPanel.vue';
import AiPanel from '../settings/AiPanel.vue';
import HuaweiPanel from '../settings/HuaweiPanel.vue';
import LoginPanel from '../settings/LoginPanel.vue';
import SessionsPanel from '../settings/SessionsPanel.vue';
import SsoGuide from '../settings/SsoGuide.vue';
import SsoPanel from '../settings/SsoPanel.vue';
import { loginDraft } from '../settings/load.js';
import { ssoDraft } from '../settings/sso.js';
import { S } from '../store.js';

/** SSO 与登录方式一起撤销；换 key 让两张卡片连同未保存的密钥输入一起重来。 */
function undo() {
  S.drafts.login = loginDraft(S.settings.loginMethods);
  S.drafts.sso = ssoDraft(S.settings.sso);
  S.draftRev += 1;
}
</script>

<template>
  <section v-if="S.body.state === 'unsupported'" class="admin-panel"><div class="admin-empty"><AdminIcon name="info" /><h3>离线演示不支持接入设置</h3><p>登录方式、SSO、AI、华为账号、跨域与登录会话会直接改变服务行为，演示模式只读取本地数据。请连接真实服务后在设置中修改。</p><a class="btn btn-quiet" href="index.html">返回前台</a></div></section>
  <div v-else class="admin-settings">
    <SsoPanel :key="'sso' + S.draftRev" @undo="undo" />
    <LoginPanel :key="'login' + S.draftRev" @undo="undo" />
    <SsoGuide />
    <AiPanel /><HuaweiPanel /><AccessPanel /><SessionsPanel />
  </div>
</template>
