#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
IMAGE=${IMAGE:-tripwise:ci}
NAME=${NAME:-tripwise-smoke}
# 宿主机端口不用 PORT 命名：PORT 一旦被导出会被 compose 当作应用端口插值。
HOST_PORT=${SMOKE_PORT:-18787}
CONTAINER_ID=''
SMOKE_DIR=''
COMPOSE_STARTED=''

compose_down() {
  (cd "$SMOKE_DIR" && COMPOSE_PROJECT_NAME=tripwise-smoke docker compose -f docker-compose.yml down --remove-orphans) >/dev/null 2>&1
}

cleanup() {
  local status=$?
  if [[ -n "$CONTAINER_ID" ]]; then
    if (( status != 0 )); then docker logs "$CONTAINER_ID" 2>&1 | tail -n 80 || true; fi
    docker rm -f "$CONTAINER_ID" >/dev/null 2>&1 || status=1
  fi
  if [[ -n "$COMPOSE_STARTED" ]]; then compose_down || status=1; fi
  if [[ -n "$SMOKE_DIR" ]]; then
    # 入口会把绑定目录交给 node；归还临时目录属主后复用测试 helper 回收。
    if [[ -d "$SMOKE_DIR/data" ]]; then
      docker run --rm --network none --entrypoint chown \
        --mount "type=bind,source=$SMOKE_DIR/data,target=/data" \
        "$IMAGE" -R "$(id -u):$(id -g)" /data || status=1
    fi
    node -e 'require("./test/helpers/server").recycleTempDir(process.argv[1])' "$SMOKE_DIR" || status=1
  fi
  return "$status"
}
trap cleanup EXIT

docker build --build-arg APP_VERSION=ci -t "$IMAGE" .

# 未启动的镜像只能包含白名单；运行后才由入口创建 data/。
# 运行镜像按 package-lock.json 安装 pg / mysql2，因此多了 node_modules 与 package-lock.json。
docker run --rm --network none --entrypoint node "$IMAGE" -e '
  const assert = require("node:assert/strict");
  const fs = require("node:fs");
  assert.deepEqual(fs.readdirSync("/app").sort(), ["docker-entrypoint.sh", "node_modules", "package-lock.json", "package.json", "scripts", "src", "web"]);
  require.resolve("pg");
  require.resolve("mysql2");
  const scripts = fs.readdirSync("/app/scripts");
  assert(scripts.includes("ci-backend.sh"));
  assert(scripts.every(name => ["ci-backend.sh", "grant-admin.js"].includes(name)));
'
# 已是非 root 时，入口不能要求 chown 或再次提权。
docker run --rm --network none --user node "$IMAGE" node -e \
  'if (process.getuid() !== 1000) process.exit(1)'

if [[ "$OSTYPE" == msys* || "$OSTYPE" == cygwin* || "$OSTYPE" == win32* ]]; then
  smoke_root='E:/MyNewProjects/Temp/azurekiln-tripwise-server-tw-deploy-cicd-20261202'
  SMOKE_DIR=$(TEST_TMP_DIR="${TEST_TMP_DIR:-$smoke_root}" node -e 'process.stdout.write(require("./test/helpers/server").makeTempDir("docker-smoke-"))')
else
  SMOKE_DIR=$(node -e 'process.stdout.write(require("./test/helpers/server").makeTempDir("docker-smoke-"))')
fi
mkdir -p "$SMOKE_DIR/data"
CONTAINER_ID=$(docker run -d --name "$NAME" -p "127.0.0.1:$HOST_PORT:17652" \
  --mount "type=bind,source=$SMOKE_DIR/data,target=/app/data" \
  -e JWT_SECRET=ci-secret-0123456789abcdef "$IMAGE")

base_url="http://127.0.0.1:$HOST_PORT"
deadline=$((SECONDS + 60))
until curl --fail --silent --connect-timeout 1 --max-time 2 "$base_url/api/health" >/dev/null; do
  if (( SECONDS >= deadline )); then
    echo 'Container health endpoint did not become ready within 60 seconds' >&2
    exit 1
  fi
  sleep 1
