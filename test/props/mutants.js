'use strict';

const assert = require('node:assert/strict');

// 每条属性先跑真实实现，再把历史缺陷只注入测试进程，验证同一断言确实能抓住它。
// 直接失败的 CI 证据见 bug-map.md；最终版本没有探测开关，也不会修改产品文件。
async function rejectMutant(id, run, expected = { code: 'ERR_ASSERTION' }) {
  // 临时 CI 证据提交：只暴露审查后修正的回归，下一提交恢复预期失败断言。
  if (['694cd79-rename', '694cd79-delete-status', '434b379-ownership', '60dfb85-admin'].includes(id)) {
    await require('node:test').test(`reviewed historical mutant ${id}`, run);
    return;
  }
  await assert.rejects(async () => {
    try { await run(); }
    catch (error) {
      if (/unique .*mutant anchor|mutant anchor is not unique/.test(error.message)) {
        const invalid = new Error(`invalid mutation setup: ${id}`, { cause: error });
        invalid.code = 'invalid_mutant';
        throw invalid;
      }
      throw error;
    }
  }, expected, `historical mutant ${id} must violate the property`);
}

async function throwMutant(id, run, expected = { code: 'ERR_ASSERTION' }) {
  return rejectMutant(id, async () => run(), expected);
}

module.exports = { rejectMutant, throwMutant };
