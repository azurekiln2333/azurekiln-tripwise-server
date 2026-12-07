'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const { check, gen } = require('../helpers/prop');
const { rejectMutant, throwMutant } = require('./mutants');
const repo = path.resolve(__dirname, '../..');
const source = (name) => fs.readFileSync(path.join(repo, name), 'utf8').replace(/\r\n/g, '\n');

function visibilityRule(workflow) {
  const block = /          if \[\[ "\$visibility" != public \]\]; then[\s\S]*?          fi/.exec(workflow);
  assert.ok(block, 'publication must require an explicitly public package');
  for (const visibility of ['public', 'private', 'internal', 'unknown', '']) {
    const run = spawnSync('bash', ['-c', `visibility=${JSON.stringify(visibility)}\n${block[0]}`], { encoding: 'utf8', timeout: 5000 });
    assert.ifError(run.error);
    assert.equal(run.status, visibility === 'public' ? 0 : 1, 'only public visibility may pass publication');
  }
}

test('property: the real publication shell rejects every visibility except public without changing it', async () => {
  const workflow = source('.github/workflows/ci.yml');
  visibilityRule(workflow);
  assert.doesNotMatch(workflow, /gh api[^\n]*(?:-X|--method)\s+(?:PATCH|PUT|POST)/);
  await throwMutant('b3872db', () => visibilityRule(workflow.replace('"$visibility" != public', '"$visibility" == private')), /must require/);
  console.log('mutant killed: b3872db allowing unknown package visibility');
});

async function versionRule(workflow) {
  const statement = /assert\.strictEqual\(process\.env\.APP_VERSION, process\.env\.EXPECTED_APP_VERSION\);/.exec(workflow);
  assert.ok(statement, 'published image version must use strict equality to the expected build version');
  await check('published version equality', gen.oneOf('main-abcdef0', '1.0.0', '1.0.0-rc.1', '2.12.4-rc.21'), async (expected) => {
    for (const actual of [expected, `${expected}-wrong`, '', 'main-wrong']) {
      const execute = () => vm.runInNewContext(statement[0], { assert, process: { env: { APP_VERSION: actual, EXPECTED_APP_VERSION: expected } } });
      if (actual === expected) execute();
      else assert.throws(execute, { code: 'ERR_ASSERTION' });
    }
  }, { runs: 8 });
}

test('property: published main, release and prerelease image versions must match exactly', async () => {
  const workflow = source('.github/workflows/ci.yml');
  await versionRule(workflow);
  await rejectMutant('bd82e60', () => versionRule(workflow.replace('assert.strictEqual(process.env.APP_VERSION, process.env.EXPECTED_APP_VERSION);',
    'assert.match(process.env.APP_VERSION, /^\\d+\\.\\d+\\.\\d+/);')), /strict equality/);
  console.log('mutant killed: bd82e60 version prefix/format check instead of equality');
});

function templatesRule(env, workflow) {
  assert.doesNotMatch(env, /^APP_VERSION\s*=/m, 'the template must not override the baked version');
  assert.match(workflow, /type=sha,format=short,prefix=sha-,enable=\{\{is_default_branch\}\}/, 'sha tags must be restricted to main');
}

test('property: deployment templates cannot override image versions and sha tags are main-only', async () => {
  const env = source('.env.example');
  const workflow = source('.github/workflows/ci.yml');
  templatesRule(env, workflow);
  await throwMutant('0f70b95-env', () => templatesRule(`${env}\nAPP_VERSION=\n`, workflow), /must not override/);
  await throwMutant('0f70b95-tags', () => templatesRule(env, workflow.replace('type=sha,format=short,prefix=sha-,enable={{is_default_branch}}',
    'type=sha,format=short,prefix=sha-')), /sha tags/);
  console.log('mutant killed: 0f70b95 active template override and unrestricted sha tags');
});

// 这里只解释白名单文件已使用的 Dockerignore 子集（精确路径、**、目录与 !）。
// 真正的镜像内容仍由现有 docker-smoke 作业验证；这条是无需 Docker 的脚本级回归。
function included(rules, filename) {
  let keep = true;
  for (const raw of rules.split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('#'))) {
    const allow = raw.startsWith('!');
    const pattern = allow ? raw.slice(1) : raw;
    if (pattern === '**' || (pattern.endsWith('/**') && filename.startsWith(pattern.slice(0, -2)))
        || (pattern.endsWith('/') && filename.startsWith(pattern)) || pattern === filename) keep = allow;
  }
  return keep;
}

async function allowlistRule(rules) {
  assert.equal(included(rules, 'scripts/ci-backend.sh'), true);
  assert.equal(included(rules, 'scripts/grant-admin.js'), true);
  await check('script allowlist', gen.string('abc019-_.', 20), async (name) => {
    const filename = `scripts/private-${name}.js`;
    assert.equal(included(rules, filename), false, 'non-runtime scripts must be excluded');
    assert.equal(included(rules, `${filename}/nested.js`), false);
  }, { runs: 30 });
}

test('property: arbitrary non-runtime scripts stay outside the Docker build context', async () => {
  const rules = source('.dockerignore');
  await allowlistRule(rules);
  const deny = rules.split('\n').filter((line) => line !== 'scripts/**').join('\n');
  await rejectMutant('811ed8b', () => allowlistRule(deny), /non-runtime scripts/);
  console.log('mutant killed: 811ed8b missing script deny rule');
});

function databaseCiRule(workflow) {
  const url = /test_database_url: (mysql:\/\/[^\n]+)/.exec(workflow);
  assert.ok(url);
  assert.equal(new URL(url[1]).username, 'root', 'test database creation needs root privileges');
  assert.match(workflow, /MYSQL_ROOT_HOST:\s*'%'/, 'the runner must be allowed to connect as root');
  assert.equal(new URL(url[1]).searchParams.get('allowPublicKeyRetrieval'), 'true', 'bundled mysql must negotiate its auth key');
}

test('property: the MySQL CI connection has database-creation rights, runner access and key negotiation', async () => {
  const workflow = source('.github/workflows/ci.yml');
  databaseCiRule(workflow);
  for (const [id, change] of [
    ['631106b', (text) => text.replace('mysql://root:root@', 'mysql://tripwise:tripwise@')],
    ['18f4da4', (text) => text.replace("MYSQL_ROOT_HOST: '%'", "MYSQL_ROOT_HOST: 'localhost'")],
    ['1417bdd', (text) => text.replace('?allowPublicKeyRetrieval=true', '')],
  ]) {
    await throwMutant(id, () => databaseCiRule(change(workflow)), { code: 'ERR_ASSERTION' });
    console.log(`mutant killed: ${id} MySQL deployment connection contract`);
  }
  for (const filename of ['docker-compose.mysql.yml', 'scripts/ci-docker-smoke.sh']) {
    assert.match(source(filename), /mysql:\/\/[^\n"\s]*\?allowPublicKeyRetrieval=true/, filename);
  }
});
