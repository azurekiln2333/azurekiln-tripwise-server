'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const jwt = require('../src/jwt');
const { startServer, makeTempDir, recycleTempDir } = require('./helpers/server');

function listen(handler) {
  const server = http.createServer(handler);
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    resolve({ server, base: `http://127.0.0.1:${server.address().port}` });
  }));
}

async function jsonRequest(base, method, route, body, token) {
  const response = await fetch(base + route, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

test('gateway sub retains legacy trip and favorite ownership and admin cascades', async (t) => {
  const directory = makeTempDir('gateway-owners-');
  t.after(() => recycleTempDir(directory));
  const dbFile = path.join(directory, 'db.json');
  fs.writeFileSync(dbFile, JSON.stringify({
    users: [
      { id: 'admin-local', account: 'admin@example.com', nickname: '管理员', role: 'admin', disabled: false },
      { id: 'user-local', account: 'user@example.com', nickname: '用户', role: 'user', disabled: false },
    ],
    trips: [{ id: 'legacy-trip', userId: 'gateway-user-42', title: '旧网关行程', destination: '京都', startDate: '2030-01-01', endDate: '2030-01-02', updatedAt: '2030-01-01', activities: [], todos: [], packing: [], expenses: [], bookings: [], journal: [], members: [] }],
    favorites: { 'gateway-user-42': ['kyoto'] },
  }));
  const mock = await listen(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const form = new URLSearchParams(raw);
    if (req.url === '/introspect') {
      const admin = form.get('token') === 'admin-token';
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ active: true, sub: admin ? 'gateway-admin-7' : 'gateway-user-42', username: admin ? 'admin@example.com' : 'user@example.com' }));
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{}');
  });
  t.after(() => mock.server.close());
  const server = await startServer({
    DATA_DIR: directory, OAUTH2_TOKEN_URL: 'http://127.0.0.1:1/token',
    OAUTH2_INTROSPECTION_URL: mock.base + '/introspect', OAUTH2_REVOCATION_URL: mock.base + '/revoke',
  });
  t.after(() => server.stop());

  const userTrip = await jsonRequest(server.base, 'GET', '/api/trips', undefined, 'user-token');
  assert.equal(userTrip.status, 200);
  assert.deepEqual(userTrip.body.trips.map((trip) => trip.id), ['legacy-trip']);
  const favorites = await jsonRequest(server.base, 'GET', '/api/favorites', undefined, 'user-token');
  assert.deepEqual(favorites.body.ids, ['kyoto']);
  const created = await jsonRequest(server.base, 'POST', '/api/trips', {
    title: '网关新行程', destination: '京都', startDate: '2030-02-01', endDate: '2030-02-02',
  }, 'user-token');
  assert.equal(created.status, 201);
  const updatedFavorites = await jsonRequest(server.base, 'PUT', '/api/favorites', { ids: ['kyoto', 'dali'] }, 'user-token');
  assert.deepEqual(updatedFavorites.body.ids, ['kyoto', 'dali']);

  const adminTrips = await jsonRequest(server.base, 'GET', '/api/admin/trips?userId=user-local', undefined, 'admin-token');
  assert.equal(adminTrips.body.total, 2);
  assert.equal(adminTrips.body.items[0].owner.id, 'user-local');
  const removed = await jsonRequest(server.base, 'DELETE', '/api/admin/users/user-local', undefined, 'admin-token');
  assert.equal(removed.status, 200);
  await new Promise((resolve) => setTimeout(resolve, 100));
  const stored = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
  assert.equal(stored.trips.some((trip) => trip.id === 'legacy-trip'), false);
  assert.equal(Object.hasOwn(stored.favorites, 'gateway-user-42'), false);
});

test('gateway mode logout revokes local JWTs locally without forwarding them upstream', async (t) => {
  const directory = makeTempDir('gateway-local-logout-');
  t.after(() => recycleTempDir(directory));
  const secret = 'test-only-gateway-local-jwt-secret';
  fs.writeFileSync(path.join(directory, 'db.json'), JSON.stringify({
    users: [{ id: 'local-user', account: 'local@example.com', nickname: '本地用户', disabled: false }],
  }));
  let upstreamRevocations = 0;
  let upstreamTokenRequests = 0;
  const mock = await listen(async (req, res) => {
    if (req.url === '/token') {
      upstreamTokenRequests += 1;
      for await (const _chunk of req) { /* consume form */ }
      res.writeHead(500);
      return res.end('{}');
    }
    if (req.url === '/revoke') {
      upstreamRevocations += 1;
      for await (const _chunk of req) { /* consume form */ }
      res.writeHead(200);
      return res.end('{}');
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"active":false}');
  });
  t.after(() => mock.server.close());
  const server = await startServer({
    DATA_DIR: directory, JWT_SECRET: secret, OAUTH2_TOKEN_URL: mock.base + '/token',
    OAUTH2_INTROSPECTION_URL: mock.base + '/introspect', OAUTH2_REVOCATION_URL: mock.base + '/revoke',
  });
  t.after(() => server.stop());
  const access = jwt.sign({ iss: 'azurekiln-tripwise-server', sub: 'local-user', typ: 'access', jti: 'local-access', iat: Date.now() / 1000, exp: Date.now() / 1000 + 60 }, secret);
  const refresh = jwt.sign({ iss: 'azurekiln-tripwise-server', sub: 'local-user', typ: 'refresh', jti: 'local-refresh', iat: Date.now() / 1000 - 120, exp: Date.now() / 1000 - 60 }, secret);
  const logout = await jsonRequest(server.base, 'POST', '/api/auth/logout', { access_token: access, refresh_token: refresh });
  assert.equal(logout.status, 200);
  assert.equal(upstreamRevocations, 0);
  assert.equal((await jsonRequest(server.base, 'GET', '/api/me', undefined, access)).status, 401);
  const expiredRefresh = jwt.sign({ iss: 'azurekiln-tripwise-server', sub: 'local-user', typ: 'refresh', jti: 'expired-refresh', iat: Date.now() / 1000 - 120, exp: Date.now() / 1000 - 60 }, secret);
  const refreshResponse = await jsonRequest(server.base, 'POST', '/api/auth/refresh', { refresh_token: expiredRefresh });
  assert.equal(refreshResponse.status, 401);
  assert.equal(upstreamTokenRequests, 0);
});
