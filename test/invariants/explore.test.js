'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { explore } = require('./explore');

test('explore awaits persistent restore and returns a shortest counterexample', async () => {
  let value = 0;
  let persisted = 0;
  const result = await explore({
    snapshot: async () => ({ value, persisted }),
    restore: async (saved) => { await Promise.resolve(); value = saved.value; persisted = saved.persisted; },
    key: () => String(value),
    ops: () => [
      { label: 'add', run: async () => { value += 1; persisted = value; } },
      { label: 'same', run: async () => { assert.equal(value, persisted); } },
    ],
    invariants: { small: async () => value < 2 }, maxDepth: 3,
  });
  assert.deepEqual(result.violations.small.steps, ['add', 'add']);
  assert.equal(result.boundedComplete, true);
  assert.equal(result.complete, false);
  assert.equal(result.depthLimited, true);
});

test('explore distinguishes state-budget truncation from a reached fixed point', async () => {
  let value = false;
  const options = {
    snapshot: () => value, restore: (saved) => { value = saved; }, key: () => String(value),
    ops: () => [{ label: 'flip', run: () => { value = !value; } }],
    invariants: { boolean: () => typeof value === 'boolean' },
  };
  const all = await explore(options);
  assert.equal(all.states, 2);
  assert.equal(all.transitions, 2);
  assert.equal(all.complete, true);
  const limited = await explore({ ...options, maxStates: 1 });
  assert.equal(limited.boundedComplete, false);
  assert.equal(limited.truncated, true);
});
