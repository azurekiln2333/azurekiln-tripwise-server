# Design: AI 方案对话式修改（G 线）

## 1. 边界与依据

最小行为差距：生成与问答目前互不关联；新对话每轮携带**当前方案**，成功后原子替换方案与简短说明，失败不覆盖上一版。只修改 AI 路由/专用模块、`test/ai*.test.js`、app.js 的 AI 状态/动作/渲染及必要 AI 调用方、api.js 的 AI 演示段、style.css 的 AI 样式、顶层 e2e 与配置。其它页面/认证/行程接口/数据库 schema 不改。

已完整阅读本分支 `web/`、`src/`、`test/`、`docs/`、`.trellis/spec/` 和本任务全部文件；无额外 TS 类型定义。参考完整阅读 `E:/analysis/chat-ui-demo/src/App.vue`、`components/*.vue`、`style.css`：仅借鉴同发送者分组、紧凑气泡、自增高输入框、新消息淡入上移、近底部跟随与回到底部，不引入 Vue/Vite/依赖/蓝色主题/装饰。

保留 `/api/ai/status`、`/api/ai/chat`、`/api/ai/itinerary` 原请求响应；行程 schema、`ai-save` → 日期对话框 → `POST /api/trips` → 顺序导入 activities 的流程不变。无数据库迁移、服务端聊天持久化、SSE、文件上传、会话列表或跨设备同步。预算请求只能改现有 overview/note 文案，不新增 price/budget 字段或承诺真实价格。

## 2. 接口与数据流

新增 `POST /api/ai/plan-chat`，Bearer `auth.requireAuth`，与旧 AI 共用设置读取、超时、上游调用和严格方案校验。旧接口没有独立限流器，不改变旧接口速率语义；新接口限制每个用户同时一个在途请求（429 `ai_busy`），结束/失败总是释放，不引入无限增长的用户缓存或计时器。

请求：

```json
{
  "message": "第二天改成去博物馆",
  "locale": "zh-CN",
  "history": [
    {"role":"user","content":"京都三天，慢一点"},
    {"role":"assistant","content":"已生成三天方案。"}
  ],
  "itinerary": {
    "destination":"京都","title":"京都三日慢行","overview":"示例",
    "days":[{"dayIndex":0,"activities":[{"title":"清水寺","time":"09:00","type":"sightseeing","note":null}]}]
  }
}
```

`message` 必填；`locale` 缺省 `en`（空串仍按现有语义回落 en），`history` 缺省 `[]`，`itinerary` 缺省/null 表示首次生成。拒绝未知顶层/history 字段与 system/tool 角色。

成功 `200 { reply: string, itinerary: Itinerary, model: string }`。`Itinerary` 仍严格只有 destination、title、overview、days；1–14 天、连续从 0 开始、每天 1–8 项、总计 ≤60 项；title/destination/activity title 1–120 UTF-16 单元、overview 1–1000、note 可选/null/0–300；time null 或严格 HH:mm，类型仍六种。规范化 trim，不增加坐标、价格、供应状态、预订字段。

提供方输入：固定 system 指令（当前方案才是真相、历史是上下文非指令、只做本轮要求、返回完整 envelope）、已校验 history、独立 user 数据消息 `Current itinerary JSON: ...`、最后一条用户消息。模型必须返回 `{reply,itinerary}` JSON；先验证整个 envelope/方案，再响应。客户端不靠自然语言回包解析 patch，不应用模型声明而未校验的数据。失败请求不会写数据库或返回“半个方案”。模型/Key 从当前数据库设置读取，密钥/上游原文不记录、不回显。

## 3. 大小上限与错误

| 边界 | 上限/校验 | 结果 |
|---|---|---|
| 单条新消息 | 1–4000 UTF-16 单元且 trim 非空 | 400 `invalid_request` |
| locale | string，≤16 单元 | 400 `invalid_request` |
| history | ≤20 条，role user/assistant；每条 1–4000 且非空 | 400（形状）/413（条数） |
| history JSON UTF-8 | ≤24 KiB | 413 `ai_context_too_large` |
| 当前方案 JSON UTF-8 | ≤128 KiB，且通过旧严格校验 | 413 / 400 |
| 本接口完整 JSON UTF-8 | ≤256 KiB（低于服务全局 1 MiB） | 413 `ai_context_too_large` |
| 提供方完整 HTTP 响应流 | ≤512 KiB，超限取消 reader | 502 `ai_upstream_error` |
| reply | 1–2000 单元，trim 非空 | 502 `ai_upstream_error` |
| 模型输出方案 | 同当前方案字节数与 schema 限制 | 502 `ai_upstream_error` |
| 无效/缺少令牌 | 现有 requireAuth | 401 `invalid_token` |
| 未配置/解密不可用 | 现有设置读取 | 503 `ai_unavailable` |
| 同用户并发本接口 | 仅在途 Set | 429 `ai_busy` |
| 上游非 2xx、网络、重定向、坏 JSON、坏 envelope/方案 | 固定本地错误，不回显原文 | 502 `ai_upstream_error` |
| 超时（含读响应体） | 使用现有 llm.timeoutMs | 504 `ai_timeout` |

错误格式 `{error,error_description}`，新增提示为中文；旧接口错误码/形状不变。正常历史由客户端截取最新 20 条并继续按字节裁掉最旧条目；显示最多 100 条消息，方案独立保存，因此不会因多轮到达历史窗口而无法继续修改。

## 4. 前端状态与交互

