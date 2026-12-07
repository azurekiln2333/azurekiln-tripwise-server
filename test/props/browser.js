'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { loadApi } = require('../helpers/web-sandbox');

function mutate(source, changes) {
  let value = source.replace(/\r\n/g, '\n');
  for (const change of [].concat(changes || [])) {
    assert.equal(value.split(change.before).length, 2, `unique browser mutant anchor: ${change.id}`);
    value = value.replace(change.before, change.after);
  }
  return value;
}

function browser(options, changes) {
  const api = loadApi(options);
  if (changes) {
    const source = fs.readFileSync(path.resolve(__dirname, '../../web/assets/api.js'), 'utf8');
    vm.runInContext(mutate(source, changes), api.context, { filename: 'api-mutant.js' });
    api.TW = api.context.TW;
  }
  return api;
}

module.exports = { browser, mutate };
