// 构建三个页面到 web/dist。每页单独打成一个脚本，file:// 离线演示才能直接打开。
import { cpSync } from 'node:fs';
import path from 'node:path';
import { build } from 'vite';

const root = import.meta.dirname;
const pages = { app: 'index.html', share: 'share.html', admin: 'admin.html' };

for (const [index, [name, html]] of Object.entries(pages).entries()) {
  await build({
    configFile: path.join(root, 'vite.config.mjs'),
    logLevel: 'warn',
    build: {
      emptyOutDir: index === 0,
      rolldownOptions: { input: { [name]: path.join(root, html) } },
    },
  });
}
// 接口层、样式和图片不参与打包，原样发布，地址与源码目录一致。
cpSync(path.join(root, 'assets'), path.join(root, 'dist/assets'), { recursive: true });
console.log('网页已构建到 web/dist');
