# C1 仓库基线：WIP 入库、web/ 导入、同端口静态托管、测试与 CI 骨架、main + GitHub 仓库

> 2026-12-04 更正：本归档中的 private/私有要求来自规划者假设，误写为用户要求，现全部作废。创建命令保留为历史证据，不是当前操作指令；仓库与现有 GHCR 包均为 public，默认匿名拉取。

> 父任务：`../12-02-tripwise-web-platform/`（先读其 prd.md / design.md / implement.md）。执行者：**codex 亲自做（串行，阶段 A）**。其他子任务全部以本任务产出的 `main` 为基线。

## Goal

把当前仓库整理成可并行开发的干净基线：未提交的 AI 功能入库，参考前端导入 `web/` 并由 Node 同端口托管，`npm test` 与最小 GitHub Actions 可跑，分支改名为 `main` 并推送到新建的私有 GitHub 仓库。

## Requirements

1. **WIP 入库**：当前未提交的 AI 功能（`src/routes/ai.js`、`src/config.js` 的 `llm`、`src/server.js` 注册、`scripts/smoke.js` 扩展、`.env.example`、`README.md`）先用 `node scripts/smoke.js` 验证，再单独提交。
2. **忽略项**：`history.json`、`.qfli/`、`demo/`、`588c64fc-*/`（参考导出原件，导入后保留在本地不入库）加入 `.gitignore`；不删除这些本地文件。
3. **web/ 导入**：把 `588c64fc-8f93-4716-8424-06af8aec45ea/` 的 `index.html`、`admin.html`、`share.html`、`assets/**`（含 `stock/` 与 `credits.json`）复制到 `web/`；排除 `.file-versions/`、`.od-frames/`、`.od-skills/`、`*.artifact.json`。导入提交与原件逐字节一致（后续改造由 C4/C5 负责）。
4. **同端口静态托管**：按父 design §2 实现 `src/static.js` 并接入 `src/server.js`；`HOST` env（默认 `0.0.0.0`）；`/api/health` 增加 `version`。
5. **测试**：`npm test` = `node --test "test/**/*.test.js" && node scripts/smoke.js`；新增静态托管与 health 的集成测试；`engines.node` → `>=22`；新增 `.node-version`（`26.12.1`，与 cnb2api-panel 一致）；新增 `scripts/ci-backend.sh`。
6. **最小 CI**：`.github/workflows/ci.yml` 只含 `test` 作业（C6 之后扩展 docker-smoke / image / release）。
7. **Spec**：规划者已填好 `.trellis/spec/backend/index.md`、`.trellis/spec/frontend/{index,quality-guidelines,directory-structure}.md`；codex 只需核对与代码一致，必要时修正；完成后归档 `00-bootstrap-guidelines`。
8. **分支与远端**：`master` → `main`；`gh repo create azurekiln2333/azurekiln-tripwise-server --private --source . --remote origin --push`；默认分支 `main`；推送后 CI 绿。
9. 每一步单独 Conventional Commit，**无署名尾注**。

## Acceptance Criteria

- [x] `git status` 干净（被忽略的本地文件除外）；C1 的提交均为 Conventional Commits 且无署名。
- [x] `npm start` 后：`GET /` 返回 `web/index.html`（`text/html`，`Cache-Control: no-cache`，带 CSP 与 nosniff），`GET /admin`、`GET /share` 同理；`GET /assets/style.css` 200 且带 `ETag`，带 `If-None-Match` 再请求返回 304；`/assets/../package.json`、`/%2e%2e/package.json`、`/.env` 均 404；`GET /api/nope` 仍为 JSON 404；`GET /api/health` 含 `version`。
- [x] `/admin/`（尾斜杠）301 到 `/admin`，保证页面内相对路径 `assets/...` 正确解析。
- [x] 浏览器打开 `http://localhost:8787/` 与 `/admin` 无 CSP 违规报错（控制台），字体与图片正常加载。
- [x] `npm test` 本地通过。
- [x] GitHub 私有仓库存在、默认分支 `main`；`gh run list --branch main --limit 1` 为 `completed success`。
- [x] `git branch -a` 只有 `main`、`remotes/origin/main`（+`origin/HEAD`）。
- [x] `00-bootstrap-guidelines` 已归档；本任务已 `finish` + `archive`。

## Out of Scope

- 不改 `web/` 内的任何前端逻辑（C4/C5）。
- 不做 Docker / compose / 镜像发布（C6）。
- 不做角色、管理 API、SSO（C2/C3）。

验收证据：main@848812d、CI 46799791713 success、npm test 9/9 + smoke 120/120；无头 Edge 三页面无脚本/CSP 错误。
