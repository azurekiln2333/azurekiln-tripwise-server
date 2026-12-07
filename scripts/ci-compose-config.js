'use strict';
// 用真实 `docker compose config --format json` 校验三种数据库部署方式的解析结果：
// 内置 PostgreSQL（默认）、MySQL 覆盖文件、外部 DATABASE_URL。
// 这里覆盖 docker-compose.yml / docker-compose.mysql.yml / docker-compose.build.yml
// 的默认值、覆盖关系与合并结果；嵌套默认值 ${DATABASE_URL:-postgres://${...}} 也在这里实测。
// 用法：node scripts/ci-compose-config.js [场景名...]   未指定时运行全部场景。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const repoRoot = path.resolve(__dirname, '..');
const composeFiles = ['docker-compose.yml', 'docker-compose.mysql.yml', 'docker-compose.build.yml'];

// 场景内只允许 compose 文件与 .env 影响结果：清掉可能从 shell 泄漏的部署变量。
const leakPattern = /^(DATABASE_URL|DATABASE_CONNECT_TIMEOUT_MS|TRIPWISE_|PORT|HOST|DATA_DIR|APP_VERSION|COMPOSE_PROJECT_NAME|WATCHTOWER_|DOCKER_SOCKET|JWT_SECRET|SETTINGS_ENCRYPTION_KEY|PUBLIC_URL|TRUST_PROXY|FORCE_PASSWORD_LOGIN)/;
function sanitizedEnv(extra) {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!leakPattern.test(key)) env[key] = value;
  }
  return { ...env, ...extra };
}

const appEnv = (config) => config.services.tripwise.environment;
const targetOf = (mount) => mount.target;

