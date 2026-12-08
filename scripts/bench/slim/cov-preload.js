'use strict';
// 通过 NODE_OPTIONS=--require 注入。测试用 child.kill() 结束服务进程（Windows 上是 TerminateProcess，
// 不会走退出钩子），NODE_V8_COVERAGE 因此不会落盘。这里在每个 HTTP 响应结束后 2ms、以及每 100ms
// 调一次 v8.takeCoverage()：每次写一份新报告并重置计数，合并时取并集（任一快照 count>0 即执行过）。
// 用法见 cov-merge.js 顶部。
if (process.env.NODE_V8_COVERAGE) {
  const v8 = require('node:v8');
  const http = require('node:http');
  let pending = null;
  const take = () => { pending = null; try { v8.takeCoverage(); } catch (_) { /* 目录已回收 */ } };
  const soon = () => { if (!pending) pending = setTimeout(take, 2); };
  const end = http.ServerResponse.prototype.end;
  http.ServerResponse.prototype.end = function patchedEnd(...args) { const r = end.apply(this, args); soon(); return r; };
  setInterval(take, 100).unref();
}
