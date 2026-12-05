# C6 执行清单（tw-pi-4）

工作目录：`../tripwise-wt/tw-deploy-cicd`（分支 `feat/tw-deploy-cicd`，基于 C1 合并后的 `main`）。每步提交（Conventional Commits，无署名）并 `git push`。

- [x] 0. `python ./.trellis/scripts/task.py start .trellis/tasks/12-02-tw-deploy-cicd`；读 AGENTS.md 项目规则、父 prd/design §9 §10 §11、本任务 prd/design、design 列出的 cnb2api-panel 参考文件
- [x] 1. `build(docker): add runtime image with privilege-dropping entrypoint`：`Dockerfile`、`docker-entrypoint.sh`（可执行位）、`.dockerignore`、`.gitattributes`（已有 LF 规则，无需修改；本地 shell 语法与 npm test 9/9 + smoke 120/120；容器验证待步骤 3 CI）
- [x] 2. `build(compose): add pull and build compose files with watchtower`：两份 compose（静态复核与 npm test 9/9 + smoke 120/120；Compose config 实测待步骤 3 CI）
- [x] 3. `ci(docker): add container smoke and publication checks`：`scripts/ci-docker-smoke.sh` + `ci.yml` 的 `docker-smoke`（合法测试邮箱、真实 API 落盘、PID 1 UID/目录属主、镜像白名单与两份 Compose；首轮 Actions 发现 dockerignore 误放宽脚本目录，已收紧白名单并等待重验）
- [x] 4. `ci(docker): add container smoke and publication checks`：`image`、`release` 作业、`concurrency`（自动 latest 禁用；Release 显式仓库；发布后 workflow token 只读检查仓库与包 public、匿名拉取、digest/tag/双架构/包体并写 summary；main 验证见步骤 8，预发布链路由 C7 验证）
- [x] 5. `docs(deploy): add nginx example and deployment guide`：`nginx.conf`、`docs/deploy.md`、`.env.example` 段落（默认公开 GHCR 镜像免登录；自选私有镜像登录为可选路径；包含源码构建、自动更新/回滚、数据备份与管理员 stop → run --rm --no-deps → up -d、Nginx 单端口反代）
- [x] 6. 推送分支（含 `origin/main` 合并与 2026-12-04 审查修复），`gh run watch` 直到结束；`test`、`docker-smoke` success，`image`/`release` skipped
- [x] 7. 回报 `DONE tw-deploy-cicd: <commits> | tests: pass | ci: <url> | notes: 合并到 main 后需确认 image 作业与 GHCR 标签`
- [x] 8. PR #6 已 no-ff 合入 `main@05441d7`；`gh run view 47355249144` 确认 completed success，`test`、`docker-smoke`、`image` 均 success，`release` 按 main push 跳过。发布检查验证 public、匿名拉取、预期标签与双架构。

## 审查修复（2026-12-04）

- [x] `.env.example` 的 `APP_VERSION` 保持注释：compose `env_file` 会把空值注入并覆盖镜像内置版本；冒烟用模板路径断言（模板 → 无 `APP_VERSION`，显式值 → 可覆盖），发布后体检断言镜像内 `APP_VERSION` 非空。
- [x] `type=sha` 仅默认分支生成（`enable={{is_default_branch}}`），版本 tag 不再改写用于回滚的 `sha-` 标签；`flavor: latest=false` 保留，`latest` 只由 `is_default_branch` 显式生成。
- [x] `release` 作业无 checkout，`gh release view/create` 均显式 `GH_REPO: ${{ github.repository }}` 与 `--repo`。
- [x] 按用户 2026-12-04 更正，仓库与 GHCR 包均 public；`image` 体检只读断言两者 public 并验证匿名拉取。原私有约束是规划者假设，已作废。
- [x] 镜像清单/包体检仅在发布后只读运行，不执行任何可见性修改。
- [x] 发布后体检的版本断言改为严格等于 `steps.version.outputs.app_version`，经 `EXPECTED_APP_VERSION` env 传入 `docker run`（不覆盖镜像内 `APP_VERSION`），兼容 `main-<sha7>`、正式版与预发布（如 `1.0.0-rc.1`）；summary 输出非敏感版本结论。

## 验证命令

```bash
bash scripts/ci-docker-smoke.sh          # 需要 Docker
docker compose -f docker-compose.yaml config -q
docker compose -f docker-compose.yaml -f docker-compose.build.yaml config -q
gh run list --branch feat/tw-deploy-cicd --limit 3
gh run view <id> --json jobs --jq '.jobs[] | "\(.name): \(.conclusion)"'
git log --format=%B main..HEAD | grep -iE "co-authored-by|signed-off-by|generated with" && echo BAD || echo OK
```

## 会话接续记录

