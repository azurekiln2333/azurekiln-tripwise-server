'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { check, gen } = require('../helpers/prop');
const { rejectMutant } = require('./mutants');

// 纯函数的 mutant 也只在内存编译，不改工作树、不 require db/config。
function load(relative, replace) {
  const filename = path.resolve(__dirname, '../..', relative);
  let source = fs.readFileSync(filename, 'utf8').replace(/\r\n/g, '\n');
  if (replace) {
    assert.equal(source.split(replace.before).length, 2, `unique mutant anchor: ${replace.id}`);
    source = source.replace(replace.before, replace.after);
  }
  const loaded = new Module(filename, module);
  loaded.filename = filename;
  loaded.paths = Module._nodeModulePaths(path.dirname(filename));
  loaded._compile(source, filename);
  return loaded.exports;
}

function acceptedAccountRule(validators, account) {
  const error = validators.validateAccount(account);
  const key = String(account).trim().toLowerCase();
  if (!error) {
    assert.ok([...key].length <= validators.MAX_ACCOUNT, 'accepted account exceeds the stored lowercase length limit');
    assert.ok(key.isWellFormed(), 'accepted account contains a lone surrogate');
    assert.doesNotMatch(key, /[\u0000-\u001f\u007f]/, 'accepted account contains control characters');
    assert.equal(Buffer.from(key).toString('utf8'), key, 'accepted account changes in UTF-8');
  }
  return error;
}

async function accountProperty(validators) {
  const boundary = ['a'.repeat(115) + '@a.bc', 'İ'.repeat(115) + '@a.bc', 'a\uD800@example.test',
    'a\uDC00@example.test', 'a\uFFFD@example.test', 'a\0@example.test', 'a\u007f@example.test', '😀@example.test'];
  for (const account of boundary) acceptedAccountRule(validators, account);
  await check('accepted accounts match SQL keys', gen.record({
    stem: gen.string('aZİ😀é\0\u007f\uD800\uDC00', 140),
    pad: gen.oneOf('', '  '),
  }), async ({ stem, pad }) => acceptedAccountRule(validators, `${pad}${stem}@example.test${pad}`), { runs: 80 });
  assert.equal(validators.validateAccount('ordinary@example.test'), null);
  assert.equal(validators.validateAccount('a\uFFFD@example.test'), null);
}

test('property: every accepted account survives lowercase and UTF-8 within the SQL key limit', async () => {
  await accountProperty(load('src/validators.js'));
  for (const change of [
    { id: 'f62a807-length', before: '  const key = accountKey(account);', after: "  const key = String(account || '').trim();" },
    { id: 'f62a807-surrogate', before: "  if (!key.isWellFormed()) return '账号包含无法保存的字符';", after: '' },
    { id: 'd0fb204-length', before: '  if ([...key].length > MAX_ACCOUNT) return `账号不能超过 ${MAX_ACCOUNT} 个字符`;', after: '' },
    { id: 'd0fb204-control', before: "  if (CONTROL_RE.test(key)) return '账号不能包含控制字符';", after: '' },
  ]) {
    await rejectMutant(change.id, () => accountProperty(load('src/validators.js', change)), /accepted account/);
    console.log(`mutant killed: ${change.id}`);
  }
});

async function upstreamProperty(accounts) {
  const used = new Set();
  // 大小写不同的上游 id 必须保持身份隔离；占用检查用的正是最终存库的小写账号。
  for (const upstream of ['AbC123', 'abc123', 'ABC123', '\0bad\uD800', 'İ'.repeat(250), '😀/奇怪 id']) {
    const allocated = accounts.allocateUpstreamAccount('huawei:', upstream, (candidate) => used.has(candidate));
    assert.ok(!used.has(allocated), 'upstream identities collided after lowercase');
    assert.ok([...allocated].length <= 120 && allocated.isWellFormed(), 'unsafe derived account');
    assert.equal(allocated.toLowerCase(), allocated);
    assert.doesNotMatch(allocated, /[\u0000-\u001f\u007f]/, 'unsafe derived account');
    used.add(allocated);
  }
  await check('derived accounts are writable keys', gen.string('aAZ09/ 中文İ\0\uD800', 160), async (upstream) => {
    const account = accounts.allocateUpstreamAccount('huawei:', upstream, () => false);
    assert.ok(account.isWellFormed() && [...account].length <= 120, 'unsafe derived account');
    assert.doesNotMatch(account, /[\u0000-\u001f\u007f]/, 'unsafe derived account');
  }, { runs: 40 });
}

test('property: Huawei account allocation isolates case-only IDs and always returns a bounded writable key', async () => {
  await upstreamProperty(load('src/accounts.js'));
  await rejectMutant('991a052', () => upstreamProperty(load('src/accounts.js', {
    id: '991a052', before: '  if (!taken(candidate)) return candidate;', after: '  return candidate;',
  })), /upstream identities collided/);
  console.log('mutant killed: 991a052 ignoring case-folded account occupancy');
  // 前两次华为修复已经被专用分配器替代，重建旧的直接拼接算法作为等价 mutant。
  await rejectMutant('160c594-collision', () => upstreamProperty({ allocateUpstreamAccount: (prefix, raw) => (prefix + raw).toLowerCase() }),
    /upstream identities collided/);
  let sequence = 0;
  await rejectMutant('160c594-unsafe', () => upstreamProperty({ allocateUpstreamAccount: (prefix, raw) =>
    (prefix + raw).toLowerCase() + String(sequence++) }), /unsafe derived account/);
  console.log('mutant killed: 160c594 unsanitized Huawei key (equivalent deleted algorithm)');
});
