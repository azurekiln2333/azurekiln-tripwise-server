import { createApp } from 'vue';
import AdminApp from './AdminApp.vue';
import { applyTheme, boot } from './session.js';
import { TW } from './store.js';

applyTheme(TW.store.get('tw.theme'));
createApp(AdminApp).mount('#root');
boot();
