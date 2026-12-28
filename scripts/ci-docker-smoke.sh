#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
IMAGE=${IMAGE:-tripwise:ci}
NAME=${NAME:-tripwise-smoke}
# 宿主机端口不用 PORT 命名：PORT 一旦被导出会被 compose 当作应用端口插值。
HOST_PORT=${SMOKE_PORT:-18787}
PROJECT=${SMOKE_PROJECT:-tripwise-smoke}
MYSQL_PROJECT=${SMOKE_MYSQL_PROJECT:-tripwise-smoke-mysql}
SMOKE_DIR=''
COMPOSE_STARTED=''

# 运行期用到的 compose 变量都在这里重置，避免从环境泄漏；各阶段自行 export。
unset HOST PORT DATA_DIR APP_VERSION COMPOSE_PROJECT_NAME DATABASE_URL DATABASE_CONNECT_TIMEOUT_MS \
  TRIPWISE_DB_USER TRIPWISE_DB_PASSWORD TRIPWISE_DB_NAME TRIPWISE_DB_DIR TRIPWISE_POSTGRES_REPLICAS

compose_pg() {
  (cd "$SMOKE_DIR" && COMPOSE_PROJECT_NAME="$PROJECT" docker compose -f docker-compose.yml "$@")
}
compose_my() {
  (cd "$SMOKE_DIR" && COMPOSE_PROJECT_NAME="$MYSQL_PROJECT" docker compose -f docker-compose.yml -f docker-compose.mysql.yml "$@")
}

cleanup() {
  local status=$?
  if [[ -n "$COMPOSE_STARTED" ]]; then
    compose_pg down --remove-orphans -v >/dev/null 2>&1 || status=1
    compose_my down --remove-orphans -v >/dev/null 2>&1 || status=1
  fi
  if [[ -n "$SMOKE_DIR" && -d "$SMOKE_DIR" ]]; then
    # 入口把 DATA_DIR 交给 node，数据库把数据目录交给 postgres/mysql；
    # 归还临时目录属主后复用测试 helper 回收。
    docker run --rm --network none --entrypoint chown --user 0 \
      --mount "type=bind,source=$SMOKE_DIR,target=/work" \
      "$IMAGE" -R "$(id -u):$(id -g)" /work >/dev/null 2>&1 || true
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

# 解析 compose 配置：默认 PostgreSQL、.env 模板、MySQL 覆盖、外部数据库、构建覆盖与嵌套默认值。
node scripts/ci-compose-config.js

if [[ "$OSTYPE" == msys* || "$OSTYPE" == cygwin* || "$OSTYPE" == win32* ]]; then
  smoke_root='E:/MyNewProjects/Temp/azurekiln-tripwise-server-tw-deploy-cicd-20261202'
  SMOKE_DIR=$(TEST_TMP_DIR="${TEST_TMP_DIR:-$smoke_root}" node -e 'process.stdout.write(require("./test/helpers/server").makeTempDir("docker-smoke-"))')
else
  SMOKE_DIR=$(node -e 'process.stdout.write(require("./test/helpers/server").makeTempDir("docker-smoke-"))')
fi
mkdir -p "$SMOKE_DIR/data"
cp docker-compose.yml docker-compose.mysql.yml docker-compose.build.yml "$SMOKE_DIR/"

base_url="http://127.0.0.1:$HOST_PORT"

# 等容器 HEALTHCHECK 变 healthy；compose 的 healthcheck 走容器内 PORT，宿主机端口只用来看 curl。
wait_healthy() {
  local service_id=$1
  local deadline=$((SECONDS + ${2:-120}))
  until [[ "$(docker inspect --format '{{.State.Health.Status}}' "$service_id")" == healthy ]]; do
    if (( SECONDS >= deadline )); then
      docker logs "$service_id" 2>&1 | tail -n 120
      echo 'Compose service did not become healthy' >&2
      exit 1
    fi
    sleep 1
  done
}

wait_http() {
  local deadline=$((SECONDS + 60))
  until curl --fail --silent --connect-timeout 1 --max-time 2 "$base_url/api/health" >/dev/null; do
    if (( SECONDS >= deadline )); then echo "Health endpoint $base_url/api/health not ready" >&2; exit 1; fi
    sleep 1
  done
}

check_http_routes() {
  local health
  health=$(curl --fail --silent --max-time 5 "$base_url/api/health")
  node -e 'const h=JSON.parse(process.argv[1]); if (h.status !== "ok" || h.version !== "ci") process.exit(1)' "$health"
  for route in / /admin /share; do
    local content_type
    content_type=$(curl --fail --silent --max-time 5 --output /dev/null --write-out '%{content_type}' "$base_url$route")
    [[ "$content_type" == text/html* ]] || { echo "$route did not return HTML: $content_type" >&2; exit 1; }
  done
  # app / admin / share 由镜像构建阶段打包，api.js 原样发布。
  for script in api app admin share; do
    curl --fail --silent --max-time 5 --output /dev/null "$base_url/assets/$script.js"
  done
  curl --fail --silent --max-time 5 --output /dev/null "$base_url/api/destinations"
}

register_user() {
  curl --fail --silent --max-time 10 --output /dev/null -H 'Content-Type: application/json' \
    --data "{\"account\":\"$1\",\"nickname\":\"容器验收\",\"password\":\"ci-smoke-password-012345\"}" \
    "$base_url/api/auth/register"
}

login_user() {
  curl --fail --silent --max-time 10 --output /dev/null -H 'Content-Type: application/json' \
    --data "{\"account\":\"$1\",\"password\":\"ci-smoke-password-012345\"}" \
    "$base_url/api/auth/login"
}

# 第二个实例必须被数据库实例锁拒绝，并给出明确提示。
assert_second_instance_refused() {
  local container_id=$1
  local url=$2
  local network
  network=$(docker inspect --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}}{{end}}' "$container_id")
  set +e
  local output
  output=$(timeout 90 docker run --rm --name "${NAME}-second" --network "$network" \
    -e DATABASE_URL="$url" -e JWT_SECRET=ci-secret-0123456789abcdef -e DATA_DIR=/tmp/second "$IMAGE" 2>&1)
  local status=$?
  set -e
  if (( status == 0 )); then echo 'second app instance was not refused' >&2; exit 1; fi
  if (( status == 124 )); then echo 'second app instance did not exit within 90s' >&2; exit 1; fi
  if ! grep -qiE '占用|lock' <<<"$output"; then
    echo "second instance exit message did not mention the lock:" >&2
    echo "$output" >&2
    exit 1
  fi
}

