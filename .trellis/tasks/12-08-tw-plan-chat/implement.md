# Implement: tw-plan-chat（G 线）

## 1. 授权、边界与工作树

用户已指定既有任务并要求按顺序持续执行、不等待确认；本派发是 G 线实施授权，设计按 PRD/现有接口自行落定。主功能 worktree `E:/MyNewProjects/Temp/azurekiln-tripwise-server-wt-tw-plan-chat-20261208` / `feat/tw-plan-chat`；前置基建 worktree `E:/MyNewProjects/Temp/azurekiln-tripwise-server-wt-tw-e2e-20261208` / `feat/tw-e2e`。不写主 worktree、不合入/推送 main。不改其它页面和已定接口。完整边界与契约见 design.md。

## 2. 有序步骤

- [x] 检查两 worktree status/diff/log；都是干净状态，无遗留改动。
- [x] 检查 Pi 环境：newapi/gpt-6.1-sol，thinking=max。
- [x] 全文读完 AGENTS/workflow、web/、src/（含 schema）、test/、docs/、.trellis/spec/、任务全部文件；排除 lock/图片/生成物。
- [x] 全文读完聊天参考 App.vue、components/*.vue、style.css；只借鉴聊天交互/动画。
- [x] 查 git log --grep=fix 与 AI 相关历史/现有测试；保留会话刷新代数、SQL 写入/排序、转义、单次提交保护。
- [x] feat/tw-e2e：精确 pin @playwright/test 1.65.2、生成匹配 lock、顶层 *.spec.js、PostgreSQL e2e job、应用+AI stub 与 readiness、首页/密码登录/admin 冒烟，390/1280 light/dark。
- [x] 提交推送 Playwright：4c3cfb4；开独立 PR #16。
- [x] 跟踪 e2e CI：47909086655 / 47909109234 全绿（两数据库、Chromium、docker-smoke）；PR #16 待主调度新会话审查/合 main。
- [x] 写 design.md 与本 implement.md，明确接口/字节限制/错误/状态/手机/动画/回退。
- [x] 配置 implement/check jsonl，校验/激活既有任务（TRELLIS_CONTEXT_ID=PI_SESSION_ID）；计划提交 de9d32d。
- [x] 前置合并 feat/tw-e2e 到功能分支：77238ef；#16 尚未合 main。
- [x] 测试先行提交：8819c3c，test/ai-plan-chat.test.js、test/ai-web.test.js、e2e/ai-plan-chat.spec.js 和扩展 stub。
- [x] 实际红 run 47911560564，postgres/mysql 新接口 404（期望401/200/400/413），AI VM 缺少 history/演示接口；Chromium 20新用例失败（统一 chat-msg 尚不存在），4基线冒烟通过。
- [x] 后端小步：e8c70c3 已推，run 47914134233 跑中；新增 plan-chat/上限/用户在途保护，旧契约保留。
- [x] 前端：52606ab 统一聊天/当前方案/保存与错误保留，f5fe448 修测试文本比较；d900559 修独立审查的会话/键盘/动画边界。
- [x] 演示多轮：52606ab + d900559，clone 当前方案、保留其它活动，支持中文十一至十四与拒绝越界。
- [x] 初始功能全绿 f5fe448 /47916007355；审查修复后6dc8e8b /47938492916（push）与47938505746（PR）全绿，均为两数据库/Chromium/docker-smoke。
- [x] 功能 PR #18 已开；此前独立新 Pi 全仓+两个 PR diff 审查发现6项，完整记录 review.md；5项已修，image门禁在本次派发获得补充授权。
- [x] 轮换新会话重新全文阅读规则、web/src/test/docs/spec/task 和聊天参考，模型 newapi/gpt-6.1-sol/max；无遗留改动，0567a82 的 push47941228862 / PR47941238966 均 completed success。
- [x] 两分支 merge origin/main@9a8044c：e2e d00dc39，功能3784116，均无冲突并已推送；保留 fix/ci-measure 的递归测试收集与耗时输出。
- [x] #16 门禁回归先行：006f178 只新增顶层 test/ci-workflow.test.js；红 run47970495513 /47970504196 均 completed failure，两数据库唯一失败为 image缺e2e断言，Chromium与实际清理成功。
- [x] 确认红证据后 #16 单行修 image.needs 为 [docker-smoke, e2e]：539ba82 已提交推送，push47971174151 / PR47971180966 均 completed success，两数据库/Chromium/docker-smoke与fixture清理全绿。
- [x] 已单独输出 `READY tw-e2e: #16 head 539ba82526e5f48c7c22c8457b2052d1630765b6 CI 47971180966`，交 Claude 安排新会话审查，继续集成。
- [x] 将修好的 feat/tw-e2e@539ba82 合到 feat/tw-plan-chat：26d4407（前置记录478917d），仅带入image依赖与回归测试，无冲突；push47972600739 / PR47972603509 completed success。
- [ ] Claude 安排 #16/#18 最新新会话审查；当前尚未收到反馈，旧审查6项均已解决。意见到达优先修，G不自行合main；此项为主调度合并门，不伪报已完成。
- [x] 全范围 diff/spec 合规检查：相对origin/main仅G文件、授权的CI行/测试及本任务记录；无死代码/调试输出/凭据/产物。两worktree干净，分支提交无署名尾注；CI语法检查与实际两数据库/浏览器/docker均绿。
- [x] 结论/新契约保存本任务；共享 .trellis/spec 非G拥有，建议主调度在container-deployment.md同步image.needs=[docker-smoke,e2e]，在frontend/directory-structure.md移除“无浏览器runner”旧描述并记录顶层e2e/*.spec.js与CI-only命令；不越权编辑。
- [x] G可验证交付范围已完成：两个PR存在、最新代码CI绿、红→绿证据和恢复点已保存；回报只表示分支交付，不表示最新新会话审查或main集成完成。

## 3. CI 与证据

本机只读/编辑/git/依赖 lock 生成，**没有运行测试或构建**。验证由 GitHub 执行。

| 阶段 | 提交 | run | 状态/证据 |
|---|---|---|---|
| 基线 main | 2416396 | 47904904452 | completed success，postgres/mysql/docker/image 绿（gh 已查） |
| Playwright 基建 | 4c3cfb4 | 47909086655 / 47909109234 | completed success；两数据库/e2e/docker-smoke 绿 |
| 新接口/前端红测试 | 8819c3c | 47911560564 | completed failure；两数据库新接口404，AI VM/演示缺失，Chromium新界面缺失 |
| 后端实现 | e8c70c3 | 47914134233 | 新接口test文件通过，UI未提交时总run失败/随后取消 |
| 功能实现绿 | f5fe448（实现52606ab） | 47916007355 /47917162178 | completed success，24 browser cases |
| 审查回归红 | 71cd1db | 47936796448 | 两数据库演示11天误改、四项目Enter焦点/同账号重登失败 |
| fixture回归红 | e2b1a36 | 47936787576 | gracefulShutdown undefined，4 baseline smoke通过 |
| fixture修复绿 | 7271dce +7c53cac | 47938476659 /47938487917 | completed success，真实清理检查通过 |
| 独立审查修复后绿 | d900559 +merge6dc8e8b | 47938492916 /47938505746 | completed success，两数据库、32 AI/smoke +4 config browser cases、docker-smoke；当时发布门禁待授权 |
| 交接提交最终绿 | 0567a82 | 47941228862 /47941238966 | completed success，已在新会话用gh复核 |
| 同步main后功能基线 | 3784116 | 47970630044 /47970638622 | completed success；含origin/main@9a8044c的递归测试与耗时输出 |
| image门禁回归红 | 006f178 | 47970495513 /47970504196 | completed failure；postgres/mysql唯一失败是ci-workflow.test.js:18缺e2e依赖，e2e及真实清理通过 |
| image门禁修复绿 | 539ba82 | 47971174151 /47971180966 | completed success；两数据库、8个foundation Chromium/config用例、实际fixture清理、docker-smoke；image/release按feature事件跳过 |
| 门禁集成功能绿 | 26d4407（记录478917d） | 47972600739 /47972603509 | completed success；两个数据库各40文件+120 smoke、Chromium36/36与真实清理、docker-smoke；未执行main/tag发布 |

命令（在相应工作树执行）：

```powershell
git diff --check
git status --short --branch
git log --oneline origin/main..HEAD
git push -u origin feat/tw-e2e # 或 feat/tw-plan-chat
gh run list --branch feat/tw-e2e --limit 5
gh run list --branch feat/tw-plan-chat --limit 5
gh run view <id> --log-failed
gh workflow run CI --ref feat/tw-plan-chat
gh pr create --base main --head feat/tw-plan-chat
```

CI 执行命令（**不可本机运行**）：`bash scripts/ci-backend.sh`（两数据库）、`npx --no-install playwright install --with-deps chromium`、`npx --no-install playwright test`。Playwright outputDir 在系统临时目录；不留 .test-runtime/、data/ 或日志。

## 4. 验收清单

- [x] 接口鉴权/非法形状与角色/长度/字节/历史条数上限、上游非2xx/坏JSON/非法方案/超时、并发释放、locale、旧接口兼容。
- [x] 生成→第二天博物馆→再改第一天咖啡馆，未改天数保留；保存后行程页第二天仍为博物馆且第一天为咖啡馆。
- [x] 上游错误与不合法结果都只追加错误，旧方案留存；发送中禁止重复/编辑/保存；重试动作已实现。
- [x] 390px 对话/方案切换走完同一保存流程；1280px 左右两栏；两主题无横向溢出/页面异常。
- [x] 离线 ?demo=1 多轮与保存不访问模型，原生成/手动编辑/保存功能仍可用。
- [x] 新消息动画标记一次性清理、reduced-motion沿用全局规则、滚动不抢阅读、Enter连续两轮回归通过、既有IME判据保留。
- [x] #16/#18均已开并有此前独立新会话审查记录；原G内5项已修，image门禁现已获补充授权并用真实红run证明后修复539ba82；最新审查由Claude安排。

## 5. 关键约定与恢复点

- 当前任务 in_progress，计划与 manifests 已提交并通过 task.py validate/start。当前会话指针使用 TRELLIS_CONTEXT_ID=$env:PI_SESSION_ID。
- E 线补充：G 删除 AI 的成功模型文字/状态圆点，仅保留错误/不可用操作提示；E 不碰 AI 函数。G 不切换到 tw-four-targets。
- 旧方案是客户端唯一当前真相；后端不保存对话，不改 trip schema；方案只有 destination/title/overview/days；最多14天、60活动、每天8，note300、overview1000，时间严格HH:mm。
- 新端点 /api/ai/plan-chat；body message/locale/history/itinerary，返回 reply/itinerary/model。history20条/24KiB，当前方案128KiB，总请求256KiB，上游512KiB；错误 ai_context_too_large/ai_busy + 旧 AI 错误码。
- 手动编辑现有 overview textarea=2000 与后端1000冲突，G 线修在 AI 编辑区并加回归，不放宽后端 schema。
- api.js 的 send 已处理 session_changed；不要改认证存储/刷新逻辑。AI 页需抛弃跨登录的旧 completion，防迟到响应污染。
- 首次 git fetch 看到 origin/main 前进到 a9cc593（新增其它任务文档），没有本线产品变化；主线由调度合并。
- 依赖 npm install --package-lock-only --ignore-scripts，只生成锁文件，不安装/跑测试，不读锁内容。
- 原会话轮次自检79（2026-12-08 06:43）；接近100需换新会话，下一任先读本文件/design/review。不要把文件读取截断当全文：read限制50KB，需从实际截断行继续（每call limit≥2000）。
- 恢复时功能head0567a82、e2ehead7c53cac；其CI均已核实全绿。两分支已合9a8044c（功能3784116、e2ed00dc39），最终代码头功能26d4407、e2e539ba82且各自push/PR均绿（见上表）。后续本记录提交只含任务文档，但仍需通过gh确认最新head CI。PR#16/#18仍OPEN，不清理实现worktree/分支，留主调度审查/合并，不归档任务。
- 2026-12-08 新派发明确授权 G 修改 #16 现有 image.needs 并加顶层 node:test 回归；旧的“只许改e2e job”边界就这一处被补充授权取代。不改其它CI job、共享页面、schema或认证接口；两个PR仍需Claude安排最新审查。
- 新发现的防重复约定：登出/认证丢失前替换完整AI对象，不能仅清result/messages；发送采用readonly保焦点，动画标记必须清掉；中文日序解析失败不得默认第1天；Playwright需gracefulShutdown并实际验证清库。
- 共享spec未编辑（非G拥有），上条契约交主调度落spec；task review.md完整保存新会话bug审查证据。
- 新轮换规则（用户2026-12-08）：上下文接近约700k tokens时，先将进度与关键约定保存到本implement.md并提交推送，再单独输出 `ROTATE tw-plan-chat: <进度>`，由Claude开新会话；100轮/断流/429等原规则继续适用，不等到网关524或CPU过载后才保存。

## 6. PR #18 新独立审查 P2 修复（2026-12-08）

本节覆盖旧 Claude 调度快照：协调者现为 Codex `wA8:p9`，Claude 已关闭。本次为实现修复，不是独立复审；仍不得合并或推送 main。本节与本任务 journal 由本次 owner 更新，其它任务/共享 spec 不主动编辑。

- [x] 新 Pi 会话 `01a25453-4d49-7054-aa05-1897ed654994` 实测 `newapi/gpt-6.1-sol` / max；指定 worktree、分支与起点 `9d3c4d3b42c6ce4af742cb04272c7ce53352dfc6` 干净。
- [x] 本会话重新读完 AGENTS、两 manifest 引用→PRD→design→implement、三个活跃任务及所有相关归档契约、全部应用 src/web/scripts/config/docs/test/e2e、15 份 specs 和完整 PR 非 lock diff。初始逐文件报告 202 路径，127 个当前应用/spec/docs 必需路径无缺口；大文件按范围续读。报告（含实际 read 范围与 SHA256）：`E:/MyNewProjects/Temp/azurekiln-tripwise-server-handoff-20261208/fix18/reading-inventory.md`。合 main 后新增/变更两份 spec 与父 handoff 亦已完整读。
- [x] 用 gh 核实获批 main `3f8bb7c68bd558d72f5e1ec867bae755d417c111` 的 CI `47987778976` completed success；两库/Chromium/docker-smoke/image success，release 非 tag 跳过。只合该 SHA：`fc6964af4ae5ba1504e7605db68b1c6ffb7225c8`，无冲突、无共享 harness 变化。
- [x] tests-only `0d2c711d7a73b60e91311fd96d88921c1aa60392` 先推：仅 `test/ai-web.test.js`、`e2e/ai-plan-chat.spec.js`。实际红 push `48005729719` / PR `48005737679`：两个数据库唯一失败文件 ai-web，9项/天、14天112项、超长文本与博物馆/咖啡馆/加一天派生标题六个反例失败；新8个浏览器用例在首轮无法生成失败，旧36个通过，实际清理通过。docker-smoke 因双库失败跳过，不伪报已跑。
- [x] 确认红后独立产品 fix `30253c15a4e9bc08a08591e62ca4c5182fd7052a`：仅 api.js 的 plan-chat 专用派生路径，新增 demoPlanItinerary，限制 title/overview/activity title/note；每天最多8、总量60，并为后续每天保留至少一项；续聊新增标题留出固定文字空间。严格输入/结果校验不放宽；共用 demoItinerary、旧 itinerary/chat API、管理目录、后台/schema、页面布局/文案/入口与手动编辑均不改。
- [x] 代码绿 push `48008547322` / PR `48008556913` 均 completed success、精确 head 为上述 fix：两库各40测试文件及120 smoke全过，Chromium44/44（390/1280、light/dark）、实际fixture清理、docker-smoke success；feature image/release skipped。原tests-only回归原样保留，未用force点击、跳过或禁用测试。
- [x] trellis-before-dev 与静态 trellis-check：全范围契约/复用/鉴权/逃逸/大小上限/错误保留/旧功能检查；`git diff --check`、自有文件暂存、提交无尾注与产物检查通过；本机未跑测试、构建、安装、打包或浏览器。
- [x] Spec 更新判断：目录与方案不是同一约束；转换必须在专用生成边界限长限量，不能放宽输入验证或改共用生成器。共享 spec 非授权文件，契约保存在本节，交协调者按需落入 frontend/connection-auth-admin.md；本轮不越权改 spec。
- [ ] 本节/本任务 journal 的最终记录提交推送后，核实该最终 full SHA 的 push 与 PR 两库/Chromium/docker-smoke 全绿，再回报 DONE（最终 run 写临时 handoff，避免文档追逐 SHA）。
- [ ] Codex 安排 fresh Pi 全仓+最终 PR diff 独立复审；本轮修复/静态自检不代替复审，不自行合 main、归档或清理其它分支/worktree。

防重复契约：只对初次目录派生新对象裁剪，文本上限按既有 UTF-16 单元；总量裁剪须预留每一天至少一项、连续 dayIndex；修改当前方案时只限制新构造标题，不裁剪其它手动编辑字段；120 单元目的地仍合法，但派生活动标题必须包含“博物馆/咖啡馆”或“自由探索”且不超过120。旧 `/api/ai/itinerary` 的9项、112总量和长文本结果保留既有行为，由同一回归断言。非法输入仍400，不用输出规范化掩盖错误。
