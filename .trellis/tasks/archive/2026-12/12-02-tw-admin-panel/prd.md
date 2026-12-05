# C5 管理面板接入真实管理 API

> 父任务：`../12-02-tripwise-web-platform/`。契约以父 `design.md` §6（管理 API 与形状）、§5（登录方式与防锁死）、§8（前端契约、文件归属、视觉约束）为准。执行者：pi-4（`tw-pi-4`，`w7N:p6`）在 **C6 完成后**接手；worktree `../tripwise-wt/tw-admin-panel`，分支 `feat/tw-admin-panel`。依赖：C2 已合并（管理 API）；C3 合并后接入 SSO 设置端点；C4 合并后删除 api.js 中的 `TW.sso` 块。可在 C2 合并后立即开始，SSO 表单先按契约开发。

## Goal

`/admin` 成为真正的管理后台：管理员登录后管理用户、行程、目的地，配置登录方式（含“只保留 SSO”）与 SSO 提供方，查看 AI 状态与操作记录；非管理员无法进入。

## 文件归属（只改这些）

`web/admin.html`、`web/assets/admin.js`、`web/assets/admin.css`，新增 `web/assets/admin-api.js`；在 C4 合并后删除 `web/assets/api.js` 中 `const SSO_KEY … const sso = {...}` 块及导出里的 `sso`（只删这一处）。新增 `test/web-admin-api.test.js`、`docs/admin-panel.md`。

## Requirements

1. `admin-api.js`（在 api.js 之后加载）：`TW.admin = { overview, users: { list, create, update, remove }, trips: { list, get, create, update, remove }, destinations: { list, create, update, remove }, settings: { get, updateLoginMethods, updateSso, testSso }, events: { list } }`，基于 `TW.get/post/put/del`，query 用 `URLSearchParams` 构造（空值不传）。演示模式（`TW.conn().mode === 'demo'`）下 users/trips/destinations/overview 适配 `TW.demoAdmin`（转换成 AdminUser/AdminTrip 形状），settings/events 返回 `ApiError(0, 'demo_unsupported', '离线演示不支持此项设置')`。
2. 进入流程：`TW.connect()` → `TW.finishSsoReturn()` → 无会话显示登录卡片（按 `TW.authConfig().methods` 渲染，与前台规则一致，SSO 按钮 `TW.ssoLogin('/admin')`，账号密码登录调用 `TW.login`）→ `TW.me()`：`role !== 'admin'` 显示“当前账号没有管理员权限”空状态（含“返回前台”“退出登录”）；`offline` 显示连接错误与重试。只有管理员才渲染侧栏与数据。
3. 顶栏：显示当前管理员昵称、“退出登录”；徽标“本地演示”只在演示模式显示；去掉“演示数据仅保存在当前浏览器”等演示文案（演示模式下保留）。
4. 概览：`/api/admin/overview` 的指标卡、最近行程、目的地分布图（保留现有 SVG 条形图）、需要关注（SSO 未配置/已开启但未完全配置、账号密码登录状态、草稿目的地、停用账号）、最近操作。
5. 用户：搜索、角色/状态筛选、分页（20/页）；新增（账号、昵称、初始密码、角色）、编辑（昵称、角色、停用、重置密码——可选，留空不改）、删除确认（说明级联后果）；显示来源（账号密码/网关/华为/SSO）、最近登录、行程数。服务端 409 `conflict`（自我保护、最后管理员）显示中文原文。
6. 行程：搜索、状态筛选、分页；详情（基础字段 + 各子项数量 + 归属）；编辑基础字段（标题、目的地、起止日期、预算）与转移归属（按账号搜索选择用户）；删除确认。
7. 目的地：含草稿的列表、发布状态筛选；新增/编辑（id 仅新增时可选填、名称、地区、简介、最佳季节、建议天数 1–14、标签逗号分隔 ≤ 8、亮点每行一条、每日安排每行一天且用“；”分隔活动、发布开关）；删除确认（说明收藏会被清理）。字段校验与服务端一致，服务端错误映射到字段。
8. 接入设置：
   - **登录方式**：账号密码、注册、华为三个开关，旁边显示“实际生效”状态与原因（如“服务端未配置华为凭据”“网关模式需配置注册地址”）；保存调用 `PUT /api/admin/settings/login-methods`，409 `lockout_risk` 在面板内显示服务端中文说明。
   - **SSO 提供方**：开启、显示名称、Issuer、Client ID、Client Secret（密码框；已保存时占位“已保存，留空不修改”，可勾选“清除已保存的密钥”）、Scope、回调地址（只读，来自 `settings.callbackUrl`，带“复制”按钮；可展开“自定义回调地址”覆盖）、自动创建用户、允许的邮箱域名 / 管理员 Subject / 管理员邮箱（每行一条）。按钮：“测试连接”（`POST /sso/test`，显示 issuer 与端点或错误）、“保存”、“撤销修改”。
   - **只保留 SSO 登录引导**：步骤清单 1 配置并测试 SSO → 2 开启 SSO → 3 用 SSO 登录一个管理员账号（检测：`users?role=admin` 中存在 `source === 'sso'` 且未停用）→ 4 关闭账号密码登录与华为登录。每步显示完成状态；第 4 步前置不满足时开关保存前即给出提示（最终以服务端 409 为准）。附应急说明：`FORCE_PASSWORD_LOGIN=1` 或 `node scripts/grant-admin.js <账号>`。
   - **AI 服务状态**：来自 `settings.ai`（已配置/模型/接口主机），不再依赖前台会话。
