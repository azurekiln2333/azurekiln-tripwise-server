'use strict';

const fs = require('fs');
const http = require('http');
const path = require('path');
const { URL } = require('url');
const config = require('./config');
const { Router } = require('./router');
const db = require('./db');
const authRoutes = require('./routes/auth');
const tripsRoutes = require('./routes/trips');
const catalogRoutes = require('./routes/catalog');
const aiRoutes = require('./routes/ai');
const { serveStatic } = require('./static');
const appSettings = require('./app-settings');

const router = new Router();

router.get('/api/health', (ctx) => {
  ctx.json(200, {
    status: 'ok',
    version: config.appVersion,
    service: 'azurekiln-tripwise-server',
    authMode: 'local',
    time: new Date().toISOString(),
  });
});

authRoutes.registerRoutes(router);
tripsRoutes.registerRoutes(router);
catalogRoutes.registerRoutes(router);
aiRoutes.registerRoutes(router);
require('./routes/admin').registerRoutes(router);
require('./routes/oidc').registerRoutes(router);
require('./routes/admin-sso').registerRoutes(router);
require('./routes/admin-settings').registerRoutes(router);

function cors(req, res) {
  const origins = appSettings.corsOrigins();
  if (!origins.length) res.setHeader('Access-Control-Allow-Origin', '*');
  else {
    res.setHeader('Vary', 'Origin');
    if (origins.includes(req.headers.origin)) {
      res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
    }
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 1024 * 1024) {
        reject(new Error('payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (_) {
        reject(new Error('invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

/** 把响应缓存到内存，等 db.flush() 提交成功后再真正发出；失败时改发 503。 */
function captureResponse(res) {
  const original = { writeHead: res.writeHead.bind(res), end: res.end.bind(res) };
  const captured = { status: 200, headers: null, body: null, ended: false };
  res.writeHead = (status, statusMessage, headers) => {
    captured.status = status;
    const extra = typeof statusMessage === 'object' && statusMessage !== null ? statusMessage : headers;
    if (extra) captured.headers = extra;
    return res;
  };
  res.end = (chunk) => {
    captured.ended = true;
    if (chunk !== undefined && chunk !== null && typeof chunk !== 'function') captured.body = chunk;
    return res;
  };
  Object.defineProperty(res, 'writableEnded', { configurable: true, get: () => captured.ended });
  return {
    deliver() {
      if (captured.headers) original.writeHead(captured.status, captured.headers);
      else original.writeHead(captured.status);
      original.end(captured.body === null ? undefined : captured.body);
    },
    fail() {
      original.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
      original.end(JSON.stringify({ error: 'storage_unavailable', error_description: '存储暂时不可用，请稍后重试' }));
    },
    get ended() { return captured.ended; },
  };
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  cors(req, res);
  const rawPath = req.url.split('?')[0];
  if (rawPath !== '/api' && !rawPath.startsWith('/api/')) {
    serveStatic(req, res, rawPath);
    return;
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname.replace(/\/+$/, '') || '/';
  const matched = router.match(req.method, pathname);
  if (!matched) {
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'not_found', error_description: `无此接口: ${req.method} ${pathname}` }));
    return;
  }

  const ctx = {
    req,
    res,
    params: matched.params,
    query: Object.fromEntries(url.searchParams.entries()),
    body: {},
    json(status, payload) {
      if (res.writableEnded) return;
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(payload));
    },
  };

  // API 写请求：先缓存响应，提交数据库事务成功后再发出。
  const response = captureResponse(res);
  try {
    if (['POST', 'PUT', 'DELETE'].includes(req.method)) {
      ctx.body = await readBody(req);
    }
    for (const handler of matched.handlers) {
      await handler(ctx);
      if (response.ended) break;
    }
    if (!response.ended) {
      ctx.json(500, { error: 'internal', error_description: '处理器未返回响应' });
    }
  } catch (err) {
    console.error('[server]', req.method, pathname, err);
    if (!response.ended) {
      const status = err.message === 'invalid JSON body' ? 400
        : err.message === 'payload too large' ? 413 : 500;
      ctx.json(status, { error: 'internal', error_description: err.message });
    }
  }

  try {
    await db.flush();
    response.deliver();
  } catch (err) {
    // 提交已重试过（db.js）仍失败：fail-stop，进程退出后重启再从数据库载入。
    console.error('[server] commit failed:', err.message);
    response.fail();
    startFailStop(err);
  }
});

let shuttingDown = false;
let failStopping = false;

/**
 * 存储不可恢复（提交重试耗尽 / 实例锁连接断开）时：告诉运维、停止监听、
 * 最多等 2 秒让在途请求把 503 回完，然后以非零码退出，由 compose 重启策略重新拉起。
 */
function startFailStop(reason) {
  if (failStopping) return;
  failStopping = true;
  const message = reason && reason.message ? reason.message : String(reason);
  console.error(`[tripwise-server] 数据库提交失败，进程退出以从数据库重新载入：${message}`);
  server.close();
  server.closeIdleConnections?.();
  setTimeout(() => process.exit(1), 2000).unref();
}

async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  const hardExit = setTimeout(() => process.exit(0), 5000);
  hardExit.unref();
  server.close();
  db.stopPruneTimer();
  try { await db.flush(); } catch (err) { console.error('[tripwise-server] final flush failed:', err.message); }
  try { await db.close(); } catch (err) { console.error('[tripwise-server] close failed:', err.message); }
  process.exit(0);
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, shutdown);

async function main() {
  // 连接、实例锁、迁移、全量载入都要在监听之前完成。
  // 实例锁连接断开同样走 fail-stop：锁丢了就可能出现第二个实例写库。
  await db.init({ onFatal: startFailStop });
  db.startPruneTimer();
  // 没有可用管理员时创建初始管理员，初始密码只打印到启动日志，数据库只存哈希。
  const initialAdmin = await require('./bootstrap').ensureAdmin();
  // 启动期的写入（初始管理员、审计）在监听前提交，失败即不启动。
  await db.flush();
  server.listen(config.port, config.host, () => {
    // 初始管理员行先于 listening 行输出：等待 listening 的脚本和测试此时已能读到它。
    if (initialAdmin) {
      console.log(`[tripwise-server] 初始管理员账号 ${initialAdmin.account} 初始密码 ${initialAdmin.password}（打开 /admin 登录后请立即修改密码）`);
    }
    console.log(`[tripwise-server] listening on http://localhost:${server.address().port}`);
    console.log(`[tripwise-server] authMode=local`);
    console.log(`[tripwise-server] store=sql`);
    if (!fs.existsSync(path.join(config.webDir, 'index.html'))) {
      console.warn('[tripwise-server] 网页还没有构建，打开首页会是 404。请先运行 npm install 和 npm run build');
    }
  });
}

main().catch((err) => {
  console.error('[tripwise-server] 启动失败:', err.message);
  process.exit(1);
});

module.exports = server;
