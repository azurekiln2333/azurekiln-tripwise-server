import { createApp } from 'vue';
import SharePage from './SharePage.vue';

// 沿用用户网页里选过的外观；没有保存时跟随系统。
try {
  const theme = JSON.parse(localStorage.getItem('tw.theme'));
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
} catch (e) { /* 浏览器禁用存储时跟随系统。 */ }

createApp(SharePage).mount('#root');
