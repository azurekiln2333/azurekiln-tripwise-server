'use strict';

/**
 * 把 web/src 里的真实 Vue 组件放进 jsdom 运行。
 *
 * 测试只在自己的打包入口里导出要检查的组件和状态，不向生产页面增加测试入口。
 * 接口层脚本与真实页面一样先执行；changes 把历史缺陷注入某个源文件，只影响这一次打包。
 */
const fs = require('node:fs');
const path = require('node:path');
const { after } = require('node:test');
const { randomUUID } = require('node:crypto');
const { JSDOM, VirtualConsole } = require('jsdom');
const { invalidMutant } = require('../props/mutants');

const web = path.resolve(__dirname, '../../web');
const PAGES = {
  app: { html: 'index.html', scripts: ['destinations.js', 'planning.js', 'api.js'] },
  admin: { html: 'admin.html', scripts: ['destinations.js', 'planning.js', 'api.js', 'admin-api.js'] },
  share: { html: 'share.html', scripts: [] },
};
const bundles = new Map();
const windows = [];
// 关掉页面里还没到点的定时器（如提示自动消失），测试进程才能马上结束。
after(() => windows.forEach((window) => window.close()));

/** 读取源文件并应用一处修改；修改点不唯一说明建场无效，不能算作抓到缺陷。 */
function mutated(page, { id, file, before, after }) {
  const filename = path.join(web, 'src', page, file);
  const source = fs.readFileSync(filename, 'utf8').replace(/\r\n/g, '\n');
  if (source.split(before).length !== 2) throw invalidMutant(id);
  return [filename.replaceAll('\\', '/'), source.replace(before, () => after)];
}

async function bundle(page, entry, changes) {
  const key = JSON.stringify([page, entry, changes]);
  if (bundles.has(key)) return bundles.get(key);
  const edits = new Map(changes.map((change) => mutated(page, change)));
  const { build } = await import('vite');
  const { default: vue } = await import('@vitejs/plugin-vue');
  const id = path.join(web, 'src', page, 'test-entry.js').replaceAll('\\', '/');
  const result = await build({
    configFile: false, root: web, logLevel: 'error', publicDir: false,
    define: { 'process.env.NODE_ENV': '"development"', __VUE_OPTIONS_API__: 'false', __VUE_PROD_DEVTOOLS__: 'false' },
    plugins: [{
      name: 'test-entry', enforce: 'pre',
      resolveId: (source) => (source === id ? id : null),
      load: (file) => (file === id ? "export { createApp, nextTick } from 'vue';\n" + entry : edits.get(file) ?? null),
    }, vue()],
    build: { write: false, minify: false, lib: { entry: id, formats: ['iife'], name: 'testViews' } },
  });
  const { code } = [].concat(result)[0].output[0];
  bundles.set(key, code);
  return code;
}

/** jsdom 没有实现弹窗，只补上打开、关闭和 close 事件。 */
function polyfillDialog(window) {
  const proto = window.HTMLDialogElement.prototype;
  proto.showModal = function showModal() { this.open = true; };
  proto.close = function close() {
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent(new window.Event('close'));
  };
}

/**
 * 打开一个只含接口层与指定组件的页面。
 * 返回 entry 的全部导出，以及 mount / html / $ / click / type / settle 等操作；warnings 收集 Vue 的警告与未处理的错误。
 */
async function openViews(page, entry, { href = 'https://trip.example.test/', changes = [], fetchImpl, storage = {} } = {}) {
  const code = await bundle(page, entry, changes);
  const warnings = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('warn', (...args) => warnings.push(args.join(' ')));
  virtualConsole.on('error', (...args) => warnings.push(args.join(' ')));
  virtualConsole.on('jsdomError', (error) => { if (error.type !== 'not-implemented') warnings.push(String(error.cause || error)); });
  const { window } = new JSDOM('<!doctype html><body><div id="root"></div></body>', {
    url: href, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole,
  });
  windows.push(window);
  const requests = [];
  Object.assign(window, {
    TextEncoder, TextDecoder, AbortController,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    scrollTo() {},
    fetch: async (url, options = {}) => {
      requests.push({ url, ...options });
      if (!fetchImpl) throw new Error('No fetch implementation supplied');
      return fetchImpl(url, options);
    },
  });
  window.crypto.randomUUID ||= randomUUID;
  window.Element.prototype.scrollIntoView = () => {};
  window.Element.prototype.scrollTo = () => {};
  polyfillDialog(window);
  for (const [key, value] of Object.entries(storage)) window.localStorage.setItem(key, value);
  for (const name of PAGES[page].scripts) window.eval(fs.readFileSync(path.join(web, 'assets', name), 'utf8'));
  window.eval(code + '\nwindow.testViews = testViews;');
  const { createApp, nextTick, ...exported } = window.testViews;

  const { document } = window;
  const $ = (selector) => document.querySelector(selector);
  /** 等异步操作、界面更新和聚焦都完成。 */
  const settle = async () => {
    for (let i = 0; i < 5; i++) await new Promise((resolve) => { setImmediate(resolve); });
    await nextTick();
    await new Promise((resolve) => { window.requestAnimationFrame(resolve); });
  };
  function mount(component, props) {
    const root = document.createElement('div');
    document.body.append(root);
    const app = createApp(component, props);
    app.mount(root);
    return root;
  }
  /** 界面当前的 HTML；控件的实时取值写回属性，断言看到的就是用户看到的。 */
  function markup(root) {
    const copy = root.cloneNode(true);
    const live = root.querySelectorAll('input, option, textarea');
    copy.querySelectorAll('input, option, textarea').forEach((el, i) => {
      if (el.tagName === 'OPTION') el.toggleAttribute('selected', live[i].selected);
      else if (el.type === 'checkbox') el.toggleAttribute('checked', live[i].checked);
      else if (el.tagName === 'TEXTAREA') el.textContent = live[i].value;
      else el.setAttribute('value', live[i].value);
    });
    return copy.innerHTML;
  }
  /** 渲染一次组件并返回它的 HTML。 */
  function html(component, props) {
    const root = document.createElement('div');
    const app = createApp(component, props);
    app.mount(root);
    const text = markup(root);
    app.unmount();
    return text;
  }
  async function click(selector) {
    $(selector).click();
    await settle();
  }
  async function type(selector, value) {
    const el = $(selector);
    el.value = value;
    el.dispatchEvent(new window.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    await nextTick();
  }
  return { ...exported, TW: window.TW, window, document, requests, warnings, $, mount, html, markup, click, type, settle };
}

module.exports = { openViews, PAGES };
