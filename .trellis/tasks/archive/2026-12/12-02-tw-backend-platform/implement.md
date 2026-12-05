# C2 执行清单（tw-pi-1）

工作目录：`../tripwise-wt/tw-backend-platform`（分支 `feat/tw-backend-platform`，基于 C1 合并后的 `main`）。每步完成即提交（Conventional Commits，无署名）并 `git push`。

- [x] 0. `python ./.trellis/scripts/task.py start .trellis/tasks/12-02-tw-backend-platform`；读 AGENTS.md 项目规则、父 prd/design、本任务 prd/design、`.trellis/spec/backend/index.md`
- [x] 1. `refactor(auth): extract shared credential validators`：新建 `src/validators.js`，`routes/auth.js` 改引用；`npm test` 绿
- [x] 2. `feat(db): migrate users, settings, events and seed destinations`：design §2；`test/migration.test.js`
- [x] 3. `feat(auth): add roles, disabled accounts and admin guard`：design §3（本地 JWT 优先、停用、`tokensValidAfter`、`ADMIN_ACCOUNTS`、`lastLoginAt`、`requireAdmin`）
- [x] 4. `feat(auth): add login method switches and auth config endpoint`：`src/settings.js`、强制、`/api/auth/config`、`FORCE_PASSWORD_LOGIN`；`test/login-methods.test.js`
- [x] 5. `feat(catalog): serve published destinations from the database`
- [x] 6. `feat(admin): add admin users, trips and destinations api`
- [x] 7. `feat(admin): add overview, settings and audit events api`
- [x] 8. `test(admin): cover admin permissions and lockout guards`：`test/admin.test.js`
- [x] 9. `feat(scripts): add grant-admin recovery script`
- [x] 10. `docs(admin): document admin roles and login method switches`：`docs/admin.md`、`.env.example` 段落
- [x] 11. 自检：`npm test`；`git grep -n passwordHash -- src/routes/admin.js src/admin-shape.js` 只出现在剔除逻辑中；`gh run list --branch feat/tw-backend-platform --limit 1` success
- [x] 12. 若 main 已前进：`git merge main`（或 `git rebase main` 后 `git push --force-with-lease`，仅限本 feature 分支），解决冲突，`npm test`（接续核验：main@0cca096 尚未包含，需同步）
- [x] 13. 回报：最终 `9c7cd92`；tests 46/46 + smoke 120/120；push `47276082274` / PR `47276088666` success，主 agent 独立验收通过。

## 2026-12-04 审查补充（父 design §13 C2）

- [x] A. SSO-only 管理员保护：持久 `password=false` 时停用/降级/删除须保留至少一个未停用且有 `ssoSubject` 的管理员；`FORCE_PASSWORD_LOGIN` 不绕过。`protectUser` 读持久设置，补 HTTP 409 回归
- [x] B. 目的地 `id` 先 `typeof string` 再正则；数字 id → 400，补回归
- [x] C. 恢复 `password=true` 不被 SSO 护栏阻挡（不加 assertPasswordLoginRecoverable）
- [x] D. 网关会话登记 `gatewaySessions`（只存 SHA-256、userId、tokensValidAfter 版本、类型/状态/到期）：旧 refresh 在重置/停用再启用后 401，停用用户 403；请求等待上游后再次核验；登出使登记失效；`authenticate`/`/api/introspect` 判断一致；兼容无版本旧用户
- [x] E. 网关登记为权威：已登记当前版本 access 即使上游不回显 iat 也放行；`expiresAt` 按数值毫秒处理；重置/停用/删除同时吊销登记。测试 9/9，断言已反证（回退修复即失败）
- [x] F. 补齐原管理功能（父 design 2026-12-04 C2/C5 补充）：`POST /api/admin/trips` 指定 userId + `trip.create` 审计；`PUT /api/admin/users/:id` 本地账号规范唯一/保持 id 与关联并吊销旧会话；`POST /api/admin/users` 支持 `disabled` 布尔；`/api/admin/trips?q=` 含归属昵称、`/api/admin/destinations?q=` 含标签与 `published=true|false` 筛选
- [x] 14. 合并提交标题改为 `chore(merge): merge origin/main into feat/tw-backend-platform`（60dfb85 后 rebase 重写，仅本 feature 分支，未推历史原样复用）
- [x] 15. 网关孤儿身份（父 design §13 C2 审查 P1/P2）：本地映射用户删除后，`authenticate` 与 `/api/introspect` 一律拒绝（含 access 读写 401），仅放宽真正未映射过的旧网关令牌；`deleteUser` 保留登记行并置 `revoked`，写入 `gatewayTombstones`（账号/sub）。`2276a65`；测试 11/11，反证摘掉孤儿判断即 2 例失败；`settle()` 固定 150ms 已全部换成 `waitForPersisted`（5s 有界轮询）
- [x] 16. 删除后重建同账号不得复活旧令牌（复查阻塞）：墓碑改由 `deleteUser` 写入 `userId` + 删除时间 `at`，新增 `db.findGatewayTombstone()`；`auth.gatewayIdentityRecreated(user, payload)` 判定「当前用户创建于墓碑之后」，`gatewayAccessAllowed` / `gatewayRefreshAllowed` 对**未登记**令牌据此拒绝，`refresh` 路由把自省 payload 传入。已登记令牌仍走原版本/状态校验。`3e44efe`；新增真实 HTTP 回归 delete→recreate→new login→new trip→旧 legacy access/refresh 全拒且读不到新行程，新旧会话与真正未映射 legacy 均正常；反证摘掉守卫即新 1 例失败。全量 46/46 + smoke 120/120
- [x] 17. 四项额外审查意见复查（不改动，现有实现已满足）：①原 `payload.sub` 名下行程/收藏保留——`ownerIds()` 跨 `user.id` 与 `gatewaySub`，离线探针证明两侧互通且 `getTrip` 跨 id 可取，`deleteUser` 级联按 `ownerIds` 清理；②gateway 模式本地 SSO 登出不送上游——`logout` 仅对非本地令牌 `gatewayRevoke`，`auth-gateway-compat.test.js` 覆盖；③`FORCE_PASSWORD_LOGIN` 不夺走持久登录方式——`getEffectiveMethods` 仅覆盖有效状态、`updateLoginMethods` 恒调 `assertNotLockout`；④`grant-admin` 须停服离线——脚本警告与 `docs/deploy.md` 一致。HEAD `3e44efe`，CI（push 47272705977/PR 47272715467）success

