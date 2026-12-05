# C3 执行清单（tw-pi-2）

工作目录：`../tripwise-wt/tw-sso-oidc`（分支 `feat/tw-sso-oidc`）。每步提交（Conventional Commits，无署名）并 `git push`。

阶段一：
- [x] 0. `python ./.trellis/scripts/task.py start .trellis/tasks/12-02-tw-sso-oidc`；读 AGENTS.md 项目规则、父 prd/design/implement、本任务 prd/design、jsonl 引用 spec、design 表中的 cnb2api-panel 参考（恢复会话用 `TRELLIS_CONTEXT_ID=$PI_SESSION_ID` 持久化 current）
- [x] 1. `feat(sso): add aes-gcm secret box for settings`：`src/secretbox.js` + `test/secretbox.test.js`
- [x] 2. `test/helpers/mock-idp.js`（随 `55d778b feat(sso): add zero-dependency oidc client` 提交）
- [x] 3. `feat(sso): add zero-dependency oidc client`：`src/oidc.js` + `test/oidc-client.test.js`（验签算法、iss/aud/nonce/exp 错误）
- [x] 4. `feat(sso): add sso config storage and env seeding`：`src/sso-config.js`、`config.js`、`.env.example` 段落（`1c915c4`）
- [x] 5. `feat(sso): add oidc login, callback and code exchange routes`：`src/sso-users.js`、`src/routes/oidc.js`、`server.js` 一行注册（`812bfbb` 用户映射；`723c291` routes；`2bd6d71` server 注册；`49f8f16` 统一单例存储）
- [x] 6. `test(sso): cover oidc login flow and failure reasons`：`test/oidc.test.js`（`a141497` 篡改/锁定、`f168d39` 脱敏/丢钥）
- [x] 7. 阶段一完成 → 推送，CI 绿 → 回报 PROGRESS（C2 依赖已按主 agent 专项授权提前合入 `e6e8aa9`）

阶段二：
- [x] 8. merge C2 分支进本 feature（`e6e8aa9`，主 agent 专项授权）；`npm test` 全绿
- [x] 9. `feat(admin): add sso settings and connection test endpoints`（`2bd6d71`：`requireAdmin`、防锁死、审计、sanitize）
- [x] 10. `test(sso): cover sso-only login lockdown end to end`（`test/oidc.test.js` 末例，靠 `allowedEmailDomains`/`adminSubjects` 真实触发）
- [x] 11. `docs(sso): document oidc provider setup and sso-only mode`：`docs/sso.md`（`4b11785`、`2886228`）
- [x] 12. 自检：`npm test` 110/110 + smoke 120/120；`git grep` 复核无 secret 外泄路径；分支 CI 见下
- [x] 13. 回报 `DONE tw-sso-oidc: <commits> | tests: pass | ci: <url> | notes: ...`（`0a28fbb`：npm 114/114 + smoke 120/120；push run `47282430709`、PR run `47282438735` success）

## 会话接续（2026-12-02）

- 上个会话因 `UND_ERR_SOCKET` 按父 implement §3 轮换；新会话 `01a2350d-fe72-76bc-a53b-47aea0e83e0c` 核对 cwd、`feat/tw-sso-oidc`、`newapi/gpt-6.1-sol`、thinking `max` 通过。
- 已存在并已推送的有效提交：`d57c161`（secretbox）、`5162179`（key env）、`55d778b`（OIDC 核心与 mock IdP）。恢复时仅 `task.json` 状态修改未提交，没有丢弃任何变更。
- 当前 `origin/main@0cca096` 尚无 C2；不创建临时 settings/auth/db 适配层。先复核纯核心与测试，向主 agent 回报 PROGRESS，等待 C2 合并通知后再接入持久化、用户、路由与管理端。
- 父 design §7 要求 email 管理员映射严格 `email_verified === true`；子设计旧措辞以父契约为准同步修正。`assertNotLockout` 使用 `{ password, ssoEnabled }`。

## 会话接续（2026-12-02，再次恢复）

