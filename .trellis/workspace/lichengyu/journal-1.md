# Journal - lichengyu (Part 1)

> AI development session journal
> Started: 2026-12-01

---

## 2026-12-02 — Tripwise 平台执行启动

- 主 agent 模型配置与面板均核实 gpt-6-astra xhigh；阅读父任务规划，激活 C1。
- 起点 master@76e8744；无远端；保留现有 AI WIP、参考 demo、本地工具状态。
- C1 冒烟遇到系统 ENOBUFS，独立 TCP 动态端口监听复现；Weixin PID 54540 占 29,998 个连接。已在本面板请求用户批准关闭微信，未擅自终止。
- 下一步：释放套接字资源后重跑 smoke，按 C1 顺序逐步提交，然后创建私有 GitHub 仓库并验证 CI。


### C1 验证与私有远端

- 端口复测恢复，未执行关闭微信动作。AI smoke 120/120，导入 18 文件，静态集成 9/9。
- 私有远端已创建、默认 main；C1 走 feat/tw-repo-bootstrap / PR #1，遵守新增 PR 门。
- 无头 Edge 检查首页/管理页/分享页：无 JS/CSP 错误，图片加载通过。原始 share.js 的三处转义缺失已独立修复。
- 主要提交：113a40a、983f57a、2a2b746、2cd4394、577f35c、cff30d0。分支 CI 46797176548 success。


## 2026-12-04 — C4 审查修复会话轮换

- 接续前一会话 `UND_ERR_SOCKET`；确认当前 cwd 是独占 worktree `E:/MyNewProjects/ServerProjects/tripwise-wt/tw-web-frontend`，分支 `feat/tw-web-frontend`，起始工作区干净且与 origin feature 同步。模型已核对为 `newapi/gpt-6.1-sol`，thinking max。
- 执行 task start；复读 C4 task、父任务契约、AGENTS、web 前端 spec 与静态托管 spec。合并 `origin/main` 上父契约提交 `b36caf0`，冲突无，仍未改 C5 管理端。
- 接续范围：P1 防 refresh 竞态恢复/覆盖会话；P2 `WEB_API_ORIGINS` 安全校验并用于 HTML CSP；测试覆盖实际延迟 refresh 与 Edge 跨源策略；更新 web 文档、验收和检查单。
- 初始 commit 清单 `main..HEAD` 全部已在远端，无未推送；待按可验证小步运行测试、提交并推送。

## 2026-12-04 — C4 迟到 401 登出缺陷修复（第三会话轮换）

- 接续说明：上一会话因 `UND_ERR_SOCKET` 中断；本会话在新会话中继续，沿用 worktree `../tripwise-wt/tw-web-frontend`、分支 `feat/tw-web-frontend`、模型 `newapi/gpt-6.1-sol` max。
- 起点 `26b187d`，工作区仅两个未跟踪的旧浏览器脚本；核对 PR #3 head 与远端一致。
- 缺陷：`64e8a1f` 的 `refreshOnce` 用 `isCurrentSession`（会话对象同一性）判定，同身份已轮换令牌时拒绝刷新，迟到 401 落到 `lostAuth` → `session_expired`、会话清空、存储删除。
- 修复（`943edb5`）：同身份复用当前令牌重试一次；`sameIdentity` 增加登录代数校验，重登他人账号仍 `session_changed` 且不重放；删除只增不读的 `tokenGeneration`；新增只读 `TW.sessionToken()`。旧代码复现红、新代码 19/19。
- 复验：`npm test` 43/43；`c4-acceptance-20261204.js` 88/88；新增 `c4-token-rotation-browser.js` 17/17。旧 `c4-browser-check.js` 端点过期，移入 Temp 不入库。
- 提交：`943edb5`、`c4bfe74`（docs）、`018828a`（验收记录）。

## Session 1: Complete C1 and prepare parallel delivery
<!-- trellis-session: v=2 fp=71ab5e0a0a28b819 -->

**Date**: 2026-12-02
**Task**: Complete C1 and prepare parallel delivery
**Branch**: `main`

### Summary

Private repository main established; PR 1 merged; 9 integration tests and 120 smoke assertions passed; main CI 46799791713 success

### Git Commits

| Hash | Message |
|------|---------|
| `848812d` | chore(merge): merge feat/tw-repo-bootstrap into main |

### Status

[OK] **Completed**

