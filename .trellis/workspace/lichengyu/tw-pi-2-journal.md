# tw-pi-2 journal

## 2026-12-02 — C3 resume after socket interruption

- Active task: `.trellis/tasks/12-02-tw-sso-oidc`；独占 worktree `E:/MyNewProjects/ServerProjects/tripwise-wt/tw-sso-oidc`，分支 `feat/tw-sso-oidc`。
- 上次会话触发 `UND_ERR_SOCKET`，主 agent 已按父 implement §3 重开会话。新 session `01a2350d-fe72-76bc-a53b-47aea0e83e0c`，自检 provider/model=`newapi/gpt-6.1-sol`，thinking=`max`。
- 先核对 `git log --oneline main..HEAD` 与 `git status`：`d57c161`、`5162179`、`55d778b` 已有；未提交仅 task.json 状态 planning → in_progress，保留该修改。
- 读取 AGENTS、父子 prd/design/implement、implement/check.jsonl 引用、backend spec 与共享思考 guide、cnb2api-panel 只读参考。设置 `TRELLIS_CONTEXT_ID=$PI_SESSION_ID` 后 `task.py start/current` 正常。
- 当前 origin/main=`0cca096` 尚无 C2，阶段一纯 secretbox/OIDC/mock 已存在；不伪造 settings/auth/db 接口。后续先复核/增强核心安全测试，持久化、用户映射和路由等待 C2 合并通知。
- 子设计的 email_verified 旧措辞按父 design §7 修正为严格 true；不改父契约。`assertNotLockout({ password, ssoEnabled })` 已核对。
- 验证恢复基线：`npm test` 24/24 单元/集成，smoke 120/120；`git diff --check` 通过。仅本任务文档与独立 journal 变更；准备提交轮换记录。
- 本机验证统一设置 `TEST_TMP_DIR`、`DATA_DIR` 至 `E:/MyNewProjects/Temp/azurekiln-tripwise-server-tw-sso-oidc-20261202` 下；复用 shared helper，临时目录只回收不自行删除。

## 2026-12-02 — C3 second resume

- Session `01a2351f-3a93-76bc-a53b-47b3e99d3d46`：核对 worktree、branch、model/thinking；恢复 `12-02-tw-sso-oidc` 为当前任务。
- 复核父子契约、引用 specs、测试 helper；`origin/main@0cca096` 尚无 C2，PR #2 open，故暂不实现依赖 settings/auth/db 的后续代码。
- 按指定临时路径跑完整 `npm test`：24 tests pass，smoke 120/120。源码工作树干净；只更新任务进度/journal，接续待 C2 merge 后做实现。
- 上个会话 `UND_ERR_SOCKET` 已在前一轮记录；本次为按接续指令恢复的会话记录。

## 2026-12-04 — C3 记录收口（验收框逐项核对，tw-pi-2，deepseek-v4.1-flash / max）

- worktree `E:/MyNewProjects/Temp/azurekiln-tripwise-server-worktrees-20261202/tw-sso-oidc`（与 `ServerProjects/tripwise-wt/tw-sso-oidc` 同一仓库），分支 `feat/tw-sso-oidc`，HEAD `0a28fbb`，工作树干净。只拥有 `prd.md`、`implement.md`、本 journal；未改代码、未碰共享 `journal-1.md` 与父文件。
- 只读审查指出 prd 验收框全空、implement DONE 项未更新。本轮逐项匹配**已有**测试断言核对，不重修实现。
- 勾选 5 项，含行号证据：全流程 `:47`（`:75-81` source='sso'）、失败码映射（`:98/:111/:157/:203/:233/:277/:305/:370/:436/:516/:622`）、同邮箱不接管 `:390`、secret 仅 `clientSecretEnc`（`:470/:487-488/:507-508/:597`）、丢 master.key `:516`、SSO-only 端到端 `:642`（`:688`/`:698`）、ci/规范。
- **保留未勾 1 项**：交换码 60s / 事务 10min 过期。常量在 `src/routes/oidc.js:24-25`、`Max-Age` 在 `:88`，但 `test/oidc.test.js` 无任何时间推进或过期断言（全文无 expiresAt/时钟伪造），属测试缺口，按指令不改代码、不自行派发，回报主 agent 决定是否补测。
- 26 处引用行号已逐条回读验证，非按测试标题推测。
- 验证：`npm test` 114/114 node tests + smoke 120/120；最终代码 CI push run 47282430709 / PR run 47282438735 均 success @ `0a28fbb`。
- 门禁维持：C2 已 merge 到 main `69dc169`，但 main image 因既有 GHCR 可见性断言失败；按原门等待，不合 main、不改设置。

## 2026-12-04 — PR CI 停滞取证与 gateway 夹具清理修复（tw-pi-2）