const scenarios = {
  'postgres-default': {
    files: ['docker-compose.yml'],
    check(config) {
      const { tripwise: app, postgres, watchtower } = config.services;
      assert.strictEqual(app.environment.HOST, '0.0.0.0');
      assert.strictEqual(app.environment.PORT, '17652');
      assert.strictEqual(app.environment.DATA_DIR, '/app/data');
      // 嵌套默认值必须展开成指向内置 postgres 服务的 URL。
      assert.strictEqual(app.environment.DATABASE_URL, 'postgres://tripwise:tripwise@postgres:5432/tripwise');
      assert.strictEqual(app.environment.DATABASE_CONNECT_TIMEOUT_MS, '60000');
      assert.deepEqual(app.ports.map((p) => [p.host_ip, String(p.published), Number(p.target)]), [['127.0.0.1', '17652', 17652]]);
      assert.deepEqual(app.volumes.map(targetOf), ['/app/data']);
      assert(app.volumes[0].source.endsWith('/data'));
      // 模板与无 .env 时都不得注入 APP_VERSION，否则会覆盖镜像内置版本。
      assert.strictEqual(Object.hasOwn(app.environment, 'APP_VERSION'), false);

      assert.strictEqual(postgres.image, 'postgres:17-alpine');
      assert.strictEqual(Number(postgres.deploy.replicas), 1);
      assert.strictEqual(Object.hasOwn(postgres, 'ports'), false, '内置数据库不得发布端口');
      assert(postgres.healthcheck.test.join(' ').includes('pg_isready'));
      assert.strictEqual(postgres.environment.POSTGRES_USER, 'tripwise');
      assert.strictEqual(postgres.environment.POSTGRES_PASSWORD, 'tripwise');
      assert.strictEqual(postgres.environment.POSTGRES_DB, 'tripwise');
      assert.deepEqual(postgres.volumes.map(targetOf), ['/var/lib/postgresql/data']);
      assert(postgres.volumes[0].source.endsWith('/postgres'));
      assert.strictEqual(postgres.labels['com.centurylinklabs.watchtower.enable'], 'false', 'watchtower 不得更新数据库镜像');

      assert.deepEqual(watchtower.volumes.map(targetOf), ['/var/run/docker.sock']);
      assert.strictEqual(Object.hasOwn(config.services, 'mysql'), false);
    },
  },

  'postgres-env-file': {
    files: ['docker-compose.yml'],
    envFile: '.env.example',
    check(config) {
      // 直接把模板当 .env：结果与默认值一致。
      assert.strictEqual(appEnv(config).DATABASE_URL, 'postgres://tripwise:tripwise@postgres:5432/tripwise');
      assert.strictEqual(appEnv(config).PORT, '17652');
      assert.strictEqual(config.services.postgres.environment.POSTGRES_PASSWORD, 'tripwise');
      assert.strictEqual(Number(config.services.postgres.deploy.replicas), 1);
    },
  },

  'postgres-custom-credentials': {
    files: ['docker-compose.yml'],
    env: {
      TRIPWISE_DB_USER: 'twuser',
      TRIPWISE_DB_PASSWORD: 'tw-secret',
      TRIPWISE_DB_NAME: 'twdb',
      TRIPWISE_DB_DIR: './pgdata-custom',
    },
    check(config) {
      // 变量来自 shell（与 .env 等价）时，app 的默认 URL 与数据库服务必须同时跟随。
      assert.strictEqual(appEnv(config).DATABASE_URL, 'postgres://twuser:tw-secret@postgres:5432/twdb');
      const pg = config.services.postgres;
      assert.strictEqual(pg.environment.POSTGRES_USER, 'twuser');
      assert.strictEqual(pg.environment.POSTGRES_PASSWORD, 'tw-secret');
      assert.strictEqual(pg.environment.POSTGRES_DB, 'twdb');
      assert(pg.volumes[0].source.endsWith('/pgdata-custom'));
    },
  },

  'external-database': {
    files: ['docker-compose.yml'],
    env: {
      DATABASE_URL: 'postgres://ext:extpw@db.example.test:5432/extdb',
      TRIPWISE_POSTGRES_REPLICAS: '0',
    },
    check(config) {
      // 外部数据库：显式 DATABASE_URL 优先，内置 postgres 关闭。
      assert.strictEqual(appEnv(config).DATABASE_URL, 'postgres://ext:extpw@db.example.test:5432/extdb');
      assert.strictEqual(Number(config.services.postgres.deploy.replicas), 0);
    },
  },

  'mysql-default': {
    files: ['docker-compose.yml', 'docker-compose.mysql.yml'],
    check(config) {
      assert.strictEqual(appEnv(config).DATABASE_URL, 'mysql://tripwise:tripwise@mysql:3306/tripwise?allowPublicKeyRetrieval=true');
      // 覆盖文件必须默认关掉内置 PostgreSQL。
      assert.strictEqual(Number(config.services.postgres.deploy.replicas), 0);
      const mysql = config.services.mysql;
      assert.strictEqual(mysql.image, 'mysql:8.4');
      assert.strictEqual(Object.hasOwn(mysql, 'ports'), false, '内置数据库不得发布端口');
      assert(mysql.healthcheck.test.join(' ').includes('mysqladmin ping'));
      assert.strictEqual(mysql.environment.MYSQL_DATABASE, 'tripwise');
      assert.strictEqual(mysql.environment.MYSQL_USER, 'tripwise');
      assert.strictEqual(mysql.environment.MYSQL_PASSWORD, 'tripwise');
      assert.strictEqual(mysql.environment.MYSQL_ROOT_PASSWORD, 'tripwise');
      assert.deepEqual(mysql.volumes.map(targetOf), ['/var/lib/mysql']);
      assert(mysql.volumes[0].source.endsWith('/mysql'));
      assert.strictEqual(mysql.labels['com.centurylinklabs.watchtower.enable'], 'false');
    },
  },

  'mysql-custom-credentials': {
    files: ['docker-compose.yml', 'docker-compose.mysql.yml'],
    env: {
      TRIPWISE_DB_USER: 'twuser',
      TRIPWISE_DB_PASSWORD: 'mysql-secret',
      TRIPWISE_DB_NAME: 'twdb',
      TRIPWISE_DB_DIR: './mysqldata',
    },
    check(config) {
      assert.strictEqual(appEnv(config).DATABASE_URL, 'mysql://twuser:mysql-secret@mysql:3306/twdb?allowPublicKeyRetrieval=true');
      assert.strictEqual(config.services.mysql.environment.MYSQL_ROOT_PASSWORD, 'mysql-secret');
      assert(config.services.mysql.volumes[0].source.endsWith('/mysqldata'));
    },
  },

  'build-overlay': {
    files: ['docker-compose.yml', 'docker-compose.build.yml'],
    check(config) {
      assert.strictEqual(config.services.tripwise.image, 'tripwise:local');
      assert.strictEqual(config.services.tripwise.build.dockerfile, 'Dockerfile');
      // 源码构建版默认不启动 watchtower：它只在 auto-update profile 下。
      // `compose config` 会省略未启用 profile 的服务，所以“不存在”与“带该 profile”都算通过。
      const watchtower = config.services.watchtower;
      assert(!watchtower || JSON.stringify(watchtower.profiles) === '["auto-update"]',
        `watchtower must stay behind the auto-update profile: ${JSON.stringify(watchtower)}`);
      // 内置 PostgreSQL 仍使用官方镜像。
      assert.strictEqual(config.services.postgres.image, 'postgres:17-alpine');
    },
  },

  'mysql-build-overlay': {
    files: ['docker-compose.yml', 'docker-compose.mysql.yml', 'docker-compose.build.yml'],
    check(config) {
      assert.strictEqual(config.services.tripwise.image, 'tripwise:local');
      assert.strictEqual(appEnv(config).DATABASE_URL, 'mysql://tripwise:tripwise@mysql:3306/tripwise?allowPublicKeyRetrieval=true');
      assert.strictEqual(Number(config.services.postgres.deploy.replicas), 0);
    },
  },
};

function runScenario(name) {
  const scenario = scenarios[name];
  if (!scenario) throw new Error(`unknown scenario: ${name}`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'compose-config-'));
  try {
    const files = scenario.files || ['docker-compose.yml'];
    for (const file of files) fs.copyFileSync(path.join(repoRoot, file), path.join(dir, file));
    if (scenario.envFile) fs.copyFileSync(path.join(repoRoot, scenario.envFile), path.join(dir, '.env'));
    const args = ['compose'];
    for (const file of files) args.push('-f', file);
    args.push('config', '--format', 'json');
    const bin = process.env.COMPOSE_BIN || 'docker';
    const [cmd, ...prefix] = bin.split(/\s+/);
    const result = spawnSync(cmd, [...prefix, ...args], {
      cwd: dir,
      env: sanitizedEnv(scenario.env || {}),
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    });
    if (result.error) throw new Error(`${name}: failed to run Compose: ${result.error.message}`);
    if (result.status !== 0) throw new Error(`${name}: Compose config failed\n${result.stderr || result.stdout}`);
    scenario.check(JSON.parse(result.stdout));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function main() {
  const requested = process.argv.slice(2).filter((arg) => !arg.startsWith('-'));
  const names = requested.length ? requested : Object.keys(scenarios);
  for (const name of names) {
    runScenario(name);
    process.stdout.write(`ok ${name}\n`);
  }
  process.stdout.write(`compose config: ${names.length}/${names.length} scenarios passed\n`);
}

if (require.main === module) {
  try { main(); } catch (error) { console.error(String(error.message || error)); process.exit(1); }
}

module.exports = { scenarios, runScenario };