- 新 session `01a2351f-3a93-76bc-a53b-47b3e99d3d46` 核对 cwd=`E:/MyNewProjects/ServerProjects/tripwise-wt/tw-sso-oidc`、分支 `feat/tw-sso-oidc`，模型 `newapi/gpt-6.1-sol` / thinking `max`，工作区源码干净。
- 已执行 `task.py start .trellis/tasks/12-02-tw-sso-oidc` 并恢复 active-task pointer；复核父子 prd/design/implement、jsonl 引用、AGENTS 项目规则、backend spec / shared guides、`test/helpers/server.js`。
- `git fetch --prune` 后 `origin/main` 为 `0cca096`，C2 PR #2 尚未合入；按 C3 分阶段契约继续等待，未伪造 settings/auth/db 接口。
- 使用 `TEST_TMP_DIR=E:/MyNewProjects/Temp/azurekiln-tripwise-server-tw-sso-oidc-20261202` 跑完整 `npm test`：24 node tests 通过，smoke 120/120。现有 OIDC/secretbox 测试及 mock IdP 复核通过，无新的源码变更。
- 本次轮换记录需提交并推送；向主 agent 报告核心已验证、等待 C2 合并，之后接续 sso-config/users/routes 和 admin 接入。

## 会话接续（2026-12-04）

- 新 session 核对 cwd=`E:/MyNewProjects/ServerProjects/tripwise-wt/tw-sso-oidc`、分支 `feat/tw-sso-oidc`、工作树干净（`git status --porcelain` 空），按用户最新指令模型为 `newapi/deepseek-v4.1-flash` / thinking `max`。
- 已执行 `task.py start` 恢复 active-task pointer（原 pointer 丢失，`task.py current` 为空）。
- 核对交付现状：step 4（`src/sso-config.js` + `src/config.js` + `.env.example` + `test/sso-config.test.js`）已由 `1c915c4 feat(sso): add sso config storage and validation` 提交并推送，非未提交草稿；`origin/feat/tw-sso-oidc` 已含该提交，无待推送提交。
- `src/sso-config.js` 对 C2 接口（`db.getSso/setSso/getLoginMethods/assertNotLockout`）全部 `typeof` 守卫、缺省安全跳过，未伪造 C2 的 settings/auth/db 接口；`assertNotLockout` 调用形状为 `{ password, ssoEnabled }`，符合父契约。
- 本地验证：`npm test` → 38/38 node tests + smoke 120/120 通过。
- PR #5（`feat(sso): add zero-dependency oidc foundation`，DRAFT）CI 全绿：run `47200685217`、`47200695575` 均 `success`，对应 `1c915c4`。
- `origin/main` 当前不含 C2（PR #2 仍 OPEN）。**未擅自合并其他 feature 分支**，step 5/6（users/routes/server 注册）与管理端 step 9/10/11 继续阻塞，等待主 agent 的 C2 合并 SHA 通知。

## 会话接续（2026-12-04，审查缺陷修复）

- 新 session 核对 cwd、分支 `feat/tw-sso-oidc`，`task.py start` 恢复 pointer（`TRELLIS_CONTEXT_ID` 持久化）。
- 复核依赖：`origin/main=e21950b` 仍无 C2（PR #2 OPEN）；`src/sso-config.js` 已经是 `1c915c4` 提交内容，非未提交草稿，无待推送提交。按最新指令**不**抢做依赖 C2 的 config/settings/routes，不伪造 C2 接口。
- 修复核心审查缺陷 `91a51f1 fix(oidc): reject non-object id token payloads as invalid`：`decodeSegment` 解码后拒绝 `null`/数组/标量；先前签名合法但载荷为 `JSON null` 时在 `claims.iss` 处抛 `TypeError`，回调会误判 `internal_error`。补真实签名回归（null/数组/字符串/数字/布尔 5 例，先断言签名有效再断言 `OidcError.reason === 'invalid_id_token'`）。
- 验证：`npm test` → 39/39 node tests + smoke 120/120；分支 CI run `47208140227` 对 `91a51f1` 为 `success`。
- 本轮新增未提交文件 `src/sso-users.js`（父 design §7 用户映射：按 `(ssoIssuer,ssoSubject)` 匹配、不按 email 关联本地账号、`email_verified === true` 才认管理员/域名），**未提交**，待 C2 合并后与路由一并接入验证。

