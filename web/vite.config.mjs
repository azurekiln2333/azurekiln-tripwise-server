import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

/**
 * file:// 不能加载 type="module"，也不接受带 crossorigin 的本地文件。
 * 构建产物是单个经典脚本，改成 defer 后部署和离线打开走同一份文件。
 */
const classicScripts = () => ({
  name: 'tripwise-classic-scripts',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler: (html) => html.replace(/<script type="module" crossorigin /g, '<script defer '),
  },
});

export default defineConfig({
  root: import.meta.dirname,
  base: './',
  publicDir: false,
  plugins: [vue(), classicScripts()],
  define: { __VUE_OPTIONS_API__: 'false' },
  build: {
    outDir: 'dist',
    modulePreload: false,
    rolldownOptions: { output: { format: 'iife', entryFileNames: 'assets/[name].js' } },
  },
  server: { proxy: { '/api': 'http://localhost:17652' } },
});
