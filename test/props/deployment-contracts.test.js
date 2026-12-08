'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const { check, gen } = require('../helpers/prop');
const { rejectMutant, throwMutant, invalidMutant, replaceUnique } = require('./mutants');
const repo = path.resolve(__dirname, '../..');
const source = (name) => fs.readFileSync(path.join(repo, name), 'utf8').replace(/\r\n/g, '\n');

// 外围锚点不包含被变异的判断/断言；提取失败是建场错误，不是行为反例。
function enclosingBlock(workflow, start, end, id) {
  if (workflow.split(start).length !== 2 || workflow.split(end).length !== 2) throw invalidMutant(id);
  const from = workflow.indexOf(start) + start.length;
  const to = workflow.indexOf(end, from);
  if (to < from) throw invalidMutant(id);
  return workflow.slice(from, to);
}

function visibilityRule(workflow) {
  const block = enclosingBlock(workflow,
    '          visibility=$(gh api "$package_api" --jq \'.visibility\')\n',
    '          echo \'GHCR package is public; anonymous pull must succeed without docker login.\'', 'visibility-block');
  const results = ['public', 'private', 'internal', 'unknown', ''].map((visibility) => {
    const run = spawnSync('bash', ['-c', `visibility=${JSON.stringify(visibility)}\n${block}`], { encoding: 'utf8', timeout: 5000 });
    assert.ifError(run.error);
    assert.ok([0, 1].includes(run.status), 'visibility shell must complete without syntax or runtime setup errors');
    return run.status;
  });
  assert.deepEqual(results, [0, 1, 1, 1, 1], 'only public visibility may pass publication');
}

test('property: the real publication shell rejects every visibility except public without changing it', async () => {
  const workflow = source('.github/workflows/ci.yml');
  visibilityRule(workflow);
  assert.doesNotMatch(workflow, /gh api[^\n]*(?:-X|--method)\s+(?:PATCH|PUT|POST)/);
  await throwMutant('b3872db', () => visibilityRule(replaceUnique(workflow, { id: 'b3872db',
    before: '"$visibility" != public', after: '"$visibility" == private' })), /only public visibility may pass publication/);
  console.log('mutant killed: b3872db allowing unknown package visibility');
});

async function versionRule(workflow) {
  const block = enclosingBlock(workflow,
    '            -e EXPECTED_APP_VERSION "$published_image" -e \'\n', "\n          '\n", 'version-block');
  // 整个真实 Node 块仍执行；文件清单夹具在同一个 VM realm 创建，避免跨 realm 数组误报。
  const imageFiles = { '/app': ['docker-entrypoint.sh', 'node_modules', 'package-lock.json', 'package.json', 'scripts', 'src', 'web'],
    '/app/scripts': ['ci-backend.sh', 'grant-admin.js'] };
  const prefix = `const require = (name) => name === 'node:fs' ? { readdirSync: (directory) => (${JSON.stringify(imageFiles)})[directory] } : realRequire(name);\nrequire.resolve = realRequire.resolve;\n`;
  const results = [];
  for (const expected of ['main-abcdef0', '1.0.0', '1.0.0-rc.1', '2.12.4-rc.21']) {
    for (const actual of [expected, `${expected}-wrong`, '', 'main-wrong']) {
      let accepted = true;
      try { vm.runInNewContext(prefix + block, { realRequire: require, process: { env: { APP_VERSION: actual, EXPECTED_APP_VERSION: expected } } }); }
      catch (error) { if (error.code !== 'ERR_ASSERTION') throw error; accepted = false; }
      results.push({ expected, actual, accepted });
    }
  }
  assert.deepEqual(results.map((run) => run.accepted), results.map((run) => run.actual === run.expected),
    'only expected version may pass publication');
}