done

# 期望版本经参数传入，不依赖运行参数或 env_file；发布体检用同一断言方式。
expected_version=ci
health=$(curl --fail --silent --max-time 5 "$base_url/api/health")
node -e 'const h=JSON.parse(process.argv[1]); if (h.status !== "ok" || h.version !== process.argv[2]) process.exit(1)' \
  "$health" "$expected_version"
for route in / /admin /share; do
  content_type=$(curl --fail --silent --max-time 5 --output /dev/null --write-out '%{content_type}' "$base_url$route")
  [[ "$content_type" == text/html* ]] || { echo "$route did not return HTML: $content_type" >&2; exit 1; }
done
curl --fail --silent --max-time 5 --output /dev/null "$base_url/assets/api.js"
curl --fail --silent --max-time 5 --output /dev/null "$base_url/api/destinations"

# 通过真实 API 触发落盘，不启动第二个 DB 写入进程，也不打印返回令牌。
curl --fail --silent --max-time 10 --output /dev/null -H 'Content-Type: application/json' \
  --data '{"account":"ci-smoke@example.test","nickname":"容器验收","password":"ci-smoke-password-012345"}' \
  "$base_url/api/auth/register"
for _ in $(seq 1 20); do
  if docker exec "$CONTAINER_ID" test -f /app/data/db.json; then break; fi
  sleep 0.25
done
for path in /app/data /app/data/db.json; do
  owner=$(docker exec "$CONTAINER_ID" stat -c '%U:%G' "$path")
  [[ "$owner" == node:node ]] || { echo "$path owner is $owner, expected node:node" >&2; exit 1; }
done
# docker exec 默认继承镜像 root，不代表入口 exec 后的应用身份；检查真实 PID 1。
docker exec "$CONTAINER_ID" node -e '
  const assert = require("node:assert/strict");
  const fs = require("node:fs");
  const status = fs.readFileSync("/proc/1/status", "utf8");
  assert.deepEqual(status.match(/^Uid:\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)/m).slice(1), ["1000", "1000", "1000", "1000"]);
  assert(fs.readFileSync("/proc/1/cmdline", "utf8").includes("src/server.js"));
'
docker top "$CONTAINER_ID" -eo uid,pid,args

deadline=$((SECONDS + 45))
until [[ "$(docker inspect --format '{{.State.Health.Status}}' "$CONTAINER_ID")" == healthy ]]; do
  if (( SECONDS >= deadline )); then echo 'Docker HEALTHCHECK did not become healthy' >&2; exit 1; fi
  sleep 1
done

docker rm -f "$CONTAINER_ID" >/dev/null
CONTAINER_ID=''

# compose 插值时 shell 变量优先于 .env，先清掉，保证下面的断言只取决于 .env。
unset HOST PORT DATA_DIR APP_VERSION COMPOSE_PROJECT_NAME
cp docker-compose.yml docker-compose.build.yml "$SMOKE_DIR/"
# 断言解析后的 compose 配置；$1 为附加 compose 文件（可空），$2 为 node 断言脚本。
compose_assert() {
  local files=(-f docker-compose.yml)
  [[ -n "$1" ]] && files+=(-f "$1")
  local json
  json=$(cd "$SMOKE_DIR" && docker compose "${files[@]}" config --format json)
  node -e "const assert = require('node:assert/strict'); const config = JSON.parse(process.argv[1]); $2" "$json"
}
defaults_check='
  const app = config.services.tripwise;
  assert.deepEqual(app.ports.map((p) => [p.host_ip, String(p.published), Number(p.target)]), [["127.0.0.1", "17652", 17652]]);
  assert.deepEqual(app.volumes.map((v) => v.target), ["/app/data"]);
  assert(app.volumes[0].source.endsWith("/data"));
  assert.strictEqual(app.environment.HOST, "0.0.0.0");
  assert.strictEqual(app.environment.PORT, "17652");
  assert.strictEqual(app.environment.DATA_DIR, "/app/data");
  // 模板与无 .env 时都不得注入 APP_VERSION，否则会覆盖镜像内置版本。
  assert.strictEqual(Object.hasOwn(app.environment, "APP_VERSION"), false);
  // watchtower 只挂 Docker socket，不读取任何凭据文件。
  assert.deepEqual(config.services.watchtower.volumes.map((v) => v.target), ["/var/run/docker.sock"]);