## 2026-12-02 — C6 tw-pi-4 会话轮换与接续

- 上个 pi 会话出现 `UND_ERR_SOCKET`，主 agent 按父 implement.md §3 轮换；本会话模型 newapi/gpt-6.1-sol、thinking max，已核实 cwd 为独占 tw-deploy-cicd 工作树、分支 feat/tw-deploy-cicd。
- `git log --oneline main..HEAD` 无提交；保留任务状态与 7 个新增部署文件，未回滚任何改动。已读父/子规划、jsonl 引用 spec 与 cnb2api-panel 只读参考，激活 C6，从步骤 1 继续。
- 本机无 Docker：本地 npm test 与 shell/工作流静态校验，容器/setpriv/Compose 权限实测交 GitHub Actions；发布后 workflow token 提供 private、标签与架构证明。
- 自查待修：docker exec id 不是应用进程身份；冒烟应检查实际 PID 1 UID、db.json 属主及镜像白名单。grant-admin 恢复须 stop → run --rm --no-deps → up -d，避免 JSON 数据文件并发写入。

### C6 第二次断流轮换与 CI 接续

- 上一会话 `UND_ERR_SOCKET` 后由主 agent 重派；当前 session `01a23529-a195-7689-9dd3-e3a0cfcb1bcc`，已核实 `newapi/gpt-6.1-sol`、`max`，cwd 为独占工作树、分支 `feat/tw-deploy-cicd`。Git 顶层解析到临时目录下同一 worktree，未在主工作树写入。
- `main..HEAD` 已有 `68511cc`（Docker）和 `a79d450`（Compose）；保留 6 项有效在制变更，重读父子规划、jsonl 引用 spec、只读参考文件并以 `PI_SESSION_ID` 激活 C6；现有 PR #4 继续使用。
- 冒烟账号改为 `ci-smoke@example.test`；Release `view/create` 显式 repo；metadata 禁用自动 latest。发布后 workflow token 只读核对 repo/GHCR 私有、同一 digest 的预期 tags、amd64+arm64 和实际镜像包体白名单，summary 只输出非敏感结论。
- 本地 `npm test` 9/9、smoke 120/120；Git Bash 语法与 workflow YAML 解析通过。无 Docker，不把静态检查当容器实测；本次提交后由 push/PR CI 验证容器与 Compose。
### 并行开发启动

四个 Pi 新会话均核实 gpt-6.1-sol/max，已派发 C2/C3/C4/C6；各 1 次派发、0 次重试。四个 worktree 的实体目录位于 Temp，指定 ../tripwise-wt 路径用目录联接保持兼容。后续审查顺序 C6/C2→C3→C4→C5。
- 已提交并推送 `630eee2` CI；run `46817940678` 暴露 dockerignore 放行整个 scripts 目录，独立修复 `811ed8b` 后 run `46819845506` completed success：test/docker-smoke success，image/release skipped。镜像/setpriv/真实 PID 1 非 root、数据目录与 db 属主、HEALTHCHECK、静态/API 路由、两份 Compose 均通过。
- `cf00c43` 已提交部署文档、Nginx、独立追加 `.env.example` 和容器 spec，提交前 npm test 9/9 + smoke 120/120、YAML/bash/diff 与文档安全顺序检查通过。推送时连接中断 `Empty reply from server`；只读 ls-remote 确认远端仍为 `811ed8b`，不再重试，按用户硬规则回报 BLOCKED 并等主 agent 新会话重派。
- 当前本地 HEAD `cf00c43`，未推送；进度保存于子 implement.md 与本 journal（两文件未提交）。PR #4 已存在，最后查询对 main 为 CONFLICTING（main 仅前进父契约与共享 journal），尚未同步 main；新会话先读最新父 design（离线管理员救援契约）、保留两侧日志，再推自己分支并追最终提交 push/PR CI。不改 main、不合其他 feature、不归档 C6；main/tag 私有 GHCR 双架构/标签/包体验证仍由主 agent 合并后完成。
- 2026-12-04 C6 接续（用户最新指令统一 Pi 模型 `newapi/deepseek-v4.1-flash` / max）：`git merge --no-ff origin/main` 吸收父 design 离线管理员契约与静态托管 spec；两侧在制日志 stash→pop 后 `journal-1.md` 自动合并成功。审查修复 `0f70b95`：`.env.example` `APP_VERSION` 改为注释（compose `env_file` 空值会覆盖镜像版本）+ 冒烟模板断言、`type=sha` 仅 main 生成、发布体检改断言仓库 public / GHCR 包 private 且镜像内 `APP_VERSION` 非空。npm test 9/9 + smoke 120/120、`bash -n`、YAML 解析通过；随后推送并追最新 push/PR CI。

