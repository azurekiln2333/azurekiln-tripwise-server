'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// 直接检查实际发布作业，避免浏览器失败时仍能推送 main / tag 镜像。
test('image publication requires both container smoke and browser tests', () => {
  const workflow = fs.readFileSync(path.resolve(__dirname, '../.github/workflows/ci.yml'), 'utf8');
  const image = workflow.match(/^  image:\r?\n((?:(?: {4}[^\n]*|[ \t]*)\r?\n)*)/m);
  assert.ok(image, 'CI must define the image publication job');
  const needs = image[1].match(/^    needs:[ \t]*([^\r\n#]+)/m);
  assert.ok(needs, 'image publication must declare its prerequisite jobs');
  const dependencies = needs[1].trim().replace(/^\[|\]$/g, '').split(',')
    .map((entry) => entry.trim().replace(/^['"]|['"]$/g, ''));
  assert.ok(dependencies.includes('docker-smoke'), 'image publication must keep the container smoke gate');
  assert.ok(dependencies.includes('e2e'), 'image publication must wait for the e2e job to succeed');
});
