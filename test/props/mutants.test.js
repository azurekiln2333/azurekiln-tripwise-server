'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { rejectMutant, throwMutant } = require('./mutants');

// 收集直接失败的 CI 证据后，所有变异体都必须回到同一条预期拒绝路径；
// 不得按 id 继续注册失败子测试，否则产品属性通过了，CI 仍会被历史反例染红。
for (const id of ['694cd79-rename', '694cd79-delete-status', '434b379-ownership', '60dfb85-admin']) {
  test(`regression: historical mutant ${id} is contained by its expected rejection`, async () => {
    let calls = 0;
    await rejectMutant(id, async () => {
      calls += 1;
      assert.fail(`expected counterexample for ${id}`);
    });
    assert.equal(calls, 1, 'each historical probe must still execute exactly once');
  });
}

test('regression: synchronous mutant failures use the same expected rejection path', async () => {
  let calls = 0;
  await throwMutant('sync-probe', () => {
    calls += 1;
    assert.fail('expected synchronous counterexample');
  });
  assert.equal(calls, 1);
});

test('regression: a surviving mutant or unrelated error is not regression evidence', async () => {
  await assert.rejects(() => rejectMutant('survived', async () => {}), { code: 'ERR_ASSERTION' });
  await assert.rejects(() => rejectMutant('unrelated', async () => {
    throw new Error('unrelated fixture failure');
  }), { code: 'ERR_ASSERTION' });
  await assert.rejects(() => rejectMutant('bad-anchor', async () => {
    assert.fail('unique browser mutant anchor: bad-anchor');
  }), { code: 'invalid_mutant' });
});