# ---- 1. 内置 PostgreSQL：无 .env，数据落库、重启后仍在、第二个实例被拒绝 ----
export TRIPWISE_IMAGE="$IMAGE"
export TRIPWISE_PORT="$HOST_PORT"
export TRIPWISE_DATA_DIR=./data
export TRIPWISE_DB_DIR=./postgres
COMPOSE_STARTED=1
compose_pg up -d tripwise postgres
pg_app=$(compose_pg ps -q tripwise)
wait_healthy "$pg_app" 120
wait_http
check_http_routes
register_user ci-smoke@example.test
# 运行期不得再写文件存储；DATA_DIR 只放密钥。
docker exec "$pg_app" node -e '
  const fs = require("node:fs");
  if (fs.existsSync("/app/data/db.json")) { console.error("runtime wrote db.json"); process.exit(1); }
'
rows=$(compose_pg exec -T postgres psql -U tripwise -d tripwise -tAc 'select count(*) from tw_users')
[[ "${rows//[[:space:]]/}" -ge 1 ]] || { echo "no user row in PostgreSQL: $rows" >&2; exit 1; }

# 重建容器（保留绑定目录）后同一账号仍能登录，证明数据在数据库里而不是内存。
compose_pg down --remove-orphans
compose_pg up -d tripwise postgres
pg_app=$(compose_pg ps -q tripwise)
wait_healthy "$pg_app" 120
wait_http
login_user ci-smoke@example.test

assert_second_instance_refused "$pg_app" "postgres://tripwise:tripwise@postgres:5432/tripwise"

# .env 参与运行期插值：容器端口跟随 PORT，宿主机端口仍由 TRIPWISE_PORT 控制。
printf 'PORT=18080\n' > "$SMOKE_DIR/.env"
compose_pg down --remove-orphans >/dev/null
compose_pg up -d tripwise postgres
pg_app=$(compose_pg ps -q tripwise)
wait_healthy "$pg_app" 120
wait_http
curl --fail --silent --max-time 5 --output /dev/null "$base_url/api/health"
compose_pg down --remove-orphans >/dev/null
rm -f "$SMOKE_DIR/.env"
unset COMPOSE_PROJECT_NAME

# ---- 2. MySQL 覆盖文件：数据落库、重建容器后仍在 ----
export TRIPWISE_DB_DIR=./mysql-data
compose_my up -d tripwise mysql
my_app=$(compose_my ps -q tripwise)
wait_healthy "$my_app" 240
wait_http
check_http_routes
register_user mysql-smoke@example.test
my_rows=$(compose_my exec -T mysql mysql -utripwise -ptripwise tripwise -N -B -e 'select count(*) from tw_users')
[[ "${my_rows//[[:space:]]/}" -ge 1 ]] || { echo "no user row in MySQL: $my_rows" >&2; exit 1; }

assert_second_instance_refused "$my_app" "mysql://tripwise:tripwise@mysql:3306/tripwise?allowPublicKeyRetrieval=true"

compose_my down --remove-orphans
compose_my up -d tripwise mysql
my_app=$(compose_my ps -q tripwise)
wait_healthy "$my_app" 240
wait_http
login_user mysql-smoke@example.test

compose_my down --remove-orphans
COMPOSE_STARTED=''
rm -f "$SMOKE_DIR/.env"
echo 'Docker image allowlist, non-root entrypoint, compose config, PostgreSQL and MySQL runtime, restart persistence, and the single-instance lock passed.'
