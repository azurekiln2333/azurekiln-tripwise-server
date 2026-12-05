# Tripwise Web 平台：前端 / 管理面板 / SSO / 部署 / CI 全链路（父任务）

> 规划者：Claude（只做规划，不写实现）。执行者：codex（主 agent，herdr `w7N:p3`）+ 4 个 pi 子 agent（`w7N:p2/p4/p5/p6`）。
> 本文件是需求源头；技术方案见 `design.md`，执行与调度见 `implement.md`，各交付物见子任务。

## 用户原始需求（逐条，不得遗漏）

1. 参考前端 demo `588c64fc-8f93-4716-8424-06af8aec45ea/`（index.html / admin.html / share.html + assets），把**前后端连起来**，**前端做好**。
2. **管理面板做好**（接真实后端，不再是浏览器本地演示）。
3. **SSO 登录做好**；启用 SSO 后，管理面板可以**关闭站内账号登录、注册、华为账号登录等按钮，只保留 SSO 登录按钮**（且服务端同步拒绝被关闭的方式）。
4. 部署方式**对齐 `D:\My2KProjects\cnb2api-panel`**：容器 + **watchtower** 自动拉取镜像、自动更新。
5. **CI/CD 做好**，支持**直接拉取镜像**；提供**两份 docker compose**：一份本地构建（build），一份直接拉取镜像（pull）。
6. 部署后**前后端同一个端口**访问（不再需要单独前端服务）。
7. **每次修改都 git commit**，使用标准化（Conventional Commits）提交信息，**不带任何署名**（禁止 `Co-Authored-By`、`Signed-off-by`、"Generated with" 等尾注）。
8. 主 agent 收尾时**检查所有分支**：是否已完全合并进 `main`，合并后删除分支；最终**只剩一个 `main` 分支**，并通过 `gh` 获取 CI 状态，确保 **CI/CD 全绿**。该规则已写入 `AGENTS.md` 项目规则。
9. 主 agent 确认自己运行在 **gpt-6-astra**，推理强度 **ultra 或 xhigh**。
10. 主 agent 把同工作区 pi 子 agent 切到 **gpt-6.1-sol** 模型。
11. 检测到**断流 / 429 / 断开 / 单会话满 100 轮**时，开新会话、重新派发任务。
12. 评估“能不能做完”——规划者结论：可以完成，风险点见下文。

## 范围

- 在本仓库新增 `web/`（用户端 + 管理端 + 分享页静态资源），由 Node 服务同端口托管。
- 后端：静态托管、角色/停用、管理 API、目的地入库与发布状态、登录方式开关与服务端强制、OIDC SSO。
- 部署：Dockerfile、`docker-compose.yaml`（拉取）、`docker-compose.build.yaml`（构建覆盖）、`.dockerignore`、`.env.example`、`nginx.conf` 示例。
- CI/CD：GitHub Actions（测试 + 容器冒烟 + GHCR 多架构镜像 + 标签发布）。
- 仓库：`azurekiln2333/azurekiln-tripwise-server`，默认分支 `main`；按用户 2026-12-04 明确指令改为公开。

## 非目标

- 不引入前端构建链（React/Vite 等）；保持参考 demo 的原生 HTML/CSS/JS，零构建。
- 不引入后端 npm 依赖（保持零依赖；Node 内置 `crypto` 足以实现 OIDC/JWKS）。
- 不改 Flutter / HarmonyOS 客户端；只保证现有 API 契约向后兼容，并新增客户端可读的 `/api/auth/config`。
- 不做真正的多租户 / 数据库迁移到 SQL。

## 子任务地图

| 子任务 | 交付物 | 依赖 | 建议执行者 |
|---|---|---|---|
| `12-02-tw-repo-bootstrap` (C1) | WIP 入库、忽略项、参考 demo 导入 `web/`、同端口静态托管、`npm test` + 最小 CI、`main`、GitHub 仓库 | 无（最先，串行） | codex 亲自做 |
| `12-02-tw-backend-platform` (C2) | 角色/停用、管理 API、目的地入库、登录方式开关、`/api/auth/config` | C1 | pi-1 (`w7N:p2`) |
| `12-02-tw-sso-oidc` (C3) | OIDC SSO + mock IdP 测试 | C1；与 C2 并行，合并顺序在 C2 之后 | pi-2 (`w7N:p4`) |
| `12-02-tw-web-frontend` (C4) | 用户端 web/ 接入 | C1；按 design 契约并行 | pi-3 (`w7N:p5`) |
| `12-02-tw-deploy-cicd` (C6) | Docker/compose/watchtower/Actions/GHCR | C1 | pi-4 (`w7N:p6`) |
| `12-02-tw-admin-panel` (C5) | 管理面板接真实 API | C2 契约（可先按契约开发），C4 的 web/ 目录 | pi-4 完成 C6 后接手，或最先空闲者 |
| `12-02-tw-final-integration` (C7) | 全量回归、清分支、CI 全绿 | 全部 | codex 亲自做 |