9. 操作记录：新导航项，`/api/admin/events` 列表（时间、操作者、动作中文名、对象、描述），“加载更多”用 `before` 游标。
10. 交互与视觉：保持参考 admin.css 风格；表单错误摘要 + 字段错误；所有破坏性操作用页面内确认对话框（不用 `confirm()`）；列表加载/空/错误三态；移动端侧栏可折叠；遵守前端 spec（小圆角、无阴影、无渐变、无 emoji、中文）。
11. 测试：`test/web-admin-api.test.js` 复用 C4 的 `test/helpers/web-sandbox.js`（若 C4 尚未合并则先在本分支创建同名文件，合并时以 C4 版本为准）加载 api.js + admin-api.js，断言各方法的 HTTP 方法、路径与 query、请求体，及演示模式适配形状。
12. 文档 `docs/admin-panel.md`：页面功能、只留 SSO 的操作顺序、应急恢复。

## Acceptance Criteria

- [x] 保留原管理面板功能清单（父 design 末节）：指定归属新建行程、本地用户账号编辑、创建停用、备注及完整每日安排、昵称/标签搜索、目的地草稿默认与发布筛选；原详情入口、AI 刷新、清除筛选、指标跳转、主题/键盘/焦点/移动卡片均保留。
  - 证据：`research/c5-acceptance-result.json` 68/68（`research/c5-acceptance-20261204.js`）；含指定归属新建、改账号改名、创建即停用、真实每日活动与备注、标签筛选、目的地草稿→发布、AI 刷新真实请求、三态主题、Esc 焦点回归、390 窄屏卡片与菜单。

- [x] `npm test` 全绿；`node --check web/assets/admin.js web/assets/admin-api.js web/assets/api.js` 通过。
  - 证据：合入 C3 `b124cdd` 后本地 **167/167 + smoke 120/120**，`ENOENT`/`save failed` 命中 0。完整日志 `E:/MyNewProjects/Temp/azurekiln-tripwise-server-integration-audit-20261204/c5-merge-b124cdd-npm-test-full.log`；三文件 `node --check` 均 exit=0。
- [x] 未登录访问 `/admin` 显示登录卡片；普通用户登录后显示无权限状态且任何 `/api/admin/*` 都未被请求成功。
  - 证据：`[gate] 未登录显示登录卡片`、`[gate] 普通用户显示无权限且不请求管理接口 — admin 请求 0 次`。
- [x] 管理员可完成：新增用户 → 停用 → 该用户登录 403；重置密码；删除用户；编辑并转移行程；新增草稿目的地 → 前台 `/api/destinations` 不出现 → 发布后出现。
  - 证据：`[users] 停用账号登录返回 403`、`重置密码后旧密码失效`/`重新启用后新密码可登录`、`删除用户后管理列表不再返回该账号`、`[trips] 转移后目标用户在前台能读到该行程`（1 条）/`原拥有者读不到`（0 条）、`[destinations] 草稿不出现在前台目录`→`发布后出现在前台目录`。
- [x] 在只剩账号密码且无 SSO 管理员时关闭账号密码登录，面板显示 409 的中文说明，设置未改变。
  - 证据：`[settings] 无 SSO 管理员时拒绝关闭账号密码`（开关保持开启）、`服务端 409 lockout_risk 兼底`。
- [x] C3 合并后：在设置页配置 mock/真实 IdP → 测试连接成功 → 开启 → 用 SSO 登录管理员 → 关闭账号密码与华为 → 前台和 `/admin` 登录卡片只剩“使用 {providerName} 登录”。
  - 证据：`research/c5-sso-acceptance-result.json` 29/29（`research/c5-sso-acceptance-20261204.js`，mock-idp）；含保存/测试连接/SSO 管理员登录（`source=sso`、`role=admin`、PKCE S256+nonce+state）、三项全关持久值+effective 只剩 sso、密码登录精确 403 `login_method_disabled`、关闭 SSO 锁死精确 409 `lockout_risk`、`/admin` 与前台 `/` 均只剩 SSO。
- [x] `GET /api/admin/settings` 返回的 secret 状态只体现为“已保存”，页面源码与网络响应中无明文 secret。
  - 证据：`[sso] 设置响应标记已保存密钥且不回传密钥`（`hasClientSecret===true`）、`保存后密钥输入框为空且提示已保存`、`页面文本不含测试密钥`。
- [x] `git grep -n "TW.sso\|SSO_KEY" web/` 无结果（C4 合并后执行）。
  - 证据：实测 `TW.sso` 属性形式 exit=1、`SSO_KEY` exit=1；仅剩保留的 `TW.ssoLogin` 跳转方法（非被清理的遗留对象）。
- [x] 390px 与 1280px、浅色与深色下无横向滚动、无控制台错误。
  - 证据：6 项 `[layout]` 检查 + SSO `390 宽无横向滚动`（溢出 0px），`[console] 无控制台错误`；截图见 `research/c5-*.png`。
- [x] 分支 CI success；提交规范、无署名。
  - [x] 合入 C3 `b124cdd` 的提交 `e61cd99`：push run `47342035848` 与 pull_request run `47342046909` 均 `completed success`（已核对 `head_sha=e61cd99`）。提交规范已核：`3aba060..e61cd99` 均为 Conventional、且零署名。