- PR run 47312027517（HEAD 8481e8a，仅 docs 改动）test job 于 10:02:01.6 后完全静默，10:28:07 被主 agent 取消；同 SHA 的 push run 47312018869 test 21s success，说明代码本身没问题。
- 取消后拿到的完整日志：最后一个测试输出后**没有** `ℹ tests` 汇总 → node 从未退出。日志里有一例 ✖（auth-gateway-sessions.test.js「gateway refresh never returns tokens for a deleted or unregistered local user」，190ms，不是它挂住）。
- 本地复现出同一症状：逐例输出打印完后进程不退出；句柄转储显示存活 ChildProcess {exitCode:null, killed:false}，即某服务未被 stop。机制：测试失败后 t.after fail-fast，先执行的回收 hook 抛错会跳过后面注册的 stop()，子进程泄漏阻止退出。
- 未证实：触发该 hook 的 fs 异常码始终没抓到（preload 包裹 gateway-* 的 renameSync/rmSync 在观测运行里 0 失败），泄漏与机器负载相关。不宣称根因已完整验证。
- 修复 2897184（仅 test/auth-gateway-sessions.test.js）：单一 owner trackGateway(t, ...directories)，顺序改为先 stop 并 await 退出 → 关 mock（callback await + closeAllConnections）→ 最后回收目录；重启用例收集所有已启动服务而非闭包变量；清理错误收集后重抛（单个原样、多个 AggregateError），不吞异常。
- 验证：该文件 12/12；npm test 114/114 + smoke 120/120，exit 0；运行后 0 孤儿。反证：注入 recycleTempDir 抛错 → fail 1 / exit 1 / INJECTED_CLEANUP_FAILURE，证明不再吞。
- 过程自纠：曾把日志写到 %TEMP% 的 gc*/o.txt/e.txt（违反临时文件规则），已移动到 Temp 规定目录 stray-temp-moved/，未删除；并纠正“NODE_TEST_CONCURRENCY=1 等于串行证据”的错误说法（它不是 --test-concurrency）。
- 证据原文：E:/MyNewProjects/Temp/azurekiln-tripwise-server-tw-sso-oidc-20261204/（EVIDENCE-ci-pr-stall-8481e8a.txt、ci-run-47312027517-cancelled-full.log、fix-verify*/verify-aggregate/diag-injected-cleanup-fail/npm-test-aggregate 等）。

## 2026-12-04 — 补齐最后一个验收缺口：过期边界（tw-pi-2）

- prd 验收框唯一未勾项：交换码 60s / 事务 10min 过期无行为测试。本轮只加测试，不改生产代码、不加时钟 env。
- 方案：test/oidc-ttl.test.js 进程内用 registerRoutes 捕获真实 handler + mock IdP 跑真实 login→authorize→callback，仅替换全局 Date.now 推进时间，实际不等待 60s/10min。
- 覆盖：交换码 TTL-1ms 仍 200、越过 TTL 后未消费码 400 invalid_grant 且无 access_token；事务 TTL 内正常签发 sso_code、越过 10min 后 302 transaction_expired 且不含 sso_code。
- 反证（证明测试有效）：去掉 grant.expiresAt 判定 → 交换码用例红；去掉 transaction.expiresAt 判定 → 事务用例红；均已还原，src/routes/oidc.js diff 为空。
- 踩坑记录：emptyStored() 无 secret 时 exchangeCode 走公共客户端分支，被 mock 以 invalid_client 拒绝、表现为 token_exchange_failed；需用 secretbox.encrypt 写入 clientSecretEnc。这是测试建场必需，不是生产改动。
- 特意避免的假覆盖：已消费码重放 != 未消费码过期；用未被消费的码推进到过期点才算真过期覆盖。
- 验证：npm test 116/116 + smoke 120/120 exit 0；运行后 0 孤儿进程。探针按规则只在给定 Temp 目录，不 fs.rmSync 删除。
- 限定 review 后修正 6eef986：①事务 near-expiry 之前真实 clock += TRANSACTION_TTL_MS - 1 再断言 302 且带 sso_code（原先没有推进就不算边界）；②交换码拒绝时同时断言 refresh_token 为 undefined；③teardown 先 db.saveNow() 清掉 50ms 防抖定时器，再用 finally 恢复 Date.now 并 recycleTempDir，消除“回收后仍写盘”的 ENOENT 报错。
- 修正后重跑两项反证仍然成立：去掉 grant.expiresAt → 交换码用例红；去掉 transaction.expiresAt → 事务用例红；两次均还原，src/routes/oidc.js diff 为空。
- 验证：npm test 116/116 + smoke 120/120，exit 0，无 ENOENT；运行后 0 孤儿进程。
- C5 集成日志 c5-merge-897a12a-npm-test-full.log:105 暴露 test/sso-config.test.js 夹具缺陷：[db] save failed ENOENT ...sso-config-*/db.json.tmp；该次 167/167+smoke120 exit0。
- 修复 9996854（仅该文件）：test.after 改为 try { realDb.saveNow(); } finally { recycleTempDir(tempDir); }，先清 50ms 防抖 scheduleSave 定时器再回收目录。未改生产代码/共享 helper。
- 反证：回退原写法 → 该文件输出 1 条 save failed；修复后 → 0 条。
- 验证：该文件单独 17/17 exit0 无 save failed；npm test 116/116 + smoke 120/120 exit0，0 条 save failed；0 孤儿进程。
- 边界：原 C5 首次 fail 1 的输出已丢失，不能说 ENOENT 解释了那次失败；本次只就夹具清理顺序与 ENOENT 噪声取证。
