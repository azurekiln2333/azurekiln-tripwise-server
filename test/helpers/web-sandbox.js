'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { randomUUID } = require('node:crypto');

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.has(String(key)) ? values.get(String(key)) : null,
    setItem: (key, value) => values.set(String(key), String(value)),
    removeItem: (key) => values.delete(String(key)),
    clear: () => values.clear(),
    key: (index) => [...values.keys()][index] ?? null,
    get length() { return values.size; },
    snapshot: () => Object.fromEntries(values),
  };
}

function response(status, data) {
  return { ok: status >= 200 && status < 300, status, json: async () => data };
}

// 资产按文件名执行；destinations.js 只挂数据到 window.TW_CORE，planning.js 挂领域函数到
// window.TW_PLANNING，api.js 之后按需读取。
function runAsset(context, name) {
  vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../../web/assets', name), 'utf8'), context, { filename: name });
}

function loadApi({ href = 'http://localhost:17652/', fetchImpl, storage = {}, sessionStorage: tabStorage = {} } = {}) {
  const requests = [];
  const replacements = [];
  const assignments = [];
  const location = new URL(href);
  location.assign = (value) => { assignments.push(value); location.href = new URL(value, location.href).href; };
  const localStorage = memoryStorage(storage);
  const sessionStorage = memoryStorage(tabStorage);
  const context = vm.createContext({
    location, localStorage, sessionStorage,
    history: { replaceState(_state, _title, value) { replacements.push(value); location.href = new URL(value, location.href).href; } },
    fetch: async (url, options = {}) => {
      requests.push({ url, ...options });
      if (!fetchImpl) throw new Error('No fetch implementation supplied');
      return fetchImpl(url, options);
    },
    AbortController, URL, URLSearchParams, setTimeout, clearTimeout,
    crypto: { randomUUID }, console,
  });
  context.window = context;
  runAsset(context, 'destinations.js');
  runAsset(context, 'planning.js');
  runAsset(context, 'api.js');
  return { TW: context.TW, context, location, requests, replacements, assignments, localStorage, sessionStorage };
}

module.exports = { loadApi, memoryStorage, response };