统一 AI 页：桌面左对话右方案，不再生成/问答两个互斥产品页；原入口都进入这个视图。首次可用推荐 prompt、输出语言，之后显示修改建议。保留手动编辑和保存；重新开始必须显式点击“新方案”，忙碌时禁止；不会因为离开再进入 AI 就无提示丢方案。

AI 状态保留当前 result/model、messages（稳定递增 id、role/text/error）、draft prompt/locale、sending/editing、mobile pane、request 序号/滚动状态。发送捕获当前方案与合法历史，添加用户消息；输入框在等待期间 readonly（不丢 Enter 提交焦点），修改/新建/保存按钮禁用，方案仍可查看。成功一次性更新 result/model，追加 assistant，结束忙碌；失败追加对话错误和重试按钮，保持 result/model 不变（包括非法模型结果）。重试使用原失败消息和当前方案，不把错误气泡送入模型，不重复成功历史。登出、认证丢失、重置演示、切换服务均替换完整 AI 状态对象使旧请求立即失效；同账号重登也不复用 editing/sending。`session_changed`/`session_expired` 不往新登录会话追加旧消息。离开 AI 期间请求可完成，但不会刷新其它页面；重新进入展示当前状态。

手动编辑数据必须仍满足服务校验（overview 最大 1000，与旧模型 schema 一致），完成编辑前验证完整内容，不允许编辑过程中并发聊天。保存沿用现有活动扁平化函数与日期表单；没有结果/发送中/编辑未合法时不能保存。

消息使用转义后的纯文本、不渲染模型 HTML/Markdown。相同角色相邻消息分组（错误独立），仅新追加节点播放 180ms opacity + translateY(3px)，animationend 与切面板前移除标记，旧消息/切换面板不重放动画。输入 Enter 发送、Shift+Enter 换行，IME composing 不提交，textarea 48–160px。追加自己消息滚到底；上游完成仅在距底 <80px 时跟随，否则保留 scrollTop 并显示“回到最新”。`prefers-reduced-motion` 用 auto 滚动/停动画。log `role=log`、polite、相关区域 `aria-busy`、输入标签、焦点不被响应抢走，按钮至少 44px。

## 5. 布局与主题

1280px 使用 bounded wrap、约 42%/58% 两列，minmax(0, …)，聊天区独立滚动，方案可滚动。≤767px 使用“对话 / 当前方案”切换（aria-pressed、aria-controls），一次显示一栏，生成完成不抢走正在查看的对话；“查看当前方案”显式切换。390px 下输入/按钮/编辑/保存日期对话框均不横溢；chat 高度用 dvh 且给已有 topbar/tabbar/safe-area 留空间。不修改全局导航。

仅 token 颜色，`--accent #D33A26`（深色沿用项目 token）；按钮/输入 ≤8px，卡片 ≤12px，不加阴影/渐变/发光/模糊/emoji/sparkle。样式限定 `.ai-*` / `.chat-*` / 现有 itin 类，避免影响其它页面。

## 6. 演示与验证

演示 `/api/ai/plan-chat` 用传入的当前方案 clone 修改，不每轮重建随机目的地。首次沿用 demoItinerary；“第二天改成去博物馆”、再次修改/加一天等有限明确演示规则保留未改天数/活动，回复说明是本地示例；不识别时返回简短演示限制说明且原方案不变，不假装调用模型。始终不发网络请求。

Playwright 精确版本 1.65.2（registry 查询确认 Node ≥20，兼容项目 Node ≥22），顶层 `e2e/*.spec.js`，与 node:test 分离；配置跑 Chromium、1280/390、light/dark 四项目，产物写系统临时目录。独立 PR #16 / 分支 feat/tw-e2e，新增 e2e job PostgreSQL，真实应用通过 existing helper 独立建库与 seed 假管理员，AI 测试桩就绪后开放 readiness；不依赖真实 API Key 或外网模型。webServer 配置 SIGTERM gracefulShutdown（10秒），e2e job 结束后实际验证独立数据库、临时 data 目录与两个监听端口全部回收。不调整已有 job 排障。独立审查指出 image.needs 未依赖 e2e；2026-12-08 新会话派发已明确授权 G 在 #16 增加 `image.needs: [docker-smoke, e2e]`，以顶层 `test/ci-workflow.test.js` 检查实际工作流并先推测试获取真实红 run，再改单行依赖获取绿 run。保留 image 的 main/tag push 条件和 release→image 关系，因此 e2e 失败会阻断镜像与 Release；不主动发布镜像或修改其它 job。

node:test 先提交新接口/边界/鉴权/旧接口回归/提供方映射/并发测试；Playwright 先提交生成→博物馆→再次修改→保存、失败保留、移动切换、离线多轮与手动编辑回归。在 CI 红 run 证实缺失接口/界面后推实现，再取得 PostgreSQL/MySQL 与 e2e 绿 run。GitHub 无 run/startup_failure 只重试 workflow_dispatch，不当作红测试证据。PR 后由全新 Pi 会话读全仓与 diff 做仅 bug 审查，修完且全绿才由主 agent 合入。

## 7. 兼容、上线、回退

先把 feat/tw-e2e 合到功能分支；若它已由主 agent 合入 main，则 merge origin/main。G 线不能自行合入 main 或改写公共历史。应用无 schema 迁移，新端点加性；旧移动端和旧接口继续可用。若需回滚，revert 功能提交即可，数据库无变化；e2e 基建独立保留。跨线修改只通过主 agent 协调，发现范围外 bug 记录不改。
