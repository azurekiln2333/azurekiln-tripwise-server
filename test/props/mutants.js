'use strict';

const assert = require('node:assert/strict');

// 每条属性先跑真实实现，再把历史缺陷只注入测试进程，验证同一断言确实能抓住它。
// 直接失败的 CI 证据见 bug-map.md；最终版本没有探测开关，也不会修改产品文件。
function invalidMutant(id, cause) {
  const error = new Error(`invalid mutation setup: ${id}`, { cause });
  error.code = 'invalid_mutant';
  return error;
}

function replaceUnique(source, { id, before, after }) {
  if (!before || source.split(before).length !== 2) throw invalidMutant(id);
  return source.replace(before, after);
}

async function rejectMutant(id, run, expected = { code: 'ERR_ASSERTION' }) {
  let failed = false;
  let failure;
  try { await run(); }
  catch (error) {
    // 无效建场永远向外失败，不能被宽泛的 expected（例如 () => true）记成 kill。
    if (error.code === 'invalid_mutant' || error.code === 'fixture_cleanup_failed') throw error;
    if (/unique .*mutant anchor|mutant anchor is not unique/.test(error.message)) throw invalidMutant(id, error);
    failed = true;
    failure = error;
  }
  await assert.rejects(async () => { if (failed) throw failure; }, expected,
    `historical mutant ${id} must violate the property`);
}

async function throwMutant(id, run, expected = { code: 'ERR_ASSERTION' }) {
  return rejectMutant(id, async () => run(), expected);
}

module.exports = { rejectMutant, throwMutant, invalidMutant, replaceUnique };
