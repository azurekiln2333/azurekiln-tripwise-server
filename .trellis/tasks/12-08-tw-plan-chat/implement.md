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
- [ ] 前端小步：统一聊天/当前方案，历史窗口、错误保留与重试、IME/焦点/滚动、新消息动画、手动编辑及保存；不触碰 E 线其它页面。提交/推送。
- [ ] 演示多轮：只修改 AI 演示处理，clone 当前方案，保留其它活动；提交/推送。
- [ ] CI PostgreSQL/MySQL 全部 node:test + smoke、Chromium 四项目全部绿；不本地测试/构建。
- [ ] 开 tw-plan-chat PR（base main），新 Pi 会话全仓+PR diff 仅 bug 审查，按 file:line 汇总；修每个真实 bug，先测试红再实现绿。
- [ ] 最后全范围 diff/spec 合规检查，无非拥有文件/死代码/调试输出/产物/凭据；记录最终提交、PR、run。
- [ ] 结论/新契约保存本任务；共享 .trellis/spec 超出拥有范围时向主 agent 提供建议，不越权编辑。
- [ ] 回报 `DONE tw-plan-chat: PR #... / commits / CI run / notes`；若基础设施确实无法恢复，保存进度后 `BLOCKED`，不伪称完成。

## 3. CI 与证据

本机只读/编辑/git/依赖 lock 生成，**没有运行测试或构建**。验证由 GitHub 执行。

| 阶段 | 提交 | run | 状态/证据 |
|---|---|---|---|
| 基线 main | 2416396 | 47904904452 | completed success，postgres/mysql/docker/image 绿（gh 已查） |
| Playwright 基建 | 4c3cfb4 | 47909086655 / 47909109234 | completed success；两数据库/e2e/docker-smoke 绿 |
| 新接口/前端红测试 | 8819c3c | 47911560564 | completed failure；两数据库新接口404，AI VM/演示缺失，Chromium新界面缺失 |
| 后端实现 | e8c70c3 | 47914134233 | 跑中（前端仍未提交） |
| 功能实现绿 | 待填 | 待填 | postgres/mysql/e2e 全绿 |
| 独立审查后 | 待填 | 待填 | 修 bug 后所有检查绿 |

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

- [ ] 接口鉴权/非法形状与角色/长度/字节/历史条数上限、上游非2xx/坏JSON/非法方案/超时、并发释放、locale、旧接口兼容。
- [ ] 生成→第二天博物馆→再改第一天咖啡馆，未改天数保留；保存后行程页第二天仍为博物馆且第一天为咖啡馆。
- [ ] 上游错误与不合法结果都只追加错误，旧方案留存，可重试；发送中禁止重复/编辑/保存。
- [ ] 390px 对话/方案切换走完同一保存流程；1280px 左右两栏；两主题无横向溢出/页面异常。
- [ ] 离线 ?demo=1 多轮与保存不访问模型，原生成/手动编辑/保存功能仍可用。
- [ ] 新消息动画只作用新消息、reduced-motion、滚动不抢阅读、键盘/IME。
- [ ] #16 与功能 PR 都已开，新会话审查无未修真实 bug。

## 5. 关键约定与恢复点

- 当前任务 in_progress，计划与 manifests 已提交并通过 task.py validate/start。当前会话指针使用 TRELLIS_CONTEXT_ID=$env:PI_SESSION_ID。
- E 线补充：G 删除 AI 的成功模型文字/状态圆点，仅保留错误/不可用操作提示；E 不碰 AI 函数。G 不切换到 tw-four-targets。
- 旧方案是客户端唯一当前真相；后端不保存对话，不改 trip schema；方案只有 destination/title/overview/days；最多14天、60活动、每天8，note300、overview1000，时间严格HH:mm。
- 新端点 /api/ai/plan-chat；body message/locale/history/itinerary，返回 reply/itinerary/model。history20条/24KiB，当前方案128KiB，总请求256KiB，上游512KiB；错误 ai_context_too_large/ai_busy + 旧 AI 错误码。
- 手动编辑现有 overview textarea=2000 与后端1000冲突，G 线修在 AI 编辑区并加回归，不放宽后端 schema。
- api.js 的 send 已处理 session_changed；不要改认证存储/刷新逻辑。AI 页需抛弃跨登录的旧 completion，防迟到响应污染。
- 首次 git fetch 看到 origin/main 前进到 a9cc593（新增其它任务文档），没有本线产品变化；主线由调度合并。
- 依赖 npm install --package-lock-only --ignore-scripts，只生成锁文件，不安装/跑测试，不读锁内容。
- 当前 G 会话工具轮次未达100；到达上下文/会话限制或429/断连，先更新本文件/journal 再按主调度开新会话重派；不主动丢弃已读契约。
