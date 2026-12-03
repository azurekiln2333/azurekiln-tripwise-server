# C6 容器化部署与 CI/CD（对齐 cnb2api-panel）

> 父任务：`../12-02-tripwise-web-platform/`。契约以父 `design.md` §9（部署）、§10（CI/CD）为准。执行者：pi-4（`tw-pi-4`，`w7N:p6`），worktree `../tripwise-wt/tw-deploy-cicd`，分支 `feat/tw-deploy-cicd`。依赖：C1 已合并（`web/`、`src/static.js`、`HOST`、`npm test`、最小 `ci.yml`、`scripts/ci-backend.sh`、GitHub 仓库；仓库于 2026-12-04 由用户决定改为 public，GHCR 包仍私有）。完成后 pi-4 转做 C5。

## Goal

一台装有 Docker 的服务器只需 `.env` + `docker-compose.yaml` 即可运行（前后端同一端口 8787）；`main` 每次推送自动构建多架构镜像推到 GHCR，watchtower 自动拉取并重启；也可用构建版 compose 在本机源码构建；CI 全部在 GitHub Actions 上可见且全绿。

## 文件归属

新增：`Dockerfile`、`docker-entrypoint.sh`、`.dockerignore`、`docker-compose.yaml`、`docker-compose.build.yaml`、`nginx.conf`、`scripts/ci-docker-smoke.sh`、`docs/deploy.md`。修改：`.github/workflows/ci.yml`（扩展 C1 的最小版）、`.env.example`（末尾追加 `# ---- 容器部署（C6） ----` 段落）、`.gitattributes`（若缺 `*.sh text eol=lf` 则补）。**不改** `src/`（C1 已提供 `HOST`；如确需改动先向 codex 报告）。

## Requirements