## 会话接续（2026-12-04，C3 轮换接续）

- 上会话 `UND_ERR_SOCKET` 断流，按父 implement §3 轮换到本会话；cwd=`E:/MyNewProjects/ServerProjects/tripwise-wt/tw-sso-oidc`、分支 `feat/tw-sso-oidc`、模型 `newapi/deepseek-v4.1-flash` / thinking `max`，独占本 worktree，不回滚他人修改。
- `git log main..HEAD` 仍是 d57c161/5162179/55d778b/1c915c4/92f24a8/4cbcbed/934a74e/91a51f1 八个提交，HEAD=`91a51f1`；工作树仅 `implement.md`、`journal-1.md` 修改与未跟踪 `src/sso-users.js`，无丢失内容。
- 依赖仍未满足：`origin/main=e21950b` 无 C2；PR #2（C2）OPEN，PR #5（C3）OPEN/DRAFT、`headRefOid=91a51f1`、check `test` success（run 47208140227）。本地 `git merge-tree HEAD origin/main` 无冲突，但本分支（settings.sso 播种）与 C2（全新 settings 存储）仍需人工合并验证。
- 基线复跑：`TEST_TMP_DIR=E:/MyNewProjects/Temp/azurekiln-tripwise-server-tw-sso-oidc-20261204`，`node --test` 39/39、smoke 120/120 通过。
- 本轮交付不含 C2 猜测接口：把未提交的 `src/sso-users.js` 补测试后提交（父 design §7 契约，纯映射逻辑，可独立验证）。

## 阶段一进度：用户映射已交付（2026-12-04）

- `812bfbb feat(sso): map oidc identities to local users`：`src/sso-users.js` + `test/sso-users.test.js`（9 个用例）。
- 复核时修正的缺陷：`autoCreateUsers === false` 原先在域名白名单校验之后才抛，导致同为 `not_allowed` 但原因顺序不一致且已存在的 SSO 用户无法在关闭自动创建后登录；改为先查既有 `(issuer, subject)`，未知且关闭自动创建即拒绝。`allowedEmailDomains` 去掉逐域循环里恒为真的重复校验。`findUserBySso` 对 `listUsers()` 返回值做数组守卫。
- 测试锁定父 design §7：按 `(issuer, subject)` 匹配、同 email 本地账号不被接管、不同 issuer 同 subject 是不同用户、`autoCreateUsers=false`、`allowedEmailDomains` 需要 `email_verified === true`、`adminSubjects` 命中即管理员、`adminEmails` 必须 `email_verified === true`。
- 验证：`npm test` → 48/48 node tests + smoke 120/120；CI run `47215169076` 对 `812bfbb` 为 `success`；PR #5 `headRefOid=812bfbb`。
- 仍阻塞：`src/routes/oidc.js` 与 `server.js` 注册（step 5 剩余）、`test/oidc.test.js`（step 6）需要 C2 的 `db.getSso/setSso/settings`；`origin/main=e21950b` 无 C2，PR #2 OPEN。

## 审查缺陷修复与范围回收（2026-12-04，轮换接续）

- 上会话 `UND_ERR_SOCKET` 轮换接续；核对 cwd、`feat/tw-sso-oidc`、HEAD=`69a7f15`，工作树干净，无丢失改动。
- `0608828 fix(sso): recheck sso switch before issuing credentials`（`src/routes/oidc.js` + `test/oidc.test.js`）：
  - **真实缺陷 1**：mock IdP 实测「登录后管理员关闭 SSO，再 callback 仍发 sso_code、exchange 仍 200」。`callback` 在签发 `sso_code` 前、`exchange` 在下发站内令牌前，各自复核实时开关（`enabled` 且 `configured`）。回调走安全错误重定向 `/admin?auth_error=sso_disabled`，exchange 返回 403 `{ error: 'sso_disabled' }` 且不含令牌；已建立会话不受影响。
  - **真实缺陷 2**：`parseCookies` 直接 `decodeURIComponent`，`tw_oidc=%E0%A4%A` 抛 `URIError` → 500。改为解码失败按缺失 cookie 处理，返回 `/?auth_error=transaction_expired` 安全重定向。
  - 两条端到端回归（真实 HTTP + 真实服务进程）先复现失败（3/3 红），修复后 24/24 绿。
