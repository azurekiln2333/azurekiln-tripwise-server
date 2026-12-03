#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
IMAGE=${IMAGE:-tripwise:ci}
NAME=${NAME:-tripwise-smoke}
PORT=${SMOKE_PORT:-18787}
CONTAINER_ID=''
SMOKE_DIR=''

cleanup() {
  local status=$?
  if [[ -n "$CONTAINER_ID" ]]; then
    if (( status != 0 )); then docker logs "$CONTAINER_ID" 2>&1 | tail -n 80 || true; fi
    docker rm -f "$CONTAINER_ID" >/dev/null 2>&1 || status=1
  fi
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
docker run --rm --network none --entrypoint node "$IMAGE" -e '
  const assert = require("node:assert/strict");
  const fs = require("node:fs");
  assert.deepEqual(fs.readdirSync("/app").sort(), ["docker-entrypoint.sh", "package.json", "scripts", "src", "web"]);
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
CONTAINER_ID=$(docker run -d --name "$NAME" -p "127.0.0.1:$PORT:8787" \
  --mount "type=bind,source=$SMOKE_DIR/data,target=/app/data" \
  -e JWT_SECRET=ci-secret-0123456789abcdef "$IMAGE")

base_url="http://127.0.0.1:$PORT"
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

cp docker-compose.yaml docker-compose.private.yaml docker-compose.build.yaml "$SMOKE_DIR/"
cp .env.example "$SMOKE_DIR/.env"
(
  cd "$SMOKE_DIR"
  docker compose -f docker-compose.yaml config -q
  docker compose -f docker-compose.yaml -f docker-compose.private.yaml config -q
  docker compose -f docker-compose.yaml -f docker-compose.build.yaml config -q
)
# 公开镜像必须开箱可用：默认 compose 不得引用私有 config.json 路径，
# 凭据挂载只能出现在显式的私有镜像覆盖文件里。
compose_json=$(cd "$SMOKE_DIR" && docker compose -f docker-compose.yaml config --format json)
node -e '
  const assert = require("node:assert/strict");
  const config = JSON.parse(process.argv[1]);
  const targets = config.services.watchtower.volumes.map((volume) => volume.target);
  assert.deepEqual(targets, ["/var/run/docker.sock"]);
' "$compose_json"
private_json=$(cd "$SMOKE_DIR" && docker compose -f docker-compose.yaml -f docker-compose.private.yaml config --format json)
node -e '
  const assert = require("node:assert/strict");
  const config = JSON.parse(process.argv[1]);
  const targets = config.services.watchtower.volumes.map((volume) => volume.target);
  assert(targets.includes("/config.json"));
  const source = config.services.watchtower.volumes.find((volume) => volume.target === "/config.json").source;
  assert(source.endsWith("/config.json"));
' "$private_json"
# 直接使用模板作为 env_file 时，APP_VERSION 必须保持未设置，否则会覆盖镜像内置版本。
compose_json=$(cd "$SMOKE_DIR" && docker compose -f docker-compose.yaml config --format json)
node -e '
  const assert = require("node:assert/strict");
  const config = JSON.parse(process.argv[1]);
  const env = config.services.tripwise.environment;
  assert.strictEqual(Object.prototype.hasOwnProperty.call(env, "APP_VERSION"), false);
  assert.strictEqual(env.HOST, "0.0.0.0");
  assert.strictEqual(env.PORT, "8787");
' "$compose_json"
# 显式设置时仍可覆盖，避免把模板注释当成禁止使用该变量。
printf 'APP_VERSION=compose-override\n' >> "$SMOKE_DIR/.env"
compose_json=$(cd "$SMOKE_DIR" && docker compose -f docker-compose.yaml config --format json)
node -e '
  const assert = require("node:assert/strict");
  const config = JSON.parse(process.argv[1]);
  assert.strictEqual(config.services.tripwise.environment.APP_VERSION, "compose-override");
' "$compose_json"
: > "$SMOKE_DIR/.env"
echo 'Docker image allowlist, non-root entrypoint, bind-mount/database ownership, healthcheck, static/API routes, and both Compose configurations passed.'