1. **Dockerfile**（父 §9）：`ARG NODE_VERSION=26.12.1`，`node:${NODE_VERSION}-bookworm-slim` 单阶段；`WORKDIR /app`；`ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787 DATA_DIR=/app/data`；只复制 `package.json`、`src/`、`web/`、`scripts/grant-admin.js`、`docker-entrypoint.sh`；`ARG APP_VERSION=dev` → `ENV APP_VERSION`；OCI labels（`org.opencontainers.image.source/revision/version/title/description`）；`EXPOSE 8787`；`HEALTHCHECK`（`/api/health`，`AbortSignal.timeout(4000)`）；`ENTRYPOINT ["/app/docker-entrypoint.sh"]`，`CMD ["node","src/server.js"]`。
2. **权限**：容器以 root 启动，入口脚本 `mkdir -p "$DATA_DIR"`、`chown -R node:node "$DATA_DIR"`（失败只告警），再用 `setpriv --reuid=node --regid=node --init-groups` 降权 `exec "$@"`；已非 root 运行时直接 `exec "$@"`。这样宿主机 `./data` 绑定挂载首次由 Docker 以 root 创建也能写入。
3. **`.dockerignore`**：白名单（`**` 后放行 `package.json`、`src/**`、`web/**`、`scripts/grant-admin.js`、`docker-entrypoint.sh`），确保 `data/`、`.env`、`.trellis/`、参考 demo 目录不进镜像。
4. **`docker-compose.yaml`（拉取版，默认）**：与 cnb2api-panel `docker-compose.yaml` 同构 —— service `tripwise`（`image: ${TRIPWISE_IMAGE:-ghcr.io/azurekiln2333/azurekiln-tripwise-server:latest}`、`restart: unless-stopped`、`init: true`、`env_file: .env`、`environment` 固定 `HOST/PORT/DATA_DIR`、端口 `${TRIPWISE_BIND_HOST:-127.0.0.1}:${TRIPWISE_PORT:-8787}:8787`、卷 `./data:/app/data`、watchtower enable + scope 标签、json-file 10m×3）+ service `watchtower`（`nickfedor/watchtower:1.23.2`，`WATCHTOWER_LABEL_ENABLE`、`WATCHTOWER_SCOPE=${COMPOSE_PROJECT_NAME:-tripwise}`、`WATCHTOWER_POLL_INTERVAL=${WATCHTOWER_POLL_INTERVAL:-600}`、`WATCHTOWER_CLEANUP`，默认只挂 docker.sock；私有镜像的凭据挂载放在可选 `docker-compose.private.yaml` 覆盖文件中，其值为 `${DOCKER_CONFIG_DIR:-~/.docker}/config.json:/config.json:ro`，自身标签 enable=false）。
5. **`docker-compose.build.yaml`（构建版覆盖文件）**：`tripwise: image: tripwise:local, pull_policy: build, build: { context: ., dockerfile: Dockerfile, args: { APP_VERSION: ${APP_VERSION:-local} } }`，watchtower 标签 enable 设为 `"false"`；`watchtower: profiles: [auto-update]`。用法 `docker compose -f docker-compose.yaml -f docker-compose.build.yaml up -d --build`。`.env.example` 中的 `APP_VERSION` 保持注释：拉取版 compose 的 `env_file: .env` 会把空值也注入容器并覆盖镜像内置版本，只有显式写值时才覆盖。
6. **`nginx.conf`** 示例：参照 cnb2api-panel `nginx.conf`（443 + 80→443），`proxy_pass http://127.0.0.1:8787`，`Host`/`X-Real-IP`/`X-Forwarded-Proto`/`X-Forwarded-Host`，`proxy_buffering off`、`proxy_read_timeout 300s`（AI 接口），`client_max_body_size 4m`，注释提示 `.env` 设置 `PUBLIC_URL` 与 `TRUST_PROXY=1`。
7. **CI（`.github/workflows/ci.yml`）**：在 C1 的 `test` 作业基础上新增（父 §10）：
   - `docker-smoke`（needs test，所有事件）：`bash scripts/ci-docker-smoke.sh` —— `docker build` → `docker run -d -p 18787:8787` → 轮询 `/api/health` 至 60 秒 → 断言 `/`、`/admin`、`/share` 为 `text/html`、`/assets/api.js` 200、`/api/destinations` 200 → 断言 `/app/data/db.json` 属主为 `node` → 校验两份 compose：`docker compose -f docker-compose.yaml config -q` 与叠加 build 文件的 `config -q`（用临时空 `.env`）→ 清理。失败时打印容器日志。
   - `image`（needs docker-smoke；仅 `push` 到 `main` 或 `v*` 标签）：`permissions: packages: write`；QEMU + buildx；`docker/login-action` 登录 `ghcr.io`（`github.actor` / `github.token`）；`docker/metadata-action` 标签：`main` → `latest`、`main`、`sha-<7位>`；`v*` → `{{version}}`、`{{major}}.{{minor}}`（预发布不打 `major.minor`）；`flavor: latest=false` 关闭自动 latest，`type=sha` 仅默认分支生成（`enable={{is_default_branch}}`），避免版本发布重写回滚用的 sha 标签；平台 `linux/amd64,linux/arm64`；`build-args: APP_VERSION=<版本或 main-<sha7>>`；`cache-from/to: type=gha`。发布后只读体检：仓库须 public、包可见性必须解析为 `public` 或 `private`（public 时用空 `DOCKER_CONFIG` 证明免登录可拉取；未知值直接失败）、同一 digest 的预期 tags、双架构清单与镜像文件白名单（含严格相等的 `APP_VERSION`），结论写入 summary，不做任何可见性修改。
   - `release`（needs image；仅 `v*` 标签）：`permissions: contents: write`；该作业不 checkout，因此 `gh release view/create` 必须显式 `GH_REPO: ${{ github.repository }}` 或 `--repo`；`gh release create "$GITHUB_REF_NAME" --verify-tag --generate-notes`（含 `-` 加 `--prerelease`；已存在则跳过）。
   - 动作版本与 cnb2api-panel 工作流一致（`actions/checkout@v7`、`actions/setup-node@v7`、`docker/setup-buildx-action@v4`、`docker/login-action@v4`、`docker/build-push-action@v7`）；`docker/metadata-action`、`docker/setup-qemu-action` 用 `gh api repos/docker/<name>/releases/latest --jq .tag_name` 查询的当前主版本。
