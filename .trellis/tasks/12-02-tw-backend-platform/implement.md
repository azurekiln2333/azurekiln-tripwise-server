# C2 执行清单（tw-pi-1）

工作目录：`../tripwise-wt/tw-backend-platform`（分支 `feat/tw-backend-platform`，基于 C1 合并后的 `main`）。每步完成即提交（Conventional Commits，无署名）并 `git push`。

- [ ] 0. `python ./.trellis/scripts/task.py start .trellis/tasks/12-02-tw-backend-platform`；读 AGENTS.md 项目规则、父 prd/design、本任务 prd/design、`.trellis/spec/backend/index.md`
- [ ] 1. `refactor(auth): extract shared credential validators`：新建 `src/validators.js`，`routes/auth.js` 改引用；`npm test` 绿
- [ ] 2. `feat(db): migrate users, settings, events and seed destinations`：design §2；`test/migration.test.js`
- [ ] 3. `feat(auth): add roles, disabled accounts and admin guard`：design §3（本地 JWT 优先、停用、`tokensValidAfter`、`ADMIN_ACCOUNTS`、`lastLoginAt`、`requireAdmin`）
- [ ] 4. `feat(auth): add login method switches and auth config endpoint`：`src/settings.js`、强制、`/api/auth/config`、`FORCE_PASSWORD_LOGIN`；`test/login-methods.test.js`
- [ ] 5. `feat(catalog): serve published destinations from the database`
- [ ] 6. `feat(admin): add admin users, trips and destinations api`
- [ ] 7. `feat(admin): add overview, settings and audit events api`
- [ ] 8. `test(admin): cover admin permissions and lockout guards`：`test/admin.test.js`
- [ ] 9. `feat(scripts): add grant-admin recovery script`
- [ ] 10. `docs(admin): document admin roles and login method switches`：`docs/admin.md`、`.env.example` 段落
- [ ] 11. 自检：`npm test`；`git grep -n passwordHash -- src/routes/admin.js src/admin-shape.js` 只出现在剔除逻辑中；`gh run list --branch feat/tw-backend-platform --limit 1` success
- [ ] 12. 若 main 已前进：`git merge main`（或 `git rebase main` 后 `git push --force-with-lease`，仅限本 feature 分支），解决冲突，`npm test`
- [ ] 13. 回报：`DONE tw-backend-platform: <commits> | tests: pass | ci: <url> | notes: ...`

## 验证命令

```bash
npm test
node --test test/admin.test.js test/login-methods.test.js test/migration.test.js
gh run list --branch feat/tw-backend-platform --limit 3
git log --format=%B main..HEAD | grep -iE "co-authored-by|signed-off-by|generated with" && echo BAD || echo OK
```

## 回滚点

- 每个编号一个提交；合并前可丢弃整个分支。数据迁移只新增字段，旧代码可忽略。
