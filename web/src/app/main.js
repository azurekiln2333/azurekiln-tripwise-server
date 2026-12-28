import { createApp } from 'vue';
import App from './App.vue';
import { boot } from './session.js';

createApp(App).mount('#root');
boot();