- `bdf18a2 refactor(sso): restore direct config adapters`：独立审查确认 `createSsoConfig` 每次读写都取 `db.load().settings.sso`，`settings.getSsoStatus` 实时读同一 DB，两实例双向 save 立即同步，**不存在多存储不一致**。按指令限定反向提交撤回 `49f8f16` 的 `sharedSsoConfig()` 单例、`store.status()`、对象同一性测试与「两份视图」的问题说明；`login/callback/exchange` 的判定统一走 `settings.getSsoStatus()`。保留真实 C2 适配器、`a141497`/`f168d39` 的有效回归与上述路由缺陷修复。未顺手做其它重构。
- 验证：`npm test` → 112/112 node tests + smoke 120/120；本轮无新增 npm 依赖。

## 主 agent 只读预审（2026-12-04）三项明确清单

1. **`createSsoConfig(db, audit)` 不是 C2 的 db 接口**（未完成，待 C2 SHA）：直接传 `db` 会读默认 `enabled=false`、`save` 不落盘、跳过防锁死护栏。必须显式接：`getSso = () => db.load().settings.sso`、`setSso` 更新后 `db.scheduleSave()`、`getLoginMethods` + `settings.assertNotLockout`、审计走 `db.addEvent`；`applySeed` 在 server 启动时调用。真实 `FORCE=1` 持久 `password=false` 时关闭 SSO 必须 409 且存储原样不变。
2. **`isSsoAdmin` 严格 `=== true`**（已完成 `d6c57ac`）：原先 `!identity.emailVerified` 是 truthy 判断，字符串 `'false'` 会被当作已验证；已改为与 `upsertSsoUser` 同一判据。
3. **`sso-users.test` 同 email 本地用户断言**（待 C2）：现断言 `ssoIssuer/ssoSubject === undefined`，C2 的 `createUser` 默认为 `null`，合 C2 后须改为“无绑定”的正确断言（`== null` 或断言不等于当前 issuer/subject）。

- `d6c57ac fix(sso): require strict verified email for admin promotion`：`src/sso-users.js` 判据收紧 + `test/sso-users.test.js` 新增 truthy 回归（`'true'/'false'/1/{}/[]/'yes'` 全部不提升）。
- 验证：`npm test` → 49/49 node tests + smoke 120/120；CI run `47226205428` 对 `d6c57ac` 为 `success`；PR #5 headRefOid 已随推送更新。

## 会话接续（2026-12-04，UND_ERR_SOCKET 轮换后）

- 上会话 `UND_ERR_SOCKET` 断流，按父 implement §3 轮换到本会话；cwd=`E:/MyNewProjects/ServerProjects/tripwise-wt/tw-sso-oidc`、分支 `feat/tw-sso-oidc`、HEAD=`4b11785`、工作树干净，无丢失改动。
- 依赖已按主 agent 专项调度授权提前合入：`e6e8aa9`（merge C2 分支 `359d1fb`）；后续 C2 同账号删除重建 legacy token 修复由主 agent 通知新 SHA 再 merge，不阻塞 OIDC 独立工作。
- 接续验收：`npm test` 全绿（node 单测 + smoke 120/120），`node --test test/oidc.test.js` 8/8 通过（含 mock IdP 全流程、管理端保存/连通性、域名白名单 `not_allowed`、只留 SSO 端到端）。
- 本会话发现并需要修复：`src/routes/oidc.js` 与 `src/routes/admin-sso.js` 各自模块级 `createSsoConfig(db, settings)`，同一进程存在两个存储视图；`login` 的启用判断走 `settings.getSsoStatus()` 而非同一个 store，属于双重来源。统一改成 `sso-config.sharedSsoConfig()` 单例。

## 会话接续（2026-12-04，UND_ERR_SOCKET 再次轮换）