## 跨子任务验收标准（父任务完成条件）

容器验收按 C7 PRD 的无 Docker 替代路径完成：CI 构建并启动容器、核对 Compose/Watchtower 配置和匿名拉取；本机未执行 Compose 启动或 Watchtower `--run-once`。下列两项的勾选指该替代验收通过。

- [x] `docker compose -f docker-compose.yaml -f docker-compose.build.yaml up -d --build` 后，单端口（默认 8787）可访问：`/` 用户端、`/admin` 管理端、`/share` 分享页、`/api/health`。
- [x] `docker compose up -d`（仅拉取版）能从 `ghcr.io/azurekiln2333/azurekiln-tripwise-server:latest` 拉取并运行；watchtower 带 scope/label，`main` 新镜像发布后能自动更新。
- [x] 用户端用真实后端完成：注册/登录/刷新/登出、行程全量子资源 CRUD、收藏、目的地、统计、AI（未配置时优雅降级）、分享链接。
- [x] 管理端：管理员登录后可管理用户（新增/编辑/停用/重置密码/设角色/删除）、行程、目的地（发布/草稿）、接入设置、审计日志；非管理员被拒（403）。
- [x] SSO：配置 OIDC 后登录页出现 SSO 按钮，完整授权码 + PKCE 流程可登录；在管理端关闭“账号密码登录 / 注册 / 华为账号登录”后，登录页**只剩 SSO 按钮**，且对应 API 返回 403 `login_method_disabled`。
- [x] 防锁死：不能关闭全部登录方式；只有在 SSO 已启用且至少有一个可通过 SSO 登录的管理员时才能关闭账号密码登录。
- [x] `npm test` 全绿（单元 + 集成 + 冒烟），含 mock OIDC IdP 的自动化 SSO 流程测试。
- [x] GitHub Actions 在 `main` 最新提交上全部 `success`（`gh run list --branch main` 验证）。
- [x] `git branch -a` 仅剩 `main` 与 `origin/main`（及 `origin/HEAD`）；`git worktree list` 仅剩主工作树；无未合并分支、无打开的 PR。
- [x] 所有提交均为 Conventional Commits，且无任何署名尾注（`git log --format=%B | grep -iE "co-authored-by|signed-off-by|generated with"` 无输出）。

## 风险与需用户决策项

- **可见性（已答复）**：GitHub 仓库与现有 GHCR 镜像包均为 public，保留原镜像地址，默认匿名拉取、免 `docker login`。此前私有约束是规划者加入并误写为用户要求的假设，已于 2026-12-04 作废；不创建新的私有包。改变可见性、新增协作者或 Deploy Key 前须先征得用户同意。
- **真实 IdP**：自动化测试用 mock IdP 覆盖；真实 IdP（如 azurekiln-oauth2 / Keycloak / Casdoor）需要用户在管理面板填 issuer/client，并在 IdP 注册回调 `https://<域名>/api/auth/oidc/callback`。
- **移动端兼容**：关闭账号密码/华为登录后，现有 Flutter/HarmonyOS App 若未实现 SSO 将无法登录——这是用户明确想要的行为，但需在 README 标注；App 可读 `/api/auth/config` 决定显示哪些按钮。
- **gateway 模式**：配置了 `OAUTH2_TOKEN_URL` 时账号密码登录走网关；登录方式开关在 gateway 模式下同样生效。

## 2026-12-05 最终集成收尾证据

- C1–C7及公开镜像修复全部合入；C7 PR #8 head e7b0f32，push47512114399/PR47512118430双绿后no-ff合入main d15b7ef。
- 合后npm test167/167 + smoke120/120，main run47512659210 completed success（test/docker-smoke/image），无产品范围外改动。
- v1.0.0-rc.1 run47513327601：test/docker-smoke/image/release全部success；GitHub Release非draft、prerelease=true。
- 匿名GHCR核实latest/main/sha-d15b7ef同digest 22b2af3ecfe48bc2fb72f53cc385131aebeb5d7d0c6f58b98411f6f630b28a40；1.0.0-rc.1为9ff03efcca95cc1f5e76445538cced687ed1ed02a007757d6382966b14d6a4a4。两者均含amd64/arm64；rc发布未移动main/latest/sha标签。
- 本地和远端仅main，worktree仅主树，open PR为空；回收使用git worktree move，文件保存在Temp/ARecyclerBin。仓库public；GHCR public由CI只读检查与匿名拉取证明。
- 容器按C7 PRD无Docker替代验收：CI真实构建/启动/健康/UID/持久目录/Compose校验与匿名镜像拉取通过；本机未运行Compose或Watchtower --run-once。
- API21组、浏览器24张、C4 88+17与C5 68+29验收通过，独立审查通过；README/spec已更新。真实IdP参数在实际部署时由用户配置，mock IdP验收已完成。
- 全历史Conventional Commits，署名尾注0；main从未force-push。归档记录提交后继续gh run watch，最终SHA/run以主面板最后验收回报为准。
