# C7 技术设计

契约：父 `prd.md`（跨子任务验收）、父 `design.md` 全文、父 `implement.md` §5 §6。本任务不引入新功能，只做验证、修复、文档与收口。

## 1. 工作方式

- 主工作树常驻 `main`，只做合并、推送、清理；C7 的修改在 `../tripwise-wt/tw-final-integration`（`git worktree add ../tripwise-wt/tw-final-integration -b feat/tw-final-integration main`）。
- 回归中发现的缺陷：小问题 codex 直接在 C7 分支修；属于某子任务核心逻辑的较大问题，可派给空闲 pi（新分支 `fix/<slug>`，同样走审查门、合并、删除）。
- 所有测试使用临时数据目录：`DATA_DIR=$(mktemp -d)`，避免污染仓库 `data/`。

## 2. 回归脚本

放在 `research/`（不进 `src/`），用 Node 内置 `fetch` 编写 `research/regression.mjs`，按顺序打印 `PASS/FAIL <项>`，并把输出整理进 `research/regression.md`。要点：

```bash
export DATA_DIR=$(mktemp -d) PORT=18787 ADMIN_ACCOUNTS=admin01 OIDC_ALLOW_INSECURE_HTTP=1
npm start &                                   # 或 node src/server.js
node .trellis/tasks/archive/2026-12/12-02-tw-final-integration/research/regression.mjs http://127.0.0.1:18787
```

覆盖（与 prd §2 一一对应）：

| 组 | 检查 |
|---|---|
| 单端口 | `/`、`/admin`、`/share` → `text/html`；`/assets/api.js` → JS；`/api/health` 含 `version`；`/api/nope` JSON 404；`/.env` 404 |
| 账号 | 注册 → 登录 → `/api/me` → 刷新 → 登出后刷新失败 |
| 行程 | 创建 → 子资源（日程 / 花费 / 清单等现有资源）增删改 → 统计 → 删除 |
| 目的地 / 收藏 | 列表与详情形状（与 C1 前的字段集合对比，只允许新增） |
| AI | 未配置 → 现有降级响应（状态码与 `error` 不变） |
| 管理 | `admin01` 登录 → 概览 / 用户 / 行程 / 目的地 / 设置 / 事件；普通用户 → 403 |
| 只留 SSO | 引入 `test/helpers/mock-idp.js` 启动 IdP → `PUT /api/admin/settings/sso` → 走 `/api/auth/oidc/login` → 跟随 302 到 mock IdP → 回调 → `/api/auth/sso/exchange` → 该用户 `role=admin` → 关闭 `password/register/huawei` → `/api/auth/config` 只剩 sso → 三个接口 403 `login_method_disabled` → 关闭 SSO 得 409 `lockout_risk` |
| 应急 | 以 `FORCE_PASSWORD_LOGIN=1` 重启 → 账号密码登录恢复 |

浏览器跟随 302 的部分用 `fetch(url, { redirect: 'manual' })` 手动跟随并携带 `Set-Cookie`。

## 3. 截图

- 本机若有 Edge：`"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --headless=new --disable-gpu --window-size=390,844 --screenshot=<out>.png <url>`；深色用 `--force-dark-mode` 或在 URL 上加主题参数（以前端实际支持为准）。
- 登录页（全部方式 / 只剩 SSO）不需要令牌，直接截图。
- 需要登录后的画面：可在仓库外的临时目录用 `npx playwright` 脚本（先 API 登录拿令牌，再写入页面的 `localStorage` 会话键后打开），不得把 Playwright 加进本仓库依赖（零依赖原则）；做不到时在回报中写“需人工目检”并列出步骤与检查点。

## 4. README 结构

```
# 行程有谱（tripwise）服务端
简介 · 单端口架构图（文本）
## 快速开始（Node 22+ / Docker 拉取 / Docker 构建）
## 配置（表格，来源 .env.example）
## 登录方式与只留 SSO（步骤 + 防锁死 + 应急）
## 移动端说明（/api/auth/config；只留 SSO 时 App 需支持 SSO）
## 管理面板
## CI/CD 与镜像标签（latest / main / sha-* / X.Y.Z / X.Y）
## 文档索引（docs/*.md）
## 开发（npm test、分支与提交规范 → AGENTS.md）
```

## 5. 发布链路验证

```bash
V=$(node -p "require('./package.json').version")
git tag -a "v$V-rc.1" -m "chore(release): v$V-rc.1"
git push origin "v$V-rc.1"
gh run watch "$(gh run list --branch "v$V-rc.1" --limit 1 --json databaseId --jq '.[0].databaseId')" --exit-status
gh release view "v$V-rc.1" --json isPrerelease,url
gh api /user/packages/container/azurekiln-tripwise-server/versions --jq '.[].metadata.container.tags'
```

预发布标签不会生成 `X.Y` 标签，也不会移动 `latest`（`latest` 只跟随 `main`）。标签本身保留（不是分支，不违反“只剩 main”）。

## 6. 收尾核对脚本

```bash
git switch main && git pull --ff-only
git fetch --prune
git branch -a
git branch --no-merged main; git branch -r --no-merged origin/main
git worktree list; ls ../tripwise-wt 2>/dev/null
gh api repos/azurekiln2333/azurekiln-tripwise-server/branches --jq '.[].name'
gh repo view azurekiln2333/azurekiln-tripwise-server --json defaultBranchRef,visibility
gh pr list --state open
gh run list --commit "$(git rev-parse origin/main)" --json workflowName,status,conclusion
git log --format=%B | grep -iE "co-authored-by|signed-off-by|generated with" || echo "no attribution trailers"
git log --format=%s | grep -vE '^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([a-z0-9-]+\))?!?: ' || echo "all conventional"
git status --porcelain
```

任何一项不满足都不得宣布完成；先修复（在新的短分支上）、合并、删除分支，再重跑整段。
