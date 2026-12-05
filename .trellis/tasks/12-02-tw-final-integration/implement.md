# C7 执行清单（codex）

前置：C1、C6、C2、C3、C4、C5 均已合并到 `main`，`main` CI 绿，对应分支与 worktree 已删除。每步提交（Conventional Commits，无署名）并推送。

- [x] 0. 自检（父 implement.md §0）；`git switch main && git pull --ff-only`；`git branch -a` 确认只剩 `main`（否则先按父 design §11 处理遗留分支）；`python ./.trellis/scripts/task.py start .trellis/tasks/12-02-tw-final-integration`
- [x] 1. `git worktree add ../tripwise-wt/tw-final-integration -b feat/tw-final-integration main`
- [x] 2. 编写 `research/regression.mjs`，跑 design §2 全部检查，结果写入 `research/regression.md`；失败项逐个修复（`fix(<scope>): ...`），复测至全部 PASS
- [ ] 3. 截图（design §3）存 `research/screens/`；视觉问题修复（`style(web): ...` / `fix(admin-web): ...`）
- [ ] 4. （有 Docker 时）构建版与拉取版 compose 走查、`watchtower --run-once`；结果补进 `research/regression.md`
- [ ] 5. `docs: rewrite readme as project entry point`：README 按 design §4；`.env.example` 去重排序（`chore(config): tidy env example sections`）
- [ ] 6. `docs(spec): record web platform conventions`：更新 `.trellis/spec/backend/`、`.trellis/spec/frontend/`
- [ ] 7. `chore(trellis): record final integration regression`：提交 `research/` 与 journal
- [ ] 8. 推送分支 → `gh run watch` 成功 → 主工作树 `git merge --no-ff -m "chore(merge): merge feat/tw-final-integration into main" feat/tw-final-integration` → `npm test` → `git push` → `gh run watch` 等 `main` 全绿（含 `image`）
- [ ] 9. 删除：`git push origin --delete feat/tw-final-integration`、`git worktree remove ../tripwise-wt/tw-final-integration`、`git branch -d feat/tw-final-integration`、`rmdir ../tripwise-wt`（为空时）
- [ ] 10. 发布链路验证（design §5）：预发布标签 `v<version>-rc.1`，四个作业 success，Release 为 prerelease，GHCR 标签齐全
- [ ] 11. 收尾核对（design §6 整段）全部满足；`docker pull ghcr.io/azurekiln2333/azurekiln-tripwise-server:latest`（或 `gh api` 包版本查询）
- [ ] 12. `task.py finish` + `task.py archive`：全部子任务与父任务；journal 记录；`git status --porcelain` 为空（归档产生的改动以 `chore(trellis): archive tripwise web platform tasks` 提交，推送后再次确认 `main` CI 绿）
- [ ] 13. 在 herdr 中用中文向用户汇报（父 implement.md §6 最后一条）

## 验证命令

```bash
npm test
node .trellis/tasks/12-02-tw-final-integration/research/regression.mjs http://127.0.0.1:18787
gh run list --branch main --limit 5
gh run list --commit "$(git rev-parse origin/main)" --json workflowName,status,conclusion
git branch -a && git worktree list
```

## 回滚点

- 第 8 步合并前随时可丢弃分支；合并后 `git revert -m 1 <merge>`。
- 预发布标签有问题：`gh release delete v<version>-rc.1 --yes --cleanup-tag`，修复后用 `-rc.2` 重来（不复用同名标签）。

## 2026-12-05 主 agent 执行证据

- C1–C6 已全部合入 main@a05d444，CI 47504301383 completed success；feature 分支/worktree 已回收。C7 实际工作树 E:/MyNewProjects/Temp/azurekiln-tripwise-server-final-integration-20261205。
- regression.mjs 21 组真实 HTTP/持久化检查通过；旧目录对照76e8744；登出明确吊销旋转后的 access/refresh；SSO-only三403、防锁死409、同一数据目录应急重启全部通过。
