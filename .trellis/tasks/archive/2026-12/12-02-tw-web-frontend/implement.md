# C4 执行清单（tw-pi-3）

工作目录：`../tripwise-wt/tw-web-frontend`（分支 `feat/tw-web-frontend`）。每步提交（Conventional Commits，无署名）并 `git push`。

- [x] 0. `python ./.trellis/scripts/task.py start .trellis/tasks/12-02-tw-web-frontend`；读 AGENTS.md 项目规则、父 prd/design §6 §8、本任务 prd/design、`.trellis/spec/frontend/index.md`、`quality-guidelines.md`
- [x] 1. `test(web): add vm sandbox for browser scripts`：`test/helpers/web-sandbox.js` + 一个加载 api.js 的冒烟用例
- [x] 2. `feat(web): default to same-origin api and stop silent demo fallback`：api.js 连接状态机（design §1）+ 用例 1–4
- [x] 3. `feat(web): add auth config and sso return handling`：api.js design §2 §3 + 用例 5–7
- [x] 4. `feat(web): render login methods from server config`：app.js 登录页、连接卡片、文案、删除 `openSso`
- [x] 5. `feat(web): show admin entry and sso account details`：菜单入口、账号信息、`account_disabled`
- [x] 6. `fix(web): use deployed origin for share links`：share.js / share.html
- [x] 7. `docs(web): document web connection and sso return flow`：`docs/web.md`（已提交 8bea005）
- [x] 8. 自检：`npm test` 通过（30 个 Node 测试 + 120 smoke 断言）；逐个 `node --check web/assets/*.js` 通过；视觉 grep 无违规；`git diff --stat main -- web/admin.html web/assets/admin.js web/assets/admin.css` 为空。补充回归：登录 CSS 图片 URL 必须相对 stylesheet 可解析（33a35bf）。
- [x] 9. 联调边界已核实：当前 main 尚未合并 C2/C3；用 `test/helpers/server.js` 的临时后端完成真实 local-auth / 行程全量子资源 / 收藏 / 统计 / AI 未配置降级 / 分享页面端到端。C2/C3 API 与有效 SSO IdP 联调留给 C7。
- [x] 10. Edge 视觉验收：390px 与 1280px、浅/深色完成登录、SSO-only 登录及主界面；均无横向滚动、无控制台/脚本错误，图片与 Google Fonts 成功加载。12 张截图保存在本任务 `research/`。
- [x] 11. PR #3 已从 draft 改为 ready for review；分支最新 head CI 46819094776、46819087670 均 success。

## 2026-12-04 审查修复续接

- [x] 会话轮换：记录前一会话 `UND_ERR_SOCKET`；核对 cwd、分支、干净状态与未推送提交；复核 task journal；模型 `newapi/gpt-6.1-sol max`。
- [x] 按父契约合入 `origin/main` 的 `b36caf0`，取得 `WEB_API_ORIGINS` 与 session-generation 修复要求；不改 C5 管理端文件。
- [x] P1：延迟 refresh 响应按 session / connection generation 隔离；退出、新登录、切换服务三条路径回归覆盖（16/16，提交 1291797）。
- [x] P1 复审回归修复（64e8a1f）：refresh 成功不再递增身份代数，新增 `sameIdentity`（存储键 scope + 用户 id）与登录代数 `authGeneration`；同身份并发共享一次 refresh，迟到 401 用当前令牌重试一次，迟到正常响应正常返回；退出/换用户/换服务仍隔离。新增 2 条并发回归（旧代码复现为 `session_changed`）。
- [x] P2：严格解析 `WEB_API_ORIGINS` 并安全生成 CSP `connect-src`；默认 self，不从 query 构造 CSP；`test/static.test.js` + `test/web-api-origins.test.js` 覆盖（提交 1bd16cf）。
- [x] P1 复审二次回归修复（943edb5）：`64e8a1f` 的 `refreshOnce` 用 `isCurrentSession`（会话对象同一性）判定，同身份已轮换令牌时拒绝刷新 → 迟到 401 落到 `lostAuth`，报 `session_expired`、清空会话与存储。改为同身份复用当前令牌重试一次，`session_changed` 只在身份/连接/登录代数变化时出现；`sameIdentity` 增加登录代数校验（同一秒重登会得到相同令牌）；删除只增不读的 `tokenGeneration`，新增只读快照 `TW.sessionToken()`。回归：迟到 401 → B 成功 + 重试 1 次 + 会话与存储保留 + `onAuthLost` 0 次；重新登录他人账号 → 仍 `session_changed` 且不重放；旧代码 18/19、新代码 19/19。
- [x] 修复后复验：`npm test` 44/44；`c4-acceptance-20261204.js` 88/88；新增 `c4-token-rotation-browser.js`（真实 Edge + 真实服务端）17/17。
- [x] P1 复审三次回归修复（baf4249）：旧 refresh 仍在飞时同账号交互式重登，后续 401 会复用该 entry 并挂在已作废的刷新令牌上。`refreshing` entry 现记录发起时的登录代数，复用比较要求登录代数仍相等；两项缺一不可。回归：重登后用 new-rt 刷新 1 次并保留新会话、旧 refresh 迟到 200 被丢弃（`session_changed`）、`onAuthLost` 0 次；去掉比较项该用例挂起/失败。
- [x] 清理：删除只在调试用的 `TW.sessionToken` 导出（用 `TW.session` 即可）与无调用的 `isCurrentSession`（74177ce）。
- [x] 历史 merge 标题真实修正：以 `git commit-tree` 按 `mapping.get(parent, parent)` 重建 `main..74177ce` 的 21 个提交（tree 保持原值），仅 `e57ef58` 消息改为 `chore(merge): merge origin/main into feat/tw-web-frontend`；核验 21/21 提交的 tree 与消息逐字节一致、最终 tree 等于改动前、`origin/main` 仍是祖先。未使用普通 rebase 展平合并。
- [x] 更新 `docs/web.md` 的轮换语义说明（含重新登录不复用旧 refresh）。
- 已废弃验收脚本：`c4-browser-check.js` 为旧脚本（目标端点已被 `c4-acceptance-20261204.js` 取代，`/api/stats`、`/api/ai/chat` 等路径过期），不纳入验收证据，不入提交。
- [x] 真实浏览器验收（Edge/Playwright）：默认 CSP 阻断未信任跨源，显式 `WEB_API_ORIGINS` 跨源登录成功，`?demo=1` 显式演示；390/1280 浅深色 88/88 通过，证据在 `research/c4-*`。
- [x] 收尾复验（HEAD `a9f0a49`）：`node --check` 对 `web/assets/api.js`、`c4-token-rotation-browser.js`、`c4-acceptance-20261204.js` 均通过；`npm test` 44/44 + smoke 120/120。
- [x] 推送复位（用户授权，仅针对 `feat/tw-web-frontend`）：以显式 lease 锁定旧头 `5732650` 执行 `git push --force-with-lease`，远端由 `5732650` 快进式覆盖为 `e0a406b`。`origin/main` 仍为 `0233bab`，未触碰。
- [x] PR #3 head 更新为 `e0a406b`，CI run `47251682636`（push run 为 `47251674105`）completed success：`test` 12s、`docker-smoke` 26s 均 success，`image`/`release` 按预期 skipped。
- [x] 更新 `docs/web.md`、验收证据与本 task PRD 勾选；每个提交前 `npm test` + `git status`，推送并核对 PR/CI。