- 2026-12-02：上个会话 `UND_ERR_SOCKET`，按父 §3 轮换至新会话（tw-pi-4；newapi/gpt-6.1-sol；max）。复核 `git log main..HEAD` 为空，8 项未提交改动保留；从步骤 1 开始自查、测试、分步提交并推送。
- 新会话已激活任务；`TRELLIS_CONTEXT_ID` 使用当前 `PI_SESSION_ID`。本机无 Docker，容器构建、setpriv、Compose 与数据权限由 Actions 实测，不以静态检查替代容器验收。
- 白名单暂保留 `scripts/ci-backend.sh` 以确保 C2 合并前 `COPY scripts/` 非空；不创建占位 grant-admin.js。C2 提供真实脚本后会自动纳入镜像。
- 早期规划曾要求发布后断言仓库/包 private；该条由规划者自行加入，已按用户 2026-12-04 更正作废。当前用 workflow token 只读核对仓库/包 public、匿名拉取、预期标签及双架构，并写入非敏感 summary。管理员救援文档必须先 stop，再 run --rm --no-deps，最后 up -d。

- 2026-12-02 再次接续：上一会话 `UND_ERR_SOCKET` 后轮换至 session `01a23529-a195-7689-9dd3-e3a0cfcb1bcc`；模型环境为 `newapi/gpt-6.1-sol` / `max`。cwd/分支均正确；Git 顶层路径为临时目录下同一独占 worktree 的真实路径，非主工作树。保留 6 项在制改动；`main..HEAD` 已有 `68511cc`、`a79d450`，从步骤 3 继续。已存在 PR #4，不重复创建。

- 2026-12-02 推送 `630eee2` 后 Actions run `46817940678`：test success，docker-smoke 因 `/app/scripts` 白名单错误失败；CI 日志证明 `.dockerignore` 中 `!scripts/` 放行整个目录，额外的 `smoke.js` 被带入镜像。已补 `scripts/**` 再逐文件放行后端 CI 与未来的 grant-admin；本地 npm test 9/9 + smoke 120/120、bash 语法、workflow YAML 与 diff 检查通过。修复单独提交并重推，重跑 CI。

- 2026-12-02 推送 `630eee2` 后 Actions run `46817940678`：test success，docker-smoke 因 `/app/scripts` 白名单错误失败；CI 日志证明 `.dockerignore` 中 `!scripts/` 放行整个目录，额外的 `smoke.js` 被带入镜像。已补 `scripts/**` 再逐文件放行后端 CI 与未来的 grant-admin；本地 npm test 9/9 + smoke 120/120、bash 语法、workflow YAML 与 diff 检查通过。修复提交 `811ed8b` 推送后 run `46819845506` 的 `test` / `docker-smoke` success，`image` / `release` skipped。
- 同步完成部署说明、Nginx 示例与 `.env.example` C6 段落；当时文档按规划者假设写为私有 GHCR，现已更正为默认公开镜像免登录，自选私有镜像仅为可选覆盖。源码构建、watchtower 停启与 SHA 回滚、数据备份、管理员安全恢复保持有效。发布后 GHCR API 在镜像发布前返回 404 属预期；workflow 仅在 main/tag image 已推送后检查，并以 workflow token 只读查询。
- `cf00c43` 文档与 spec 提交完成，`npm test` 9/9 + smoke 120/120、文档安全顺序、YAML parse、shell syntax、diff 检查均通过；推送返回 `Empty reply from server`，之后只读 `git ls-remote` 确认远端仍停在 `811ed8b`，故 `cf00c43` 确认尚未推送。遵循轮换要求不再重试；步骤 6/7 保持未完成。最新已确认 CI 为 run `46819845506`（commit `811ed8b`）success，PR #4 尚待最终提交 CI。

- 2026-12-04 接续（模型按用户最新指令为 `newapi/deepseek-v4.1-flash` / max）：`git merge --no-ff origin/main` 吸收父 design 离线管理员契约、静态托管 spec 与 main 侧 journal；先 stash 两侧在制日志、合并后 pop，`journal-1.md` 自动合并成功，无冲突标记。审查修复提交 `0f70b95`：`.env.example` `APP_VERSION` 注释化 + 冒烟模板断言、`type=sha` 仅 main、发布体检当时改为仓库 public / GHCR private 且断言镜像内 `APP_VERSION` 非空。此处 private 是已作废的规划假设；后续 PR #6 已改为 public。`npm test` 9/9 + smoke 120/120、`bash -n`、YAML 解析通过。

- 2026-12-04 接续（`newapi/deepseek-v4.1-flash` / max，按用户最新指令四 Pi 统一）：核对 `main..HEAD` 与 `git ls-remote`，`cf00c43`/`0f70b95`/`5bf1ca4` 已在远端（`5bf1ca4` 轮次因新推送取消）。复审发现发布后体检的 `APP_VERSION` 正则拒绝 `1.0.0-rc.1`（C7 必验会失败），改为严格等于 `steps.version.outputs.app_version`：期望值经 `EXPECTED_APP_VERSION` env 传入 `docker run`，不覆盖镜像内 `APP_VERSION`，同时兼容 `main-<sha7>`、正式版与预发布；冒烟脚本健康版本断言同样改为参数传入。提交 `bd82e60`，`npm test` 9/9 + smoke 120/120、`bash -n`、YAML 解析通过。
- `bd82e60` 推送后 PR #4 run `47206955542`（push run `47206945832`）：`test`、`docker-smoke` success，`image`/`release` skipped；容器内 PID 1 非 root、`/app/data` 与 `db.json` 属主、HEALTHCHECK、静态/API 路由、两份 Compose 与模板 `APP_VERSION` 断言均实测通过。
- 随后 `git merge --no-ff origin/main`（`e21950b` 网关会话契约）无冲突，父契约保持 main 侧内容；已更新子 prd/implement 验收勾选，剩余仅「合并到 main 后的 image 作业与 GHCR 标签」由主 agent 发布后只读验收。