## 2026-12-04 — C6 版本断言修复与 PR CI 收尾（tw-pi-4，deepseek-v4.1-flash / max）

- 续接核对：`main..HEAD` 与 `git ls-remote` 显示 `cf00c43`、`0f70b95`、`5bf1ca4` 均已推送；`5bf1ca4` 触发的 run 被本次推送取消。
- 复审修复 `bd82e60 fix(ci): assert published image version exactly`：发布后体检原正则拒绝 `1.0.0-rc.1`（C7 必验会失败）。改为严格等于 `steps.version.outputs.app_version`，期望值经 `EXPECTED_APP_VERSION` env 传入 `docker run`，不覆盖镜像内 `APP_VERSION`；同时兼容 `main-<sha7>`、正式版与预发布，summary 追加非敏感版本行。冒烟脚本健康版本断言同样改为参数传入。
- PR #4 run `47206955542`（push run `47206945832`）`test`、`docker-smoke` success，`image`/`release` skipped；容器 PID 1 非 root、数据目录与 `db.json` 属主、HEALTHCHECK、静态/API 路由、两份 Compose 与模板 `APP_VERSION` 断言均实测通过。
- `git merge --no-ff origin/main`（`e21950b` 网关会话契约）无冲突，父 design/implement 保持 main 内容；子 prd/implement 勾选全部已满足项，仅留「main 合并后 image 作业与 GHCR 标签」给主 agent 发布后只读验收。

## 2026-12-04 — C4 接续（tw-pi-3，deepseek-v4.1-flash / max）

---

## 2026-12-02 — Tripwise 平台执行启动

- 主 agent 模型配置与面板均核实 gpt-6-astra xhigh；阅读父任务规划，激活 C1。
- 起点 master@76e8744；无远端；保留现有 AI WIP、参考 demo、本地工具状态。
- C1 冒烟遇到系统 ENOBUFS，独立 TCP 动态端口监听复现；Weixin PID 54540 占 29,998 个连接。已在本面板请求用户批准关闭微信，未擅自终止。
- 下一步：释放套接字资源后重跑 smoke，按 C1 顺序逐步提交，然后创建私有 GitHub 仓库并验证 CI。


### C1 验证与私有远端

- 端口复测恢复，未执行关闭微信动作。AI smoke 120/120，导入 18 文件，静态集成 9/9。
- 私有远端已创建、默认 main；C1 走 feat/tw-repo-bootstrap / PR #1，遵守新增 PR 门。
- 无头 Edge 检查首页/管理页/分享页：无 JS/CSP 错误，图片加载通过。原始 share.js 的三处转义缺失已独立修复。
- 主要提交：113a40a、983f57a、2a2b746、2cd4394、577f35c、cff30d0。分支 CI 46797176548 success。


## Session 1: Complete C1 and prepare parallel delivery
<!-- trellis-session: v=2 fp=71ab5e0a0a28b819 -->

**Date**: 2026-12-02
**Task**: Complete C1 and prepare parallel delivery
**Branch**: `main`

### Summary

Private repository main established; PR 1 merged; 9 integration tests and 120 smoke assertions passed; main CI 46799791713 success

### Git Commits

| Hash | Message |
|------|---------|
| `848812d` | chore(merge): merge feat/tw-repo-bootstrap into main |

### Status

[OK] **Completed**

## 2026-12-02 — C6 tw-pi-4 会话轮换与接续

- 上个 pi 会话出现 `UND_ERR_SOCKET`，主 agent 按父 implement.md §3 轮换；本会话模型 newapi/gpt-6.1-sol、thinking max，已核实 cwd 为独占 tw-deploy-cicd 工作树、分支 feat/tw-deploy-cicd。
- `git log --oneline main..HEAD` 无提交；保留任务状态与 7 个新增部署文件，未回滚任何改动。已读父/子规划、jsonl 引用 spec 与 cnb2api-panel 只读参考，激活 C6，从步骤 1 继续。
- 本机无 Docker：本地 npm test 与 shell/工作流静态校验，容器/setpriv/Compose 权限实测交 GitHub Actions；发布后 workflow token 提供 private、标签与架构证明。
- 自查待修：docker exec id 不是应用进程身份；冒烟应检查实际 PID 1 UID、db.json 属主及镜像白名单。grant-admin 恢复须 stop → run --rm --no-deps → up -d，避免 JSON 数据文件并发写入。