## 2026-12-04 集成冲突提前消除（主 agent 授权）

- [x] 会话轮换：上一会话 `UND_ERR_SOCKET`；本会话在独占 worktree `E:/MyNewProjects/Temp/azurekiln-tripwise-server-worktrees-20261202/tw-web-frontend` 继续，模型 `newapi/deepseek-v4.1-flash` / `max`。
- [x] `git fetch --prune` 后快进合并 `origin/main`（b466296），无冲突；merge 标题规范化为 `chore(merge): merge origin/main into feat/tw-web-frontend`（1287cb0）。
- [x] 合并 `feat/tw-sso-oidc`（核实头 b124cdd），唯一冲突 `src/config.js`：保留 C3 `splitList` / `publicUrl` / `trustProxy` / `sso` 字段与 C4 `parseWebApiOrigins` / `webApiOrigins` 导出（023c803）。
- [x] 验证：`npm test` 151/151 + smoke 120/120；`test/web-api-origins.test.js` 4/4；`node --check web/assets/*.js` 全通过；`git diff f7cdbfc -- web/ test/web-api.test.js test/web-api-origins.test.js test/static.test.js` 为空（refresh 隔离、页面、CSP 行为未变）；无署名尾注。
- [x] 推送 `f7cdbfc..023c803`（快进）；CI push 47365835211、PR 47365850365 均 success；PR #3 headRefOid=023c803、OPEN。未触碰 `main`、可见性与他人分支。

## 验证命令

```bash
npm test
node --test test/web-api.test.js
for f in web/assets/*.js; do node --check "$f" || exit 1; done
gh run list --branch feat/tw-web-frontend --limit 3
git log --format=%B main..HEAD | grep -iE "co-authored-by|signed-off-by|generated with" && echo BAD || echo OK
```

## 回滚点

- 只改 web/ 与新增测试；合并后有问题 `git revert -m 1 <merge>`，服务端不受影响。

## 2026-12-05 最终集成收尾证据

- C1–C7及公开镜像修复全部合入；C7 PR #8 head e7b0f32，push47512114399/PR47512118430双绿后no-ff合入main d15b7ef。
- 合后npm test167/167 + smoke120/120，main run47512659210 completed success（test/docker-smoke/image），无产品范围外改动。
- v1.0.0-rc.1 run47513327601：test/docker-smoke/image/release全部success；GitHub Release非draft、prerelease=true。
- 匿名GHCR核实latest/main/sha-d15b7ef同digest 22b2af3ecfe48bc2fb72f53cc385131aebeb5d7d0c6f58b98411f6f630b28a40；1.0.0-rc.1为9ff03efcca95cc1f5e76445538cced687ed1ed02a007757d6382966b14d6a4a4。两者均含amd64/arm64；rc发布未移动main/latest/sha标签。
- 本地和远端仅main，worktree仅主树，open PR为空；回收使用git worktree move，文件保存在Temp/ARecyclerBin。仓库public；GHCR public由CI只读检查与匿名拉取证明。
- 容器按C7 PRD无Docker替代验收：CI真实构建/启动/健康/UID/持久目录/Compose校验与匿名镜像拉取通过；本机未运行Compose或Watchtower --run-once。
- API21组、浏览器24张、C4 88+17与C5 68+29验收通过，独立审查通过；README/spec已更新。真实IdP参数在实际部署时由用户配置，mock IdP验收已完成。
- 全历史Conventional Commits，署名尾注0；main从未force-push。归档记录提交后继续gh run watch，最终SHA/run以主面板最后验收回报为准。