- 上会话 `UND_ERR_SOCKET` 断流后按父 implement §3 轮换；核对 cwd=`E:/MyNewProjects/ServerProjects/tripwise-wt/tw-sso-oidc`、分支 `feat/tw-sso-oidc`、HEAD=`063214b`、`git status --porcelain` 空，`main..HEAD` 52 个提交，无丢失改动。
- 已完成并推送：`0608828`（callback/exchange 发凭据前复核 SSO 开关 + 坏 cookie 安全处理）、`bdf18a2`（撤回 `49f8f16` 单例，保留有效回归）、`063214b`（本任务记录）。不重做上述修复，不加无关重构。
- C2 最终 SHA `9c7cd92` 已由主 agent 独立审查通过（npm 46/46 + 120/120；push run `47276082274`、PR run `47276088666` 均 success），并入本 feature 同步 `3e44efe` 同账号重建后旧网关令牌隔离。
- 剩余：合入 `9c7cd92` → `npm test` 全绿 → 提交 merge → 推送 PR #5 → 固定最终 HEAD 等 CI success。正式 main 合并顺序与 GHCR 决策由主 agent 处理。

### 合入结果与推送阻塞（2026-12-04 本会话）

- `5ab8861 docs(sso): record socket rotation session resume` 已推送（`origin/feat/tw-sso-oidc` 含）。
- 合入前基线：`npm test` → 112/112 node tests + smoke 120/120。
- `git merge --no-ff --no-commit 9c7cd92` 自动合并无冲突；差集复核：C2 的 `gatewayIdentityRecreated`/墓碑 `userId+at`/`findGatewayTombstone` 全部到位，`src/routes/oidc.js`、`admin-sso.js`、`sso-config.js`、`sso-users.js`、`oidc.js`、`secretbox.js` 均未被合并触碰（双方增量保留），无冲突标记。
- 合入后 `npm test` → 113/113 node tests + smoke 120/120（112 本分支 + C2 新增 gateway 回归）。
- `2ca52d9 chore(merge): merge feat/tw-backend-platform into feat/tw-sso-oidc`，父提交 `5ab8861` + `9c7cd92`，无署名尾部；`main..HEAD` 全文扫描无 co-authored-by/signed-off-by/generated with。
- **推送阻塞（非代码问题）**：`git push` 失败。直接 `git push`（schannel）→ `failed to receive handshake`；`-c http.sslBackend=openssl` → `unexpected eof while reading`；`git ls-remote` 同错。而 `gh api user` 与 `microsoft.com` 均成功，无 proxy 环境变量、`ProxyEnable=0`。两次失败均为连接期失败，远端仍停在 `5ab8861`，**无部分推送**。按“禁止 20 次自动重试”停止重试，未修改任何 git 全局/仓库 TLS 配置（`http.sslBackend=schannel` 保持原样）。
- 待主 agent 恢复 HTTPS 可达后执行：`git push origin feat/tw-sso-oidc`（推 `2ca52d9`）→ 确认 PR #5 `headRefOid=2ca52d9` → 等 push/PR 两个 run success。

### 推送完成与 CI 绿（同会话稍后）

- TLS 为间歇性故障而非硬阻塞：重试后 `git push` 成功 `5ab8861..fc4e5a7`（含 `2ca52d9` 与 `fc4e5a7`）。未修改任何 git TLS/全局配置。
- PR #5 `headRefOid=fc4e5a7`，`state=OPEN`、`draft=true`（仍为 DRAFT，是否转正由主 agent 处理）、`mergeable=MERGEABLE`。
- CI（同 HEAD `fc4e5a7`）：push run `47278560460` → `completed/success`；pull_request run `47278567001` → `completed/success`；test 20s/25s pass、docker-smoke 18s/22s pass，image/release 按设计 skip。
- 本任务可验证部分到此完成；后续正式 main 合并顺序、PR #5 转正、GHCR 公开决策均由主 agent 处理。

## 主 agent 限定审查新缺陷修复（2026-12-04）

