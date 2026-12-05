# C6 技术设计

契约：父 `design.md` §9、§10。参考（只读）：`D:\My2KProjects\cnb2api-panel\Dockerfile`、`docker-compose.yaml`、`docker-compose.build.yaml`、`.dockerignore`、`nginx.conf`、`.github/workflows/build-and-release.yml`、`scripts/ci-backend.sh`。差异：本项目无前端构建阶段（单阶段镜像）；镜像推 GHCR 且 `main` 推送就出 `latest`（cnb2api-panel 只在标签出镜像），以便 watchtower 跟随 `main` 自动更新。

## 1. Dockerfile

```dockerfile
ARG NODE_VERSION=26.12.1
FROM node:${NODE_VERSION}-bookworm-slim

ARG APP_VERSION=dev
ARG VCS_REF=unknown
LABEL org.opencontainers.image.title="azurekiln-tripwise-server" \
      org.opencontainers.image.description="行程有谱 tripwise 服务端与 Web 前端" \
      org.opencontainers.image.source="https://github.com/azurekiln2333/azurekiln-tripwise-server" \
      org.opencontainers.image.version="${APP_VERSION}" \
      org.opencontainers.image.revision="${VCS_REF}"

WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787 DATA_DIR=/app/data APP_VERSION=${APP_VERSION}

COPY package.json ./package.json
COPY src/ ./src/
COPY web/ ./web/
COPY scripts/grant-admin.js ./scripts/grant-admin.js
COPY --chmod=0755 docker-entrypoint.sh ./docker-entrypoint.sh
RUN mkdir -p /app/data && chown node:node /app/data

EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8787/api/health',{signal:AbortSignal.timeout(4000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/app/docker-entrypoint.sh"]
CMD ["node", "src/server.js"]
```

- `scripts/grant-admin.js` 由 C2 提供；若 C6 先于 C2 合并，`COPY` 会失败 → C6 分支中先用 `COPY scripts/ ./scripts/` 并在 `.dockerignore` 只放行 `scripts/grant-admin.js`（目录存在、文件缺失时不报错），C7 复核。
- `COPY --chmod` 需要 BuildKit（buildx 与 Docker 23+ 默认开启）。另在 `.gitattributes` 保证 `*.sh text eol=lf`，并 `git update-index --chmod=+x docker-entrypoint.sh`。

## 2. docker-entrypoint.sh

```sh
#!/bin/sh
set -eu
if [ "$(id -u)" = "0" ]; then
  mkdir -p "${DATA_DIR:-/app/data}"
  chown -R node:node "${DATA_DIR:-/app/data}" 2>/dev/null || echo "[entrypoint] 无法修改 ${DATA_DIR:-/app/data} 的属主，请在宿主机执行 chown -R 1000:1000 ./data" >&2
  exec setpriv --reuid=node --regid=node --init-groups "$@"
fi
exec "$@"
```

`setpriv` 来自 Debian 基础包 util-linux（bookworm-slim 自带）。实现时先 `docker run --rm --entrypoint sh node:26.12.1-bookworm-slim -c 'command -v setpriv'` 确认；若缺失改为 `apt-get install -y --no-install-recommends gosu` 并 `exec gosu node "$@"`，在 design 中记录。`init: true` + `exec` 保证 SIGTERM 到达 node（server.js 已在 SIGTERM 时 `db.saveNow()`，watchtower 替换容器不会丢未落盘数据）。

## 3. Compose

`docker-compose.yaml` 按 cnb2api-panel 同构改名：`panel`→`tripwise`，`PANEL_*`→`TRIPWISE_*`，环境变量块：

```yaml
    environment:
      HOST: 0.0.0.0
      PORT: "8787"
      DATA_DIR: /app/data
```

