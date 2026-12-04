'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const jwt = require('../src/jwt');
const { startServer, makeTempDir, recycleTempDir } = require('./helpers/server');

test('public catalog and both favorite write paths only accept published database destinations', async (t) => {
  const directory = makeTempDir('catalog-');
  t.after(() => recycleTempDir(directory));
  fs.writeFileSync(path.join(directory, 'db.json'), JSON.stringify({
    users: [{ id: 'user', account: 'user@example.com', nickname: '用户' }],
    destinations: [{ id: 'custom', name: '新目的地', published: true }, { id: 'draft', name: '草稿', published: false }],
  }));
  const secret = 'test-only-catalog-signing-secret';
  const server = await startServer({ DATA_DIR: directory, JWT_SECRET: secret });
  t.after(() => server.stop());
  const token = jwt.sign({ iss: 'azurekiln-tripwise-server', sub: 'user', typ: 'access', exp: Date.now() / 1000 + 60 }, secret);
  const list = await (await fetch(server.base + '/api/destinations')).json();
  assert.deepEqual(list.destinations.map((item) => item.id), ['custom']);
  assert.equal((await fetch(server.base + '/api/destinations/custom')).status, 200);
  for (const id of ['draft', 'kyoto', 'missing']) {
    assert.equal((await fetch(server.base + '/api/destinations/' + id)).status, 404);
    const response = await fetch(server.base + '/api/favorites/' + id, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
    assert.equal(response.status, 404);
  }
  const put = (ids) => fetch(server.base + '/api/favorites', {
    method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }),
  });
  assert.equal((await put(['custom', 'draft'])).status, 404);
  assert.equal((await put(['custom'])).status, 200);
});