### C6 第二次断流轮换与 CI 接续

- 上一会话 `UND_ERR_SOCKET` 后由主 agent 重派；当前 session `01a23529-a195-7689-9dd3-e3a0cfcb1bcc`，已核实 `newapi/gpt-6.1-sol`、`max`，cwd 为独占工作树、分支 `feat/tw-deploy-cicd`。Git 顶层解析到临时目录下同一 worktree，未在主工作树写入。
- `main..HEAD` 已有 `68511cc`（Docker）和 `a79d450`（Compose）；保留 6 项有效在制变更，重读父子规划、jsonl 引用 spec、只读参考文件并以 `PI_SESSION_ID` 激活 C6；现有 PR #4 继续使用。
- 冒烟账号改为 `ci-smoke@example.test`；Release `view/create` 显式 repo；metadata 禁用自动 latest。发布后 workflow token 只读核对 repo/GHCR 私有、同一 digest 的预期 tags、amd64+arm64 和实际镜像包体白名单，summary 只输出非敏感结论。
- 本地 `npm test` 9/9、smoke 120/120；Git Bash 语法与 workflow YAML 解析通过。无 Docker，不把静态检查当容器实测；本次提交后由 push/PR CI 验证容器与 Compose。
### 并行开发启动

四个 Pi 新会话均核实 gpt-6.1-sol/max，已派发 C2/C3/C4/C6；各 1 次派发、0 次重试。四个 worktree 的实体目录位于 Temp，指定 ../tripwise-wt 路径用目录联接保持兼容。后续审查顺序 C6/C2→C3→C4→C5。
- 已提交并推送 `630eee2` CI；run `46817940678` 暴露 dockerignore 放行整个 scripts 目录，独立修复 `811ed8b` 后 run `46819845506` completed success：test/docker-smoke success，image/release skipped。镜像/setpriv/真实 PID 1 非 root、数据目录与 db 属主、HEALTHCHECK、静态/API 路由、两份 Compose 均通过。
- `cf00c43` 已提交部署文档、Nginx、独立追加 `.env.example` 和容器 spec，提交前 npm test 9/9 + smoke 120/120、YAML/bash/diff 与文档安全顺序检查通过。推送时连接中断 `Empty reply from server`；只读 ls-remote 确认远端仍为 `811ed8b`，不再重试，按用户硬规则回报 BLOCKED 并等主 agent 新会话重派。
- 当前本地 HEAD `cf00c43`，未推送；进度保存于子 implement.md 与本 journal（两文件未提交）。PR #4 已存在，最后查询对 main 为 CONFLICTING（main 仅前进父契约与共享 journal），尚未同步 main；新会话先读最新父 design（离线管理员救援契约）、保留两侧日志，再推自己分支并追最终提交 push/PR CI。不改 main、不合其他 feature、不归档 C6；main/tag 私有 GHCR 双架构/标签/包体验证仍由主 agent 合并后完成。
- 2026-12-04 C6 接续（用户最新指令统一 Pi 模型 `newapi/deepseek-v4.1-flash` / max）：`git merge --no-ff origin/main` 吸收父 design 离线管理员契约与静态托管 spec；两侧在制日志 stash→pop 后 `journal-1.md` 自动合并成功。审查修复 `0f70b95`：`.env.example` `APP_VERSION` 改为注释（compose `env_file` 空值会覆盖镜像版本）+ 冒烟模板断言、`type=sha` 仅 main 生成、发布体检改断言仓库 public / GHCR 包 private 且镜像内 `APP_VERSION` 非空。npm test 9/9 + smoke 120/120、`bash -n`、YAML 解析通过；随后推送并追最新 push/PR CI。

## 2026-12-04 — C6 版本断言修复与 PR CI 收尾（tw-pi-4，deepseek-v4.1-flash / max）