- **缺陷**（review_backend 实证，对 `2ca52d9` 成立）：真实 HTTP 使 callback 进入上游 `/token` 等待，管理员 `PUT` 关闭 SSO 返回 200，释放 token 响应后 callback 仍 302 且 `mintedSsoCode=true`；exchange 侧已正确 403 `sso_disabled`。
- **根因**：入口 `getSsoStatus()` 检查（即 `168`）之后仍有四个异步等待：`180 discover`、`188 exchangeCode`、`200 verifyIdToken`、`212 fetchUserInfo`；随后 `227 upsertSsoUser` 建/提用户、`238` 发一次性码，均未再复核实时开关。
- `42b1d12 fix(sso): recheck sso switch after upstream awaits`：在 `identityFromClaims` 之后、`upsertSsoUser` 与发码之前重读实时 `settings.getSsoStatus()`，`disabled`/`unconfigured` 统一 `failure(...,'sso_disabled')`。同步映射与发码间无 `await`，未做无关抽象。
- **回归**：`test/helpers/mock-idp.js` 新增 `blockTokenEndpoint()`（挂起 `/token` 响应 + `tokenPending` 标记）；`test/oidc.test.js` 新例：login → block → `waitFor(tokenPending)` → `PUT enabled=false` → release → 断言 302 `/admin?auth_error=sso_disabled`、无 `sso_code`、上游 token 确实被调、`db.json` 无任何带 `ssoIssuer/ssoSubject` 的用户。
- **反证**：先红（实际 `'/admin#sso_code=HlF8...'`），修复后绿；再临时移除修复 → 该例 1/1 红，恢复后绿，确认修复真正生效。
- 验证：`npm test` → 114/114 node tests + smoke 120/120（113 + 本回归）；仅改 `src/routes/oidc.js`、`test/helpers/mock-idp.js`、`test/oidc.test.js`；bad-cookie 与 singleton 撤回未重做，C2 未重合。

## 验收框收口（2026-12-04，read-only 审查后逐项核对）

主 agent 只读审查指出：`prd.md` 验收框全部空、implement DONE 项未更新。本轮**只改记录、不改代码**，逐项按已有具体测试断言/真实 HTTP 回调/CI 证据核对：

| 验收项 | 结果 | 证据 |
| --- | --- | --- |
| mock IdP 全流程 + `user.source==='sso'` | 勾选 | `test/oidc.test.js:47`，断言 `:75-81` |
| 交换码只能一次 / 事务重放 / `next` 回落 | 勾选 | `:91`、`:111`、`:277`、`:305`、`:176` |
| 交换码 60s、事务 10min 过期 | **保留未勾** | 仅实现（`src/routes/oidc.js:24-25`、`:88`），**无任何时间推进用例** |
| 各 `auth_error` 映射 | 勾选 | `:98`、`:111`、`:157`、`:203`、`:233`、`:277`、`:305`、`:370`、`:436`、`:516`、`:622` |
| 同 email 本地账号不被接管 | 勾选 | `:390`，`ssoUser.id !== localUser.id` + 本地密码登录仍 200 |
| 仅 `clientSecretEnc`，无明文外泄 | 勾选 | `:470` 全例、`:487-488`、`:507-508`、`:597` |
| 丢 `master.key` 不崩溃 | 勾选 | `:516`（`discovery_failed` + `/api/health` 200）；日志提示未单独断言，已在 prd 注明 |
| 阶段二 SSO-only 端到端 | 勾选 | `:642`，`:688` `methods` 只剩 `sso`、`:698` `login_method_disabled` |
| `npm test` 全绿 / CI success / 无署名 | 勾选 | 114/114 + 120/120；`47282430709`/`47282438735`@`0a28fbb`；尾部扫描无命中 |

- **未勾选项唯一 Gap**：交换码/事务 TTL 到期的行为无测试覆盖。属测试缺口而非已知缺陷（常量与 `Max-Age` 均已实现）。本轮按“不改代码、不自行派发”要求保留并回报，需主 agent 决定是否另派补测。
- 所有引用行号已逐条回读核对，非标题推测。

## CI 停滞诊断与夹具修复（2026-12-04）

