'use strict';

/**
 * 极简路由器:支持 :param 路径参数与中间件链,零依赖。
 */

class Router {
  constructor() {
    this.routes = []; // { method, segments, handler }
  }

  add(method, pattern, ...handlers) {
    this.routes.push({
      method,
      segments: pattern.split('/').filter(Boolean),
      handlers,
    });
  }

  get(p, ...h) { this.add('GET', p, ...h); }
  post(p, ...h) { this.add('POST', p, ...h); }
  put(p, ...h) { this.add('PUT', p, ...h); }
  delete(p, ...h) { this.add('DELETE', p, ...h); }

  match(method, pathname) {
    const parts = pathname.split('/').filter(Boolean);
    for (const route of this.routes) {
      if (route.method !== method) continue;
      if (route.segments.length !== parts.length) continue;
      const params = {};
      let ok = true;
      for (let i = 0; i < parts.length; i++) {
        const seg = route.segments[i];
        if (seg.startsWith(':')) params[seg.slice(1)] = decodeURIComponent(parts[i]);
        else if (seg !== parts[i]) { ok = false; break; }
      }
      if (ok) return { handlers: route.handlers, params };
    }
    return null;
  }
}

module.exports = { Router };