test('property: published main, release and prerelease image versions must match exactly', async () => {
  const workflow = source('.github/workflows/ci.yml');
  await versionRule(workflow);
  await rejectMutant('bd82e60', () => versionRule(replaceUnique(workflow, { id: 'bd82e60',
    before: 'assert.strictEqual(process.env.APP_VERSION, process.env.EXPECTED_APP_VERSION);',
    after: 'assert.match(process.env.APP_VERSION, /^\\d+\\.\\d+\\.\\d+/);' })), /only expected version may pass publication/);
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

// 重新加载真实 oracle，只把 node:test 注册器关闭；探针委托真实 bash / VM，
// 记录可观察的执行与返回值，不复制提取器或被测谓词。
function deploymentProbe() {
  const shell = [];
  const node = [];
  const imports = (name) => {
    if (name === 'node:test') return { test() {} };
    if (name === 'node:child_process') return { spawnSync(...args) {
      const result = spawnSync(...args);
      shell.push({ status: result.status, command: args[1][1] });
      return result;
    } };
    if (name === 'node:vm') return { runInNewContext(script, context, ...options) {
      const entry = { ...context.process.env, rejected: false };
      node.push(entry);
      try { return vm.runInNewContext(script, context, ...options); }
      catch (error) { entry.rejected = true; throw error; }
    } };
    return require(name);
  };
  imports.resolve = require.resolve;
  const load = vm.runInNewContext(`(function (require, __dirname, __filename) {\n${fs.readFileSync(__filename, 'utf8')}\nreturn { visibilityRule, versionRule };\n})`, { console });
  return { ...load(imports, __dirname, __filename), shell, node };
}

test('regression: visibility mutants execute the full shell matrix before behavior rejects them', async () => {
  const workflow = source('.github/workflows/ci.yml');
  const probe = deploymentProbe();
  await assert.rejects(async () => probe.visibilityRule(workflow.replace('"$visibility" != public', '"$visibility" == private')),
    /only public visibility may pass publication/);
  assert.deepEqual(probe.shell.map((run) => run.status), [0, 1, 0, 0, 0],
    'the unsafe shell must really run for public, private, internal, unknown and empty');
});

test('regression: version mutants execute main, release and prerelease cases before behavior rejects them', async () => {
  const workflow = source('.github/workflows/ci.yml');
  const probe = deploymentProbe();
  await assert.rejects(() => probe.versionRule(workflow.replace(
    'assert.strictEqual(process.env.APP_VERSION, process.env.EXPECTED_APP_VERSION);',
    'assert.match(process.env.APP_VERSION, /^\\d+\\.\\d+\\.\\d+/);')), /only expected version may pass publication/);
  assert.equal(probe.node.length, 16, 'all four versions and four actual-value variants must execute');
  assert.ok(probe.node.some((run) => run.APP_VERSION === '1.0.0-wrong' && !run.rejected),
    'the historical format check must visibly accept a wrong release version');
  assert.ok(probe.node.some((run) => run.APP_VERSION === 'main-abcdef0' && run.rejected),
    'the historical format check must visibly reject a valid main version');
});

test('regression: harmless predicate formatting does not prevent deployment behavior execution', async () => {
  const workflow = source('.github/workflows/ci.yml');
  const probe = deploymentProbe();
  probe.visibilityRule(workflow.replace('if [[ "$visibility" != public ]]', 'if  [[ "$visibility" != public ]]'));
  await probe.versionRule(workflow.replace(
    'assert.strictEqual(process.env.APP_VERSION, process.env.EXPECTED_APP_VERSION);',
    'assert.strictEqual( process.env.APP_VERSION, process.env.EXPECTED_APP_VERSION );'));
  assert.equal(probe.shell.length, 5);
  assert.equal(probe.node.length, 16);
});

test('regression: broken enclosing anchors are invalid mutations even with a permissive kill matcher', async () => {
  const probe = deploymentProbe();
  for (const run of [() => probe.visibilityRule(''), () => probe.versionRule('')]) {
    await assert.rejects(() => rejectMutant('missing-deployment-block', run, () => true), { code: 'invalid_mutant' });
  }
  const workflow = source('.github/workflows/ci.yml');
  for (const [start, run] of [
    ['          visibility=$(gh api "$package_api" --jq \'.visibility\')\n', (text) => probe.visibilityRule(text)],
    ['            -e EXPECTED_APP_VERSION "$published_image" -e \'\n', (text) => probe.versionRule(text)],
  ]) {
    for (const broken of [workflow.replace(start, ''), workflow + start, workflow.replace(start, 'changed-anchor\n')]) {
      await assert.rejects(() => rejectMutant('broken-deployment-block', () => run(broken), () => true), { code: 'invalid_mutant' });
    }
  }
  assert.equal(probe.shell.length + probe.node.length, 0, 'extraction failures provide no execution evidence');
});

test('regression: missing, duplicate or changed mutation targets are never kill evidence', async () => {
  const { replaceUnique } = require('./mutants');
  for (const text of ['missing', 'target target', 'changed-target']) {
    const change = { id: 'bad-deployment-target', before: text === 'changed-target' ? 'original-target' : 'target', after: 'unsafe' };
    await assert.rejects(() => rejectMutant(change.id, () => replaceUnique(text, change), () => true), { code: 'invalid_mutant' });
  }
});