- **现象**：PR run `47312027517`（HEAD `8481e8a`，仅 docs 改动）的 `test` job 自 10:02:01.6 后无任何输出，直至主 agent 在 10:28:07 取消（26 分钟）。同 SHA 的 push run `47312018869` 的 `test` **21 秒 success**，可证代码本身无问题。
- **已证实的观察**：
  1. 取消后完整日志显示最后一个测试输出后无 `ℹ tests` 汇总行——node 从未退出。
  2. 日志中 `auth-gateway-sessions.test.js` 有一例 `✖`（`gateway refresh never returns tokens for a deleted or unregistered local user`，仅 190ms，**不是它挂住**）。
  3. 本地复现：全套用例打印完逐例结果后进程不退出；active-handle 转储可见存活 `ChildProcess` `{exitCode:null, killed:false}`，即某个已启动的服务从未被 stop。
  4. `t.after` 钩子 fail-fast：测试失败后，先执行的回收 hook 一旦抛错，后面注册的 `stop()` hook 被跳过，子进程泄漏并阻断进程退出。
- **未证实项**：触发那个 hook 的 **fs 异常码从未捕获**（preload 包裹 gateway-* 路径的 `renameSync`/`rmSync` 在所有观测到的运行中都是 0 次失败）。泄漏是间歇且与机器负载相关的。**因此不宣称完整异常根因已定位。**
- **修复 `2897184 test(gateway): stop servers before recycling temp dirs`**（仅 `test/auth-gateway-sessions.test.js`，不碰共享 helper/生产代码/断言）：
  - 用单一 owner `trackGateway(t, ...directories)` 取代每个用例各自混杂的 3 类 `t.after`。
  - 顺序改为：先逐个 stop 并 await 退出 → 关 mock（callback 形式 await，再 `closeAllConnections`）→ **最后**回收数据目录。
  - 重启类用例把每个已启动服务收集进同一个 `started` 列表，不靠被重新赋值的闭包变量。
  - 清理错误**不再吞掉**：收集后重新抛出（单个原样抛、多个 `AggregateError`），避免假绿。
- **验证**：该文件 12/12 通过；`npm test` 114/114 + smoke 120/120，exit 0；每次运行后 0 孤儿进程。
- **反证**：preload 强制 `recycleTempDir` 抛错 → 该次运行报 `fail 1` / exit 1 并输出 `INJECTED_CLEANUP_FAILURE`（先前会被吞成绿）。
- 证据原文保留在 `E:/MyNewProjects/Temp/azurekiln-tripwise-server-tw-sso-oidc-20261204/`（含 `EVIDENCE-ci-pr-stall-8481e8a.txt`、取消日志 `ci-run-47312027517-cancelled-full.log`）。

## 最后一个验收缺口：过期边界（2026-12-04）

prd 验收框此前唯一未勾项为「交换码 60 秒 / 事务 10 分钟过期无行为测试」。本轮**只新增测试**，不改生产代码、不加时钟 env。

- `b8c461d test(sso): cover sso code and transaction expiry`（`test/oidc-ttl.test.js`）：进程内用 `registerRoutes` 捕获真实 handler，配合 mock IdP 跑真实 login→authorize→callback 流程，仅替换全局 `Date.now` 推进时间（不真的等 60s/10min）。
- `6eef986 test(sso): advance clock before expiry and flush db`（限定 review 后修正）：事务 near-expiry 前真实执行 `clock += TRANSACTION_TTL_MS - 1` 再断言 302 且带 `sso_code`；交换码拒绝同时断言 `refresh_token` 也 `undefined`；teardown 先 `db.saveNow()` 清掉 50ms 防抖定时器，再用 `finally` 恢复 `Date.now` 并回收目录，消除回收后回写盘的 `ENOENT`。
- 覆盖：
  - 交换码：未过期可兑换；`CODE_TTL_MS-1` 仍 200；越过 `CODE_TTL_MS` 后未消费过的码也必须 400 `invalid_grant` 且 `access_token`/`refresh_token` 均为 `undefined`。
  - 授权事务：`TRANSACTION_TTL_MS-1` 时回调 302 且带 `sso_code`；另建事务越过 `TRANSACTION_TTL_MS` 后回调 302 `transaction_expired` 且重定向不含 `sso_code`。
  - teardown：`db.saveNow()` 清定时器 → `finally` 恢复 `Date.now` 并 `recycleTempDir`。
