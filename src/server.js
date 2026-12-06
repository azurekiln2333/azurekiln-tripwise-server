'use strict';

const http = require('http');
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

  try {
    if (['POST', 'PUT', 'DELETE'].includes(req.method)) {
      ctx.body = await readBody(req);
    }
    for (const handler of matched.handlers) {
      await handler(ctx);
      if (res.writableEnded) break;
    }
    if (!res.writableEnded) {
      ctx.json(500, { error: 'internal', error_description: '处理器未返回响应' });
    }
  } catch (err) {
    console.error('[server]', req.method, pathname, err);
    if (!res.writableEnded) {
      const status = err.message === 'invalid JSON body' ? 400
        : err.message === 'payload too large' ? 413 : 500;
      ctx.json(status, { error: 'internal', error_description: err.message });
    }
  }
});

db.load();
db.pruneRevoked();

// 没有可用管理员时创建初始管理员，初始密码只打印到启动日志，数据库只存哈希。
const initialAdmin = require('./bootstrap').ensureAdmin();

server.listen(config.port, config.host, () => {
  // 初始管理员行先于 listening 行输出：等待 listening 的脚本和测试此时已能读到它。
  if (initialAdmin) {
    console.log(`[tripwise-server] 初始管理员账号 ${initialAdmin.account} 初始密码 ${initialAdmin.password}（打开 /admin 登录后请立即修改密码）`);
  }
  console.log(`[tripwise-server] listening on http://localhost:${server.address().port}`);
  console.log(`[tripwise-server] authMode=local`);
  console.log(`[tripwise-server] dataDir=${config.dataDir}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    db.saveNow();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  });
}

module.exports = server;
