# C7 总集成：合并收尾、只剩 main、CI 全绿

> 父任务：`../12-02-tripwise-web-platform/`（`prd.md` 跨子任务验收标准、`implement.md` §5 审查门、§6 收尾门）。执行者：codex（主 agent，`w7N:p3`）。前置：C1–C6 已按顺序合并进 `main`，且 C2–C6 的分支 / worktree 已在各自合并后删除。

## Goal

在 `main` 上对整套交付做一次完整回归与收口：用户端、管理端、SSO、部署与 CI/CD 全部可用；文档与 spec 与代码一致；仓库最终**只剩 `main` 一个分支**，GitHub Actions 在 `main` 最新提交上**全部 success**；然后归档全部 Trellis 任务并向用户汇报。

## Requirements

1. **分支**：C7 自身的文档 / spec 改动在 `feat/tw-final-integration`（worktree `../tripwise-wt/tw-final-integration`）上做，按父 design §11 合并后删除；回归中发现的缺陷也在这个分支上修（`fix(<scope>): ...`），不直接提交到 `main`。
2. **全量回归**（以 `main` 为准，记录到本任务 `research/regression.md`）：
   - `npm test` 全绿（单元 + 集成 + `scripts/smoke.js` + mock IdP 的 SSO 端到端测试）。
   - 手工 API 走查（脚本化，命令见 design §2）：注册 / 登录 / 刷新 / 登出；行程及子资源 CRUD、收藏、目的地、统计；AI 未配置时的降级响应；分享页可打开。
   - **只留 SSO 走查**：用 `test/helpers/mock-idp.js` 起一个 IdP → 管理员配置 SSO → SSO 管理员登录 → 关闭账号密码 / 注册 / 华为 → `/api/auth/config` 的 `methods` 只剩 `sso: true` → `POST /api/auth/login`、`/register`、`/huawei` 均为 403 `login_method_disabled` → 关闭 SSO 返回 409 `lockout_risk` → `FORCE_PASSWORD_LOGIN=1` 重启后账号密码可用（应急通道）。
   - 移动端兼容：`/api/destinations`、`/api/destinations/:id`、`/api/trips` 返回形状与 C1 之前一致（只允许新增字段）；`publicUser` 只新增 `role`。
   - 单端口：`/`、`/admin`、`/share`、`/assets/*`、`/api/health` 在同一端口返回正确类型。
   - 视觉：无头 Edge/Chrome 对 `/`（登录页、全部方式 / 只剩 SSO 两种状态）与 `/admin`（登录门、概览、设置）在 390px / 1280px、浅色 / 深色下截图，存 `research/screens/`；对照父 design §8 的视觉约束（小圆角、无阴影、无渐变、无 emoji）。
   - 容器（本机有 Docker 时）：`docker compose -f docker-compose.yaml -f docker-compose.build.yaml up -d --build`，端口 8787 同时提供前后端，`docker compose down`；拉取版免登录执行 `docker compose pull && docker compose up -d` 可运行，`docker compose run --rm watchtower --run-once` 匿名访问公开 GHCR 镜像。无 Docker 时以 CI 的 `docker-smoke`、匿名拉取验证与 GHCR 包版本查询代替，并在回报中写明。
3. **文档收口**：
   - `README.md` 重写为入口文档：项目简介、单端口说明、快速开始（Node / Docker 拉取 / Docker 构建）、配置表（汇总 `.env.example`）、登录方式与只留 SSO 的操作步骤、移动端影响说明、CI/CD 与镜像标签说明、文档索引（链接 `docs/*.md`）。删除过时内容（独立前端服务、浏览器本地 SSO 配置、静默演示回退等）。
   - `.env.example` 各子任务段落去重、排序，注释一致。
   - 检查 `docs/admin.md`、`docs/sso.md`、`docs/web.md`、`docs/admin-panel.md`、`docs/deploy.md` 互相链接正确、命令可执行。
4. **spec 更新**（Trellis Phase 3.3）：`.trellis/spec/backend/`、`.trellis/spec/frontend/` 补齐本次形成的约定（静态托管与 CSP、管理 API 与审计、登录方式开关与防锁死、OIDC 模块边界、错误码表、前端连接状态机与 `offline` 模式、`TW.admin` 分层、测试沙箱、视觉约束），并修正回归中发现的与实现不符之处。
5. **发布链路验证**：`main` 绿后打预发布标签 `v<package.json version>-rc.1`，确认 `test → docker-smoke → image → release` 全部 success，GHCR 出现对应版本标签，GitHub Release 被标为 prerelease。正式版本标签留给用户决定。
6. **收尾门**：逐条满足父 `implement.md` §6，并额外确认：`master` 分支已不存在（本地与远端）、GitHub 默认分支为 `main`、`git status --porcelain` 为空；核对仓库 public、现有 GHCR 镜像包 public、镜像可匿名拉取。用户已于 2026-12-04 答复可见性决策，原私有规划假设作废，不创建新的私有包。
7. **归档与汇报**：父任务与全部子任务 `task.py finish` / `archive`；journal 记录；在 herdr 中用中文向用户汇报（完成项、镜像地址、两种部署命令、CI 链接、需用户手动处理的事项）。

## Acceptance Criteria

- [x] `research/regression.md` 逐项记录命令与结果，全部通过；失败项均已在 `feat/tw-final-integration` 上修复并复测。
- [x] 截图齐全（或写明无法截图的原因与替代检查）。
- [x] README 与 `docs/*.md` 无过时说明，链接有效。
- [x] spec 已更新且与实现一致。
- [ ] 预发布标签的 CI 四个作业全部 success；GHCR 有 `latest`、`main`、`sha-<7位>`、`<version>-rc.1`。
- [ ] `git fetch --prune && git branch -a` 只有 `main`、`remotes/origin/main`、`remotes/origin/HEAD -> origin/main`；`gh api repos/azurekiln2333/azurekiln-tripwise-server/branches --jq '.[].name'` 只有 `main`；`git worktree list` 只有主工作树；`gh pr list --state open` 为空。
- [ ] `gh run list --commit "$(git rev-parse origin/main)"` 的每个工作流都是 `completed success`。
- [ ] 全仓提交无署名尾注：`git log --format=%B | grep -iE "co-authored-by|signed-off-by|generated with"` 无输出；所有提交标题符合 Conventional Commits。
- [ ] 全部 Trellis 任务已归档，`python ./.trellis/scripts/task.py list` 无活动任务。