'

# 1. 没有 .env：两份 compose 都能解析，并全部取默认值。
rm -f "$SMOKE_DIR/.env"
compose_assert '' "$defaults_check"
compose_assert docker-compose.build.yml 'assert.strictEqual(config.services.tripwise.image, "tripwise:local");'

# 2. 直接用模板作为 .env：结果与默认值一致。
cp .env.example "$SMOKE_DIR/.env"
compose_assert '' "$defaults_check"
compose_assert docker-compose.build.yml 'assert.strictEqual(config.services.tripwise.image, "tripwise:local");'

# 3. .env 自定义：端口映射、数据挂载与容器内变量必须跟随同一组值。
cat > "$SMOKE_DIR/.env" <<'EOF'
PORT=18080
DATA_DIR=/srv/tripwise
TRIPWISE_BIND_HOST=0.0.0.0
TRIPWISE_PORT=28080
TRIPWISE_DATA_DIR=./custom-data
TRIPWISE_IMAGE=example.test/tripwise:pinned
TRIPWISE_BUILD_IMAGE=example.test/tripwise:dev
APP_VERSION=compose-override
EOF
compose_assert '' '
  const app = config.services.tripwise;
  assert.strictEqual(app.image, "example.test/tripwise:pinned");
  assert.deepEqual(app.ports.map((p) => [p.host_ip, String(p.published), Number(p.target)]), [["0.0.0.0", "28080", 18080]]);
  assert.deepEqual(app.volumes.map((v) => v.target), ["/srv/tripwise"]);
  assert(app.volumes[0].source.endsWith("/custom-data"));
  assert.strictEqual(app.environment.PORT, "18080");
  assert.strictEqual(app.environment.DATA_DIR, "/srv/tripwise");
  assert.strictEqual(app.environment.APP_VERSION, "compose-override");
'
compose_assert docker-compose.build.yml 'assert.strictEqual(config.services.tripwise.image, "example.test/tripwise:dev");'

# 4. 实际启动：用本次构建的镜像，分别在没有 .env、以及 .env 改了容器端口时跑通 HEALTHCHECK。
#    第二次证明端口映射和镜像健康检查都跟随 PORT。watchtower 不启动，避免拉取外部镜像。
compose_up() {
  (cd "$SMOKE_DIR" && TRIPWISE_IMAGE="$IMAGE" TRIPWISE_PORT="$HOST_PORT" TRIPWISE_DATA_DIR=./data/compose \
    COMPOSE_PROJECT_NAME=tripwise-smoke docker compose -f docker-compose.yml up -d --pull never --no-deps tripwise)
  local container
  container=$(cd "$SMOKE_DIR" && COMPOSE_PROJECT_NAME=tripwise-smoke docker compose -f docker-compose.yml ps -q tripwise)
  local deadline=$((SECONDS + 90))
  until [[ "$(docker inspect --format '{{.State.Health.Status}}' "$container")" == healthy ]]; do
    if (( SECONDS >= deadline )); then docker logs "$container" 2>&1 | tail -n 80; echo 'Compose service did not become healthy' >&2; exit 1; fi
    sleep 1
  done
  curl --fail --silent --max-time 5 --output /dev/null "http://127.0.0.1:$HOST_PORT/api/health"
}
COMPOSE_STARTED=1
rm -f "$SMOKE_DIR/.env"
compose_up
compose_down
printf 'PORT=18080\n' > "$SMOKE_DIR/.env"
compose_up
compose_down
COMPOSE_STARTED=''
rm -f "$SMOKE_DIR/.env"
echo 'Docker image allowlist, non-root entrypoint, bind-mount/database ownership, healthcheck, static/API routes, and Compose with and without .env passed.'
