'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

// 只在测试提交里切为 true：让同一条属性在历史缺陷变异体上直接失败，留下双数据库 CI 证据。
// 正常提交仍运行每个变异体，但必须匹配预期反例；锚点/连接等基础设施错误不能算杀死缺陷。
const PROBE = false;

async function rejectMutant(id, run, expected = { code: 'ERR_ASSERTION' }) {
  if (PROBE) {
    await test(`historical mutant ${id}`, run);
    return;
  }
  await assert.rejects(run, expected);
}

async function throwMutant(id, run, expected = { code: 'ERR_ASSERTION' }) {
  return rejectMutant(id, async () => run(), expected);
}

module.exports = { rejectMutant, throwMutant };
