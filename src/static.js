'use strict';

const fs = require('fs');
const path = require('path');
const config = require('./config');
const appSettings = require('./app-settings');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};
// 只追加管理员保存的 origin，绝不让请求 query 自行授权跨源连接。
let cspCache;
function contentSecurityPolicy() {
  const access = appSettings.get('access');
  const ota = appSettings.get('ota');
  const imageOrigins = [...new Set([...(access.webImageOrigins || []), ...(ota.imageOrigins || [])])];
  const key = JSON.stringify([access.updatedAt, access.webApiOrigins, access.webImageOrigins, ota.updatedAt, ota.imageOrigins]);
  if (!cspCache || cspCache.key !== key) {
    cspCache = { key, value: [
      "default-src 'self'",
      ["img-src 'self' data: blob:", ...imageOrigins].join(' '),
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      ["connect-src 'self'", ...access.webApiOrigins].join(' '),
      "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'",
    ].join('; ') };
  }
  return cspCache.value;
}

function reply(req, res, status, text) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(req.method === 'HEAD' ? undefined : text);
  return true;
}

function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return reply(req, res, 404, 'Not Found');
  let decoded;
  try { decoded = decodeURIComponent(pathname); }
  catch (_) { return reply(req, res, 400, 'Bad Request'); }
  // 在 URL 规范化前拒绝穿越、隐藏文件和 Windows 路径分隔符。
  if (!decoded.startsWith('/') || /[\0\\:]/.test(decoded)
      || decoded.split('/').some((part) => part.startsWith('.'))) {
    return reply(req, res, 404, 'Not Found');
  }
  if (decoded === '/admin/' || decoded === '/share/') {
    const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
    res.writeHead(301, { Location: decoded.slice(0, -1) + query });
    res.end();
    return true;
  }
  const aliases = { '/': '/index.html', '/admin': '/admin.html', '/share': '/share.html' };
  const file = path.resolve(config.webDir, '.' + (aliases[decoded] || decoded));
  if (!file.startsWith(config.webDir + path.sep)) return reply(req, res, 404, 'Not Found');
  let stat;
  try {
    // 同时限制符号链接的真实目标，防止 WEB_DIR 内链接泄露外部文件。
    const root = fs.realpathSync(config.webDir);
    if (!fs.realpathSync(file).startsWith(root + path.sep)) return reply(req, res, 404, 'Not Found');
    stat = fs.statSync(file);
    if (!stat.isFile()) return reply(req, res, 404, 'Not Found');
  } catch (_) { return reply(req, res, 404, 'Not Found'); }
  const ext = path.extname(file).toLowerCase();
  res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
  if (ext === '.html') {
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Content-Security-Policy', contentSecurityPolicy());
  } else {
    const etag = `W/"${stat.size}-${stat.mtimeMs}"`;
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('ETag', etag);
    const candidates = (req.headers['if-none-match'] || '').split(',').map((value) => value.trim());
    if (candidates.includes('*') || candidates.some((value) => value.replace(/^W\//, '') === etag.slice(2))) {
      res.writeHead(304);
      res.end();
      return true;
    }
  }
  res.setHeader('Content-Length', stat.size);
  res.writeHead(200);
  if (req.method === 'HEAD') res.end();
  else fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  return true;
}

module.exports = { serveStatic, contentSecurityPolicy };