GitHub 仓库与默认 GHCR 镜像包均公开，使用现有镜像地址。默认 `docker-compose.yaml` 中的 watchtower 只挂载 Docker socket，不引用 `config.json`；拉取与自动更新均无需登录或创建凭据文件。仅在使用自选私有镜像时，叠加可选 `docker-compose.private.yaml` 提供凭据挂载：

```yaml
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
      - ${DOCKER_CONFIG_DIR:-~/.docker}/config.json:/config.json:ro
```

私有镜像先按 `docs/deploy.md` 执行 `docker login ghcr.io -u <github-user>`，确认 `config.json` 存在，并将 `.env` 中的 `DOCKER_CONFIG_DIR` 设为该文件所在的绝对目录。缺失文件会被 Docker 创建成目录，导致 watchtower 读取失败。拉取和启动时显式叠加覆盖文件：

```bash
docker compose -f docker-compose.yaml -f docker-compose.private.yaml pull
docker compose -f docker-compose.yaml -f docker-compose.private.yaml up -d
```

## 4. CI 作业图

```
test ──► docker-smoke ──► image (push main | v*) ──► release (v*)
```

- 全局 `concurrency: { group: ci-${{ github.ref }}, cancel-in-progress: ${{ github.ref != 'refs/heads/main' }} }`（main 上不取消，保证每个 main 提交都出镜像）。
- `image` 条件：`github.event_name == 'push' && (github.ref == 'refs/heads/main' || startsWith(github.ref, 'refs/tags/v'))`。
- 发布后只读验证仓库与 GHCR 包均为 public，并用空 `DOCKER_CONFIG` 匿名拉取本次 digest。原私有约束是规划者假设，已按用户 2026-12-04 更正作废；改变可见性、新增协作者或 Deploy Key 前须先征得用户同意。
- metadata-action：

```yaml
images: ghcr.io/${{ github.repository }}
tags: |
  type=raw,value=latest,enable={{is_default_branch}}
  type=ref,event=branch,enable={{is_default_branch}}
  type=sha,format=short,prefix=sha-
  type=semver,pattern={{version}}
  type=semver,pattern={{major}}.{{minor}}
```

  （`type=sha` 默认 7 位短 sha；semver 的 `major.minor` 对预发布自动不生成。）
- `APP_VERSION`：标签时 `${GITHUB_REF_NAME#v}`，main 时 `main-${GITHUB_SHA::7}`，用一个 shell 步骤写入 `$GITHUB_OUTPUT`。`VCS_REF=${{ github.sha }}`。
- 仓库名大小写：`github.repository` 为 `azurekiln2333/azurekiln-tripwise-server`（已小写），无需转换。

## 5. scripts/ci-docker-smoke.sh

```bash
#!/usr/bin/env bash
set -euo pipefail
IMAGE=${IMAGE:-tripwise:ci}; NAME=tripwise-smoke; PORT=${SMOKE_PORT:-18787}
docker build --build-arg APP_VERSION=ci -t "$IMAGE" .
cleanup() { docker logs "$NAME" 2>&1 | tail -n 80 || true; docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker run -d --name "$NAME" -p "$PORT:8787" -e JWT_SECRET=ci-secret-0123456789abcdef "$IMAGE"
# 轮询 health（60s）→ curl 断言 content-type → docker exec stat 属主 → docker top 用户
# compose 校验：tmp=$(mktemp -d); cp docker-compose*.yaml "$tmp"; : > "$tmp/.env"; (cd "$tmp" && docker compose -f docker-compose.yaml config -q && docker compose -f docker-compose.yaml -f docker-compose.build.yaml config -q)
```

本地无 Docker 时该脚本只在 CI 中验证；pi 在回报中说明。

## 6. 回滚

- 线上固定旧镜像：`.env` 设 `TRIPWISE_IMAGE=ghcr.io/azurekiln2333/azurekiln-tripwise-server:sha-<old>`，`docker compose up -d`；watchtower 只跟随同一标签的新摘要，固定 sha 标签不会再变。
- 暂停自动更新：`docker compose stop watchtower`。