- 续接核对：`main..HEAD` 与 `git ls-remote` 显示 `cf00c43`、`0f70b95`、`5bf1ca4` 均已推送；`5bf1ca4` 触发的 run 被本次推送取消。
- 复审修复 `bd82e60 fix(ci): assert published image version exactly`：发布后体检原正则拒绝 `1.0.0-rc.1`（C7 必验会失败）。改为严格等于 `steps.version.outputs.app_version`，期望值经 `EXPECTED_APP_VERSION` env 传入 `docker run`，不覆盖镜像内 `APP_VERSION`；同时兼容 `main-<sha7>`、正式版与预发布，summary 追加非敏感版本行。冒烟脚本健康版本断言同样改为参数传入。
- PR #4 run `47206955542`（push run `47206945832`）`test`、`docker-smoke` success，`image`/`release` skipped；容器 PID 1 非 root、数据目录与 `db.json` 属主、HEALTHCHECK、静态/API 路由、两份 Compose 与模板 `APP_VERSION` 断言均实测通过。
- `git merge --no-ff origin/main`（`e21950b` 网关会话契约）无冲突，父 design/implement 保持 main 内容；子 prd/implement 勾选全部已满足项，仅留「main 合并后 image 作业与 GHCR 标签」给主 agent 发布后只读验收。

## 2026-12-04 — C2 网关孤儿身份修复（tw-pi-1，newapi/deepseek-v4.1-flash / max）

- 接续：上个会话 UND_ERR_SOCKET 后轮换。核实 cwd 为独占 tw-backend-platform 工作树、分支 feat/tw-backend-platform，保留旧会话 4 个未提交有效文件（src/auth.js、src/db.js、src/routes/auth.js、test/auth-gateway-sessions.test.js），未回滚任何改动。
- 起点 HEAD 3f6e317；本地 npm test 44/45，唯一失败为「未映射旧网关用户」用例。根因不是业务缺陷而是测试自带缺陷：该用例的 mock introspectOverride 整体接管自省后不再放行 ADMIN_TOKEN，管理员 DELETE 自己就被 401 挡住，后续断言失去意义。
- 修复 2276a65 `fix(auth): reject gateway tokens of deleted local users`：authenticate 与 /api/introspect 对「曾映射、用户已删」的网关令牌统一拒绝（gatewayIdentityOrphaned）；deleteUser 保留登记行置 revoked 并写入 gatewayTombstones；登记行新增 gatewaySub；测试补真实 HTTP 回归（/api/me、/api/trips 读写、/api/favorites、refresh 全 401）。
- 反证：摘掉孤儿判断后新 2 例失败，恢复后 11/11；全量 npm test 45/45，node --check 与 git diff --check 干净。
- 固定 150ms settle() 已删除，8 处调用全部改为按期望状态 waitForPersisted（5s 有界轮询），停服前沿用 waitForRecordedSessions。
- 推送遇 schannel TLS 握手失败，只读 ls-remote 确认远端仍 3f6e317 后单次重试成功 3f6e317..2276a65。
- CI（同 HEAD 2276a65）：PR #2 run 47245477742 completed success（test 21s、docker-smoke 18s，image/release 按设计仅 main）；push run 47245471693 长时间 queued，平台排队非代码问题，未循环轮询。
- 余项（范围外，报主 agent）：test/auth-platform.test.js 用 users[0] 断言 lastLoginAt，首次失败即此例 flaky，未改。
- 上一会话 UND_ERR_SOCKET 断流后按父 implement §3 轮换；核实模型 
ewapi/deepseek-v4.1-flash、thinking max，cwd 为本 worktree、分支 eat/tw-web-frontend，不切回 sol。
- 接续核对：本地 HEAD 已到 af4249，远端分支仍停在旧头 5732650（未推）；main..HEAD DAG 正确，未做任何历史改写、未 rebase。
- **发现主 agent 复核时未落盘的缺陷**：af4249 已给 efreshing entry 写入 uthGeneration 字段，但复用比较只比了 session/connection 代数与 sameIdentity，漏比 efreshing.authGeneration === expectedAuthGeneration。后果：旧 refresh 在飞时同账号重登，重登后的 401 仍会复用挂起 entry，	est/web-api.test.js 新增用例  refresh started before a re-login is not shared with the new session 直接挂死（此前 
pm test 卡住即此因）。
- 修复只补一行比较；
ode --check 通过，
pm test 44/44 + smoke 120/120 全绿；反向验证：临时移除该比较项时用例挂起（回归确实守住）。
- 保留的 5 项在制文档/验收脚本更新：implement.md 勾选（44/44、baf4249 三次回归修复、清理、merge 标题修正、docs 轮换说明）、docs/web.md 重登不复用旧 refresh、c4-token-rotation-browser.js 改用 TW.session() 并新增 relogin 用例、两份 c4-*-result.json 证据刷新。
- 收尾会话（接续 UND_ERR_SOCKET 后第 N 次轮换）：复核发现 af4249 只写了 uthGeneration 字段未比较，导致 relogin 回归挂起；补比较（ aad42c），并整合 5 项在制文档/验收（885595c）。
pm test 44/44 + smoke 120/120、
ode --check 通过。
- 推送受阻：远端 PR #3 分支停在重写前旧链 5732650，本地为合法重写链（merge 标题修正）。只读核对：旧头与本地 HEAD 相较仅 8 个文件差异、无远端独有文件与内容（新增均为本轮修复/证据），合并会把 30 个旧提交重复引入，故不走 merge。
- 收尾复验（HEAD 9f0a49）：
ode --check 三个脚本均通过；
pm test 44/44 + smoke 120/120，此前挂起问题已随  aad42c 消失。
- git push origin feat/tw-web-frontend 再次失败：
on-fast-forward（远端 33 提交不在本地、本地 40 不在远端）。属分支分叉而非连接中断，故不触发重试轮换；未 force-push、未 merge、未合 main。等主 agent 决定以 force-with-lease 或 merge 方式对齐远端 PR #3。
- 用户授权后执行 git push --force-with-lease（显式 lease 锁定旧头 5732650）：5732650...e0a406b (forced update) 成功，仅在 eat/tw-web-frontend，origin/main 仍  233bab 未动。
- 推送前遇一次 schannel SSL 握手失败，等 20s 后 ls-remote 恢复即继续，未无限重试。
- PR #3 head 已为 0a406b；CI run 47251682636（push run 47251674105）completed success：	est 12s、docker-smoke 26s success，image/elease skipped（符合 PR 触发预期）。