## 验证命令

```bash
npm test
node --test test/admin.test.js test/login-methods.test.js test/migration.test.js
gh run list --branch feat/tw-backend-platform --limit 3
git log --format=%B main..HEAD | grep -iE "co-authored-by|signed-off-by|generated with" && echo BAD || echo OK
```

## 回滚点

- 每个编号一个提交；合并前可丢弃整个分支。数据迁移只新增字段，旧代码可忽略。

## 2026-12-04 主线集成状态

- [x] 主 agent no-ff 合入 `main@69dc169`，合后 `npm test` 46/46 + smoke 120/120，已推送；PR #2 MERGED。
- [x] main 发布门：历史 run `47307162808` 的 test/docker-smoke success，image 因旧规划的 private 断言失败。用户已答复保持现有 public 包，PR #6 合入 `05441d7` 后 run `47355249144` completed success，含匿名拉取验证。
- [x] main 全绿后，worktree 已移至 `E:/MyNewProjects/Temp/ARecyclerBin/tripwise-tw-backend-platform-9c7cd92-20261204`，文件保留；本地/远端分支已清理。

## 2026-12-05 最终集成收尾证据

- C1–C7及公开镜像修复全部合入；C7 PR #8 head e7b0f32，push47512114399/PR47512118430双绿后no-ff合入main d15b7ef。
- 合后npm test167/167 + smoke120/120，main run47512659210 completed success（test/docker-smoke/image），无产品范围外改动。
- v1.0.0-rc.1 run47513327601：test/docker-smoke/image/release全部success；GitHub Release非draft、prerelease=true。
- 匿名GHCR核实latest/main/sha-d15b7ef同digest 22b2af3ecfe48bc2fb72f53cc385131aebeb5d7d0c6f58b98411f6f630b28a40；1.0.0-rc.1为9ff03efcca95cc1f5e76445538cced687ed1ed02a007757d6382966b14d6a4a4。两者均含amd64/arm64；rc发布未移动main/latest/sha标签。
- 本地和远端仅main，worktree仅主树，open PR为空；回收使用git worktree move，文件保存在Temp/ARecyclerBin。仓库public；GHCR public由CI只读检查与匿名拉取证明。
- 容器按C7 PRD无Docker替代验收：CI真实构建/启动/健康/UID/持久目录/Compose校验与匿名镜像拉取通过；本机未运行Compose或Watchtower --run-once。
- API21组、浏览器24张、C4 88+17与C5 68+29验收通过，独立审查通过；README/spec已更新。真实IdP参数在实际部署时由用户配置，mock IdP验收已完成。
- 全历史Conventional Commits，署名尾注0；main从未force-push。归档记录提交后继续gh run watch，最终SHA/run以主面板最后验收回报为准。