8. **`.env.example` 段落**：`TRIPWISE_IMAGE`、`TRIPWISE_BIND_HOST`、`TRIPWISE_PORT`、`COMPOSE_PROJECT_NAME`、`WATCHTOWER_POLL_INTERVAL`、`DOCKER_CONFIG_DIR`，并强调容器部署必须设置 `JWT_SECRET`、建议设置 `SETTINGS_ENCRYPTION_KEY`、反代时设置 `PUBLIC_URL`/`TRUST_PROXY=1`。
9. **`docs/deploy.md`**：拉取版部署（公开镜像免登录默认路径；私有镜像先 `docker login ghcr.io -u <user>` 用 `read:packages` PAT 并叠加 `docker-compose.private.yaml`；不得自行把包设为公开）、构建版部署、自动更新原理与关闭方法、固定版本/回滚（`TRIPWISE_IMAGE=...:sha-<old>`）、数据备份（`./data` 含 `db.json`、`.dev-jwt-secret`、`master.key`）、应急（stop → `docker compose run --rm --no-deps tripwise node scripts/grant-admin.js <账号>` → up -d、`FORCE_PASSWORD_LOGIN=1`）、nginx 与单端口说明、首次管理员（`ADMIN_ACCOUNTS`）。

## Acceptance Criteria

- [x] 分支 CI（run `46819845506`，`811ed8b`）：`docker build .` 成功；容器内 `GET /api/health` 返回 `version`；`/`、`/admin`、`/share`、`/assets/*` 同端口可访问；`/app/data` 归属 `node`，PID 1 以 uid 1000 运行。
- [x] `docker compose -f docker-compose.yaml config -q` 与 `-f docker-compose.yaml -f docker-compose.build.yaml config -q` 通过（分支 CI）。
- [x] 分支推送时 `test`、`docker-smoke` 成功，`image`/`release` 被跳过（不是失败）。最终分支提交 `bd82e60`：push run `47206945832`、PR run `47206955542` 的 `test` 与 `docker-smoke` 均 success，`image`/`release` 按事件 skipped。
- [ ] 合并到 `main` 后（发布后只读验收，交由主 agent）：`image` 作业成功，`ghcr.io/azurekiln2333/azurekiln-tripwise-server:latest`、`:main`、`:sha-<7位>` 存在（`gh api /user/packages/container/azurekiln-tripwise-server/versions` 可查），镜像为 amd64+arm64。
- [x] 镜像中不含 `.env`、`data/`、`.trellis/`、`588c64fc-*`（分支 CI 断言 `/app` 只见 `docker-entrypoint.sh package.json scripts src web`）。
- [x] 源码仓库为 public（`gh repo view --json visibility` = PUBLIC）；包可见性由维护者单独决定，代码/文档/CI 均不修改它（后续 fix 分支已支持 public 与 private 两种合法结论）。
- [x] `.env.example` 的 `APP_VERSION` 保持注释，模板路径不会覆盖镜像内置版本；冒烟与发布后体检分别断言。
- [x] 发布后体检的版本断言严格等于构建版本（经 `EXPECTED_APP_VERSION` 传入，不覆盖镜像内 `APP_VERSION`），兼容 `main-<sha7>`、正式版与 `1.0.0-rc.1` 等预发布；`type=sha` 标签仅 main 生成。分支 CI 部分已验证，发布后只读体检待 main/tag。
- [x] `docs/deploy.md` 中的命令可直接复制执行；提交规范、无署名。

## 后续修复分支 `fix/tw-ghcr-visibility`（2026-12-04）

- [ ] GHCR 包实测为 public（`main` run `47216660376`：`Expected GHCR package visibility=private, got: public`）。`fix/tw-ghcr-visibility` 已准备好「接受公开镜像」的代码/文档/spec 修复（发布体检接受 public 并验证匿名拉取、默认 compose 不再强挂 `config.json`、私有镜像改为可选 override、部署文档与 spec 同步）。
- [ ] **待用户明确同意镜像保持公开后才能合入**；本分支不改任何可见性设置、不发布镜像、不合 `main`。若用户选择私有，主 agent 重新定向（新私有包名或恢复 private + 登录流程）。

