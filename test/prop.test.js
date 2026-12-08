'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { gen, check, exhaust, mulberry32 } = require('./helpers/prop');

test('prop helper is deterministic per seed', () => {
  const a = gen.array(gen.int(0, 9), 10)(mulberry32(42));
  const b = gen.array(gen.int(0, 9), 10)(mulberry32(42));
  assert.deepEqual(a, b);
});

test('prop helper shrinks a failing array to a minimal counterexample', async () => {
  await assert.rejects(
    check('contains-7', gen.array(gen.int(0, 9), 30, 5), (values) => !values.includes(7), { runs: 500 }),
    (error) => {
      assert.deepEqual(error.counterexample, [7]);
      assert.match(error.message, /PROP_SEED=\d+/);
      return true;
    },
  );
});

test('exhaust visits every sequence up to the depth and reports the shortest violation', async () => {
  assert.equal(await exhaust('count', ['a', 'b'], 3, () => true), 1 + 2 + 4 + 8);
  await assert.rejects(
    exhaust('no-bb', ['a', 'b'], 4, (ops) => !ops.join('').includes('bb')),
    (error) => { assert.deepEqual(error.counterexample, ['b', 'b']); return true; },
  );
});
