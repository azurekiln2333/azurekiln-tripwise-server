'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { databaseOrSkip, bailWithoutDatabase, createDatabase } = require('./helpers/db');
const { runScript } = require('./helpers/proc');

if (bailWithoutDatabase()) return;

test('the prune timer drops expired revoked tokens and keeps live ones', async (t) => {
  if (!databaseOrSkip(t)) return;
  const database = await createDatabase();
  t.after(() => database.drop().catch(() => {}));
  const result = await runScript(`
    const assert = require('node:assert/strict');
    const db = require('./src/db');
    await db.init();
    db.revokeToken('expired', Math.floor(Date.now() / 1000) - 10);
    db.revokeToken('live', Math.floor(Date.now() / 1000) + 3600);
    await db.flush();
    assert.equal(db.isRevoked('live'), true);
    db.startPruneTimer(10);
    await new Promise((resolve) => setTimeout(resolve, 80));
    db.stopPruneTimer();
    await db.flush();
    assert.equal(db.isRevoked('expired'), false, 'an expired token must be pruned');
    assert.equal(db.isRevoked('live'), true, 'a live token stays revoked');
    console.log(JSON.stringify([...db.load().revoked.keys()]));
    await db.close();
  `, { DATABASE_URL: database.url });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout.trim().split('\n').pop()), ['live']);
});
