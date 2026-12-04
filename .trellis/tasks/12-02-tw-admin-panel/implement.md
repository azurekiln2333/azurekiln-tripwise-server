# C5 执行清单（tw-pi-4，C6 完成后）

工作目录：`../tripwise-wt/tw-admin-panel`（分支 `feat/tw-admin-panel`，基于含 C2 的 `main`）。每步提交（Conventional Commits，无署名）并 `git push`。

> 2026-12-04 调度补充：此前主线发布门等待 GHCR 决策期间，由主 agent 在 `E:/MyNewProjects/Temp/azurekiln-tripwise-server-admin-panel-20261204` 建 worktree，基于 main 合入已通过 CI 的 C2 `359d1fb` 与 C4 `f7cdbfc` 供开发。该决策现已答复：保留现有 public 包，原私有假设作废；`05441d7` / `47355249144` 已恢复发布门。步骤 0 的 C2-main 检查延至正式合并门，先完成现有管理功能；步骤 9 同步 C3 最终端点。主线合并仍依次 C2、C3、C4、C5，未完成依赖不勾选最终验收。

- [ ] 0. 确认 C2 已合并（`git log main --oneline | grep -i "merge feat/tw-backend-platform"`）；`python ./.trellis/scripts/task.py start .trellis/tasks/12-02-tw-admin-panel`；读 AGENTS.md 项目规则、父 prd/design §5 §6 §8、本任务 prd/design、前端 spec、C2 的 `docs/admin.md`
- [ ] 1. `feat(admin-web): add admin api client with demo adapter`：`web/assets/admin-api.js`、`admin.html` 脚本顺序；`test/web-admin-api.test.js`（沙箱 helper 若不存在则同时新增）
- [ ] 2. `feat(admin-web): gate admin panel behind admin login`：阶段机、登录卡片、无权限、离线状态、顶栏退出
- [ ] 3. `feat(admin-web): load overview from admin api`
- [ ] 4. `feat(admin-web): manage users through admin api`
- [ ] 5. `feat(admin-web): manage trips through admin api`
- [ ] 6. `feat(admin-web): manage destinations through admin api`
- [ ] 7. `feat(admin-web): add login method switches with lockout guidance`
- [ ] 8. `feat(admin-web): add events view`
- [ ] 9. C3 合并后：`git merge main`；`feat(admin-web): configure sso provider from settings`（表单、测试连接、回调地址复制、只留 SSO 引导）
- [ ] 10. C4 合并后：`git merge main`；`refactor(web): drop browser-side sso entry storage`（删 api.js `SSO_KEY`/`sso` 块与导出；删 admin.js 兼容兜底）
- [ ] 11. `docs(admin-web): document admin panel and sso-only setup`：`docs/admin-panel.md`
- [ ] 12. 自检：`npm test`；`node --check` 三个脚本；`git grep -n "TW.sso\|SSO_KEY" web/` 为空；`npm start` 后按 prd 验收手测（ADMIN_ACCOUNTS=admin01）；390/1280 浅深色检查（无头浏览器截图存本任务 `research/`，否则写明）
- [ ] 13. 分支 CI success → 回报 `DONE tw-admin-panel: <commits> | tests: pass | ci: <url> | notes: ...`

## 2026-12-04 接续补充

- [ ] 按父 design 最后一节逐项保留原管理功能；C2 补齐 `trips.create`、本地账号修改、创建停用、昵称/标签搜索与发布筛选后接入。不得隐藏入口或以假保存替代。
- [ ] 用户详情的关联行程、行程完整每日安排/备注、目的地详情、AI 刷新和清除筛选等浏览器验收逐项留证。

## 验证命令

```bash
npm test
node --test test/web-admin-api.test.js
node --check web/assets/admin.js && node --check web/assets/admin-api.js && node --check web/assets/api.js
ADMIN_ACCOUNTS=admin01 DATA_DIR=$(mktemp -d) npm start   # 手测
gh run list --branch feat/tw-admin-panel --limit 3
git log --format=%B main..HEAD | grep -iE "co-authored-by|signed-off-by|generated with" && echo BAD || echo OK
```

## 回滚点

- 纯前端改动；合并后有问题 `git revert -m 1 <merge>`，管理 API 仍可用 curl 操作。
