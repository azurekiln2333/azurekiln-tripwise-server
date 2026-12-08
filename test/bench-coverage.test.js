'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { spawnSync } = require('node:child_process');
const { makeTempDir, recycleTempDir } = require('./helpers/tmp');

const CLI = path.resolve(__dirname, '../scripts/bench/slim/cov-merge.js');

function makeCoverageFixture() {
  const repo = makeTempDir('cov-merge-');
  const coverageDir = path.join(repo, 'coverage');
  const sourcePath = path.join(repo, 'src', 'fixture.js');
  fs.mkdirSync(coverageDir, { recursive: true });
  fs.mkdirSync(path.dirname(sourcePath), { recursive: true });

  const source = '\nfunction unused() { return 0; }\nfunction used() { return 1; }\n';
  fs.writeFileSync(sourcePath, source);
  const unusedStart = source.indexOf('function unused');
  const usedStart = source.indexOf('function used');
  fs.writeFileSync(path.join(coverageDir, 'coverage.json'), JSON.stringify({
    result: [{
      url: pathToFileURL(sourcePath).href,
      functions: [
        { functionName: '(root)', ranges: [{ startOffset: 0, endOffset: source.length, count: 1 }] },
        { functionName: 'unused', ranges: [{ startOffset: unusedStart, endOffset: usedStart, count: 0 }] },
        { functionName: 'used', ranges: [{ startOffset: usedStart, endOffset: source.length, count: 1 }] },
      ],
    }],
  }));
  return { repo, coverageDir };
}

function runMerge(args, cwd) {
  const result = spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: 'utf8',
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return result.stdout;
}

function assertCoverageReport(output) {
  assert.match(output, /src\/fixture\.js\s+never-run fns\s+1/);
  assert.match(output, /total functions 2, never executed 1;/);
  assert.match(output, /never-executed lines ~\d+ of \d+ in measured files/);
}

test('coverage merge defaults repo to the CLI working directory', (t) => {
  const fixture = makeCoverageFixture();
  t.after(() => recycleTempDir(fixture.repo));

  const output = runMerge([fixture.coverageDir], fixture.repo);
  assertCoverageReport(output);
});

test('coverage merge accepts an explicit repo argument', (t) => {
  const fixture = makeCoverageFixture();
  t.after(() => recycleTempDir(fixture.repo));

  const output = runMerge([fixture.coverageDir, fixture.repo], process.cwd());
  assertCoverageReport(output);
});