## 2026-12-04 — C2 删除后重建旧令牌复活修复（tw-pi-1，newapi/deepseek-v4.1-flash / max）

- 轮换续接：上个会话 UND_ERR_SOCKET 后按 §3 轮换。核实两处路径（ServerProjects 与 Temp）指向同一工作树，分支 feat/tw-backend-platform，仅 implement.md 有未提交改动（勾选 16），HEAD 3e44efe。
- 起点复核：359d1fb 之后 3e44efe `fix(auth): block recreated accounts from reviving old gateway tokens` 已落地删除→重建不再复活旧未登记 access/refresh 的守卫（墓碑带 userId+at、findGatewayTombstone、gatewayIdentityRecreated 接入 gatewayAccessAllowed/gatewayRefreshAllowed 与 refresh 路由）；新增真实 HTTP 回归 recreate 用例覆盖 delete→recreate→new login→new trip→旧 legacy access/refresh 全拒且读不到新行程、新会话与真正未映射 legacy 均正常。
- 本轮仅做限定复查（不重做已通过范围）：npm test 46/46 + smoke 120/120，HEAD 3e44efe CI（push run 47272705977、PR run 47272715467）均 success。
- 四项额外审查意见经实测确认已被现有代码满足，无需改动：
  1. 原 payload.sub 名下行程/收藏保留：ownerIds() 同时跨 user.id 与 gatewaySub，离线探针（probe-a-ownership.js）证明两侧行程/收藏互通、getTrip 跨 id 可取；deleteUser 级联按 ownerIds 清理，管理归属一致。
  2. gateway 模式本地 SSO 令牌登出不送上游：logout 仅对非本地解析令牌调 gatewayRevoke；已有测试 auth-gateway-compat.test.js:91 覆盖。
  3. FORCE_PASSWORD_LOGIN 不夺走持久登录方式：getEffectiveMethods 仅覆盖有效状态，持久 settings 不变；updateLoginMethods 恒调 assertNotLockout。
  4. grant-admin 须停服离线：scripts/grant-admin.js 明确警告先停服务，docs/deploy.md 同步要求。
- 探针脚本与临时目录仅置于 Temp/azurekiln-tripwise-server-tw-backend-platform-20261204，回收不删。
- 余项不变（范围外，报主 agent）：test/auth-platform.test.js 用 users[0] 断言 lastLoginAt 的 flaky 仍待 reviewer 具体证据。