## 回滚点

- 新增文件为主；`ci.yml` 改动可单独 revert。镜像问题时固定旧 `sha-` 标签。

## 可见性后续分支 `fix/tw-ghcr-visibility`（2026-12-04，tw-pi-4）

历史背景：C6 已合并 `main`（`38d81b0`）并成功推送镜像，但 `main` run `47215879871` / `47216660376` 的 `image` 发布体检失败于 `Expected GHCR package visibility=private, got: public`。该断言源于规划者的私有假设。用户于 2026-12-04 明确更正：源码与 GHCR 包均公开，保留现有地址；原「等待用户选择」事项已答复。PR #6 已 no-ff 合入 `05441d7`，未修改包或仓库的现有可见性、权限或密钥。

- [x] `ci(docker)` 发布体检在「公开镜像」方案下严格要求包可见性**恰为 `public`**：`private`、未知值与空值均直接失败，CI 不做任何可见性修改；命令行保留空 `DOCKER_CONFIG` 的匿名 `docker pull` / `docker manifest inspect` 免登录验证，summary 固定输出 public 与匿名拉取结论。
- [x] `build(compose)` 默认 `docker-compose.yaml` 的 watchtower 只挂 `docker.sock`，公开镜像开箱可用（不再强挂不存在的 `config.json`）；新增可选 `docker-compose.private.yaml` 提供凭据挂载与 `DOCKER_CONFIG_DIR` 用法；`.env.example` 同步；冒烟断言默认 compose 不含 `config.json`、私有 override 含之。
- [x] `docs(deploy)` 公开与私有路径改用**各自完整的显式命令**：公开 `docker compose -f docker-compose.yaml pull` / `up -d`，私有逐条补 `-f docker-compose.private.yaml`；不再使用 shell 变量或 `COMPOSE_FILE`（后者遇显式 `-f` 会被忽略，容易误导），`.env.example` 与覆盖文件注释保持一致。
- [x] `docs(spec)` `container-deployment` 契约同步：`DOCKER_CONFIG_DIR` 可选、发布体检严格 public、冒烟断言与私有 override 用法。
- [x] 每步 `npm test`（9/9 + smoke 120/120）、`bash -n scripts/ci-docker-smoke.sh`、YAML 结构校验通过。
- [x] **可见性事项已答复**：保留当前 public 镜像，不建新私有包；原私有约束是规划假设而非用户要求。PR #6 按正常审查与合并流程合入 `05441d7`。
- [x] 合并后 CI `47355249144` completed success，`image` 在公开包前提下通过匿名拉取、同 digest 标签、双架构和包体断言；源码仓库与 GHCR 包均 public。改变可见性、新增协作者或 Deploy Key 前须先征得用户同意。

## 2026-12-05 最终集成收尾证据

- C1–C7及公开镜像修复全部合入；C7 PR #8 head e7b0f32，push47512114399/PR47512118430双绿后no-ff合入main d15b7ef。
- 合后npm test167/167 + smoke120/120，main run47512659210 completed success（test/docker-smoke/image），无产品范围外改动。
- v1.0.0-rc.1 run47513327601：test/docker-smoke/image/release全部success；GitHub Release非draft、prerelease=true。
- 匿名GHCR核实latest/main/sha-d15b7ef同digest 22b2af3ecfe48bc2fb72f53cc385131aebeb5d7d0c6f58b98411f6f630b28a40；1.0.0-rc.1为9ff03efcca95cc1f5e76445538cced687ed1ed02a007757d6382966b14d6a4a4。两者均含amd64/arm64；rc发布未移动main/latest/sha标签。
- 本地和远端仅main，worktree仅主树，open PR为空；回收使用git worktree move，文件保存在Temp/ARecyclerBin。仓库public；GHCR public由CI只读检查与匿名拉取证明。
- 容器按C7 PRD无Docker替代验收：CI真实构建/启动/健康/UID/持久目录/Compose校验与匿名镜像拉取通过；本机未运行Compose或Watchtower --run-once。
- API21组、浏览器24张、C4 88+17与C5 68+29验收通过，独立审查通过；README/spec已更新。真实IdP参数在实际部署时由用户配置，mock IdP验收已完成。
- 全历史Conventional Commits，署名尾注0；main从未force-push。归档记录提交后继续gh run watch，最终SHA/run以主面板最后验收回报为准。