- **反证（证明测试有效）**：临时去掉 `grant.expiresAt <= Date.now()` 判定 → 交换码用例红；临时去掉 `transaction.expiresAt <= Date.now()` 判定 → 事务用例红；两次均已还原（`git diff --stat src/routes/oidc.js` 为空）。
- 验证：`npm test` → 116/116 node tests + smoke 120/120，exit 0；运行后 0 孤儿进程。
- 注：测试内 `emptyStored()` 不含 secret，需用 `secretbox.encrypt` 写入 `clientSecretEnc`，否则 `exchangeCode` 会走公共客户端分支被 mock 拒绝（`token_exchange_failed`）——这是测试建场的必要步骤，非生产改动。

## C5 集成日志暴露的夹具清理缺陷（2026-12-04）

- **证据**：`c5-merge-897a12a-npm-test-full.log:105` 出现 `[db] save failed: ENOENT ... sso-config-SrA7SO/db.json.tmp`；该次 167/167 + smoke 120 exit 0。
- **缺陷**：`test/sso-config.test.js` 的 `test.after` 直接 `recycleTempDir(tempDir)`，未先清真实 `db` 的 50ms 防抖 `scheduleSave` 定时器，目录被回收后定时器仍回写盘。
- **修复 `9996854 test(sso): flush db before recycling config temp dir`**（仅该文件）：`try { realDb.saveNow(); } finally { recycleTempDir(tempDir); }`，沿用已有失败保留 / finally 模式。未改生产代码、未改共享 helper。
- **反证**：回退到原写法 → 该文件运行会输出 1 条 `save failed`；应用修复后 → 0 条。
- **验证**：该文件单独运行 17/17，exit 0，stdout/stderr 均无 `save failed`；`npm test` 116/116 + smoke 120/120，exit 0，0 条 `save failed`；运行后 0 孤儿进程。
- **注意**：原 C5 首次 `fail 1` 的失败输出已丢失，**不能**据此说 ENOENT 解释了那次失败；本条只就“夹具清理顺序 + ENOENT 噪声”本身取证。

## 验证命令

```bash
npm test
node --test test/oidc.test.js test/oidc-client.test.js test/secretbox.test.js
gh run list --branch feat/tw-sso-oidc --limit 3
git log --format=%B main..HEAD | grep -iE "co-authored-by|signed-off-by|generated with" && echo BAD || echo OK
```

## 回滚点

- SSO 默认关闭；即使合并后出问题，`SSO_ENABLED` 不设置、面板不开启即不影响现有登录。整体可 `git revert -m 1 <merge>`。

## 2026-12-05 最终集成收尾证据

- C1–C7及公开镜像修复全部合入；C7 PR #8 head e7b0f32，push47512114399/PR47512118430双绿后no-ff合入main d15b7ef。
- 合后npm test167/167 + smoke120/120，main run47512659210 completed success（test/docker-smoke/image），无产品范围外改动。
- v1.0.0-rc.1 run47513327601：test/docker-smoke/image/release全部success；GitHub Release非draft、prerelease=true。
- 匿名GHCR核实latest/main/sha-d15b7ef同digest 22b2af3ecfe48bc2fb72f53cc385131aebeb5d7d0c6f58b98411f6f630b28a40；1.0.0-rc.1为9ff03efcca95cc1f5e76445538cced687ed1ed02a007757d6382966b14d6a4a4。两者均含amd64/arm64；rc发布未移动main/latest/sha标签。
- 本地和远端仅main，worktree仅主树，open PR为空；回收使用git worktree move，文件保存在Temp/ARecyclerBin。仓库public；GHCR public由CI只读检查与匿名拉取证明。
- 容器按C7 PRD无Docker替代验收：CI真实构建/启动/健康/UID/持久目录/Compose校验与匿名镜像拉取通过；本机未运行Compose或Watchtower --run-once。
- API21组、浏览器24张、C4 88+17与C5 68+29验收通过，独立审查通过；README/spec已更新。真实IdP参数在实际部署时由用户配置，mock IdP验收已完成。
- 全历史Conventional Commits，署名尾注0；main从未force-push。归档记录提交后继续gh run watch，最终SHA/run以主面板最后验收回报为准。
