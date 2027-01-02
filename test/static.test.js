'use strict';

const { bailWithoutDatabase } = require('./helpers/db');

if (bailWithoutDatabase()) return;

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { startServer, makeTempDir, recycleTempDir } = require('./helpers/server');

let server;
before(async () => { server = await startServer(); });
after(async () => { await server?.stop(); });

test('all page aliases serve HTML with security and cache headers', async () => {
  for (const page of ['/', '/index.html', '/admin', '/admin.html', '/share', '/share.html']) {
    const response = await fetch(server.base + page);
    assert.equal(response.status, 200, page);
    assert.match(response.headers.get('content-type'), /^text\/html/);
    assert.equal(response.headers.get('cache-control'), 'no-cache');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('referrer-policy'), 'same-origin');
    assert.equal(response.headers.get('x-frame-options'), 'DENY');
    assert.match(response.headers.get('content-security-policy'), /default-src 'self'/);
    assert.match(await response.text(), /<!doctype html>/i);
  }
});

test('assets return MIME, length and revalidate using ETag', async () => {
  for (const [file, mime] of [['style.css', 'text/css'], ['api.js', 'text/javascript'], ['stock/kyoto.jpg', 'image/jpeg']]) {
    const response = await fetch(`${server.base}/assets/${file}`);
    assert.equal(response.status, 200);
    assert.ok(response.headers.get('content-type').startsWith(mime));
    assert.equal(response.headers.get('cache-control'), 'public, max-age=300');
    const bytes = new Uint8Array(await response.arrayBuffer());
    assert.equal(bytes.length, Number(response.headers.get('content-length')));
    const cached = await fetch(`${server.base}/assets/${file}`, { headers: { 'If-None-Match': response.headers.get('etag') } });
    assert.equal(cached.status, 304);
    assert.equal(await cached.text(), '');
  }
});

test('HEAD returns GET headers without a body', async () => {
  const response = await fetch(server.base + '/', { method: 'HEAD' });
  assert.equal(response.status, 200);
  assert.ok(Number(response.headers.get('content-length')) > 0);
  assert.equal(await response.text(), '');
});

test('page redirects preserve the query string', async () => {
  for (const page of ['admin', 'share']) {
    const response = await fetch(`${server.base}/${page}/?demo=1`, { redirect: 'manual' });
    assert.equal(response.status, 301);
    assert.equal(response.headers.get('location'), `/${page}?demo=1`);
  }
});

test('raw traversal, hidden files and malformed encoding cannot access files', async () => {
  // fetch 会规范化 ..，这里使用原始 HTTP 路径验证服务端边界。
  for (const [requestPath, status] of [
    ['/assets/../package.json', 404], ['/%2e%2e/package.json', 404],
    ['/.env', 404], ['/assets/.git/config', 404], ['/assets/%5csecret', 404],
    ['/assets/%00foo', 404], ['/assets/style.css:stream', 404], ['/%zz', 400],
  ]) {
    await new Promise((resolve, reject) => {
      http.get(server.base, { path: requestPath }, (res) => {
        res.resume();
        try { assert.equal(res.statusCode, status, requestPath); resolve(); }
        catch (err) { reject(err); }
      }).on('error', reject);
    });
  }
});

test('unknown API stays JSON and unknown pages and unsupported methods are plain 404', async () => {
  const api = await fetch(server.base + '/api/nope');
  assert.equal(api.status, 404);
  assert.equal((await api.json()).error, 'not_found');
  for (const [url, method] of [['/missing', 'GET'], ['/assets/', 'GET'], ['/', 'POST']]) {
    const response = await fetch(server.base + url, { method });
    assert.equal(response.status, 404);
    assert.equal(await response.text(), 'Not Found');
  }
});

test('default CSP keeps connect-src to self and never derives it from the query', async () => {
  for (const page of ['/', '/admin', '/share', '/?api=https://evil.example.test', '/?api=*']) {
    const response = await fetch(server.base + page);
    assert.equal(response.status, 200, page);
    const csp = response.headers.get('content-security-policy');
    assert.match(csp, /connect-src 'self'(;|$)/, page);
    assert.ok(!/connect-src[^;]*https?:\/\//.test(csp), page);
    assert.ok(!csp.includes('evil.example.test'), page);
    assert.ok(!/connect-src[^;]*\*/.test(csp), page);
  }
});

test('saved API origins are added to connect-src only', async () => {
  const trusted = await startServer({}, {
    settings: { access: { webApiOrigins: ['http://127.0.0.1:18787', 'https://api.example.test'] } },
  });
  try {
    for (const page of ['/', '/admin', '/share', '/?api=https://evil.example.test']) {
      const csp = (await fetch(trusted.base + page)).headers.get('content-security-policy');
      assert.equal(
        (csp.match(/connect-src[^;]*/) || [''])[0],
        "connect-src 'self' http://127.0.0.1:18787 https://api.example.test",
        page,
      );
      assert.ok(!csp.includes('evil.example.test'), page);
      assert.match(csp, /default-src 'self'/);
    }
  } finally { await trusted.stop(); }
});

test('saved image origins are added to img-src only and deduplicated', async () => {
  const trusted = await startServer({}, {
    settings: {
      access: { webImageOrigins: ['https://dimg04.c-ctrip.com', 'https://img.alicdn.com'] },
      ota: { imageOrigins: ['https://img.alicdn.com', 'https://gw.alicdn.com'] },
    },
  });
  try {
    for (const page of ['/', '/admin', '/share', '/?img=https://evil.example.test']) {
      const csp = (await fetch(trusted.base + page)).headers.get('content-security-policy');
      assert.equal(
        (csp.match(/img-src[^;]*/) || [''])[0],
        "img-src 'self' data: blob: https://dimg04.c-ctrip.com https://img.alicdn.com https://gw.alicdn.com",
        page,
      );
      assert.match(csp, /connect-src 'self'(;|$)/, page);
      assert.ok(!csp.includes('evil.example.test'), page);
    }
  } finally { await trusted.stop(); }
});

test('obsolete origin environment variables are ignored even when malformed', async () => {
  const isolated = await startServer({ WEB_API_ORIGINS: 'https://user:dummy@api.example.test/path', CORS_ORIGINS: 'not an origin' });
  try {
    const response = await fetch(isolated.base + '/');
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-security-policy'), /connect-src 'self'(;|$)/);
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
  } finally { await isolated.stop(); }
});

test('WEB_DIR serves a custom root and rejects symlinks outside it', async (t) => {
  const root = makeTempDir('web-');
  fs.mkdirSync(path.join(root, 'public'));
  fs.writeFileSync(path.join(root, 'public/index.html'), '<!doctype html><title>custom root</title>');
  fs.writeFileSync(path.join(root, 'secret.txt'), 'outside');
  const custom = await startServer({ WEB_DIR: path.join(root, 'public') });
  try {
    assert.match(await (await fetch(custom.base)).text(), /custom root/);
    try { fs.symlinkSync(path.join(root, 'secret.txt'), path.join(root, 'public/link.txt')); }
    catch (err) { if (err.code === 'EPERM') { t.diagnostic('symlink creation needs Windows privilege'); return; } throw err; }
    assert.equal((await fetch(custom.base + '/link.txt')).status, 404);
  } finally { await custom.stop(); recycleTempDir(root); }
});
