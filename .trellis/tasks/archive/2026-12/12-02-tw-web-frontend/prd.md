# C4 用户前端接入（web/ 同源、登录方式渲染、SSO 回跳）

> 父任务：`../12-02-tripwise-web-platform/`。契约以父 `design.md` §6（`/api/auth/config`、OIDC 端点）、§8（前端契约、文件归属、视觉约束）为准。执行者：pi-3（`tw-pi-3`，`w7N:p5`），worktree `../tripwise-wt/tw-web-frontend`，分支 `feat/tw-web-frontend`。依赖：C1 已把参考 demo 原样导入 `web/` 并合并进 `main`。可与 C2/C3 并行（按契约开发，服务端端点缺失时优雅降级）。

## Goal

部署后用户访问 `https://<域名>/` 即使用同源真实 API；登录页只显示服务端允许的登录方式（只剩 SSO 时只有一个 SSO 按钮）；SSO 登录回跳后自动完成会话；生产环境不会静默落入浏览器演示数据。

## 文件归属（只改这些）

`web/assets/api.js`、`web/assets/app.js`、`web/index.html`、`web/share.html`、`web/assets/share.js`、`web/assets/share.css`、`web/assets/style.css`，新增 `test/web-api.test.js`、`test/helpers/web-sandbox.js`、`docs/web.md`。**不改** `web/admin.*`、`web/assets/admin*.{js,css}`；**不删除** api.js 中旧的 `sso` 导出（C5 删除）。

## Requirements

1. 连接层（api.js）
   - 默认 base：页面协议为 http/https 时 = `location.origin`；`file://` 时 = `http://localhost:8787`；`?api=` 仍可覆盖（显式覆盖才写入 `tw.base`）。
   - 连接结果新增 `mode: 'offline'`：同源/指定服务不可达时为 `offline`，**不得自动切到 `demo`**。`demo` 只在以下情况启用：URL 含 `?demo=1`；`file://` 打开且 localhost 不可达；用户在连接卡片点击“使用离线演示”（本次页面会话有效，存 `sessionStorage`，不持久化到 localStorage）。
   - `TW.authConfig({ force })`：GET `/api/auth/config`，缓存到下次 `connect()`；演示模式返回 `{ authMode: 'local', methods: { password: true, register: true, huawei: false, sso: false }, sso: null }`；服务端返回 404（旧版本）时退回 `{ password: true, register: true, huawei: true, sso: false }`。
   - `TW.ssoLogin(next)`：`next` 只允许 `/`、`/admin`，`location.assign(base + '/api/auth/oidc/login?next=' + encodeURIComponent(next))`。
   - SSO 回跳：api.js **加载时同步**读取 `location.hash` 中的 `sso_code` 与 `location.search` 中的 `auth_error`，立即 `history.replaceState` 清掉（保留其余 query 与路由 hash 之外的部分，app.js 路由不会看到 `sso_code`）。`TW.finishSsoReturn()`（connect 之后调用）→ `null`（无待处理）| `{ ok: true, user }`（已 `POST /api/auth/sso/exchange` 并保存会话）| `{ ok: false, code, message }`。
   - `auth_error` 中文映射（父 design §8 全部原因码 + `login_method_disabled`、`invalid_grant`，未知码显示“SSO 登录失败，请重试或联系管理员”）。
   - 403 `account_disabled` 与 401 一样触发 `onAuthLost`，并带中文提示。
2. 登录页（app.js）
   - 按 `TW.authConfig().methods` 渲染：`password=false` 隐藏账号/密码表单、登录/注册切换；`register=false` 隐藏注册标签；`huawei=false` 隐藏华为按钮（`huawei=true` 时保留现有“需在鸿蒙 App 内授权”的提示行为）；`sso=true` 显示“使用 {providerName} 登录”。只剩 SSO 时：不显示“或”分隔线与表单，SSO 按钮为唯一主按钮。
   - 所有方式都不可用（理论上被服务端防锁死阻止）时显示“当前没有可用的登录方式，请联系管理员”。
   - 删除对 `TW.sso` 的使用与 `openSso()` 对话框；SSO 按钮直接 `TW.ssoLogin('/')`。
   - 启动顺序：`connect()` → `finishSsoReturn()`（成功直接进入应用；失败把 `message` 放到 `loginNotice`）→ 现有会话恢复 → 登录页。
   - 连接卡片：同源且已连接时只显示一行状态（“已连接服务 · 本地认证/网关认证”），不显示“连接其他地址”；`offline` 时显示错误、“重新检测”和“使用离线演示”；`file://` 或带 `?api=` 时保留地址输入。演示账号提示只在 `demo` 模式出现。
   - 文案去掉“本地服务”等开发期说法：`remote` → “已连接服务”，`offline` → “未连接服务”，`demo` → “离线演示”。
3. 应用内
   - 用户菜单“管理后台”入口只对 `user.role === 'admin'` 显示，链接 `/admin`。
   - “账号与登录状态”显示登录来源（新增 `sso` → “SSO 单点登录”）与角色。
   - 服务端 403 `login_method_disabled` 在登录/注册表单内显示服务端中文描述。
4. 分享页：同源部署时默认分享基址 = `location.origin + '/'`（生成 `/share.html#s=...`，静态托管已支持）；本机地址提示保留。`share.html` 的“返回首页”指向 `/`。
5. 视觉：保持参考 demo 的 token 与布局，遵守 `.trellis/spec/frontend/index.md` 与 `quality-guidelines.md`（小圆角、无阴影、无渐变、无 emoji、中文文案）。新增元素只用已有组件类。
6. 测试：`test/web-api.test.js` 用 `node:vm` 在模拟的 `window/location/history/fetch/localStorage/sessionStorage` 中加载 `web/assets/api.js`，覆盖 base 选择、离线不回退、`?demo=1`、`sso_code` 消费与清除、`auth_error` 映射、`authConfig` 404 退回。
7. 文档 `docs/web.md`：连接规则、演示模式开启方式、SSO 回跳流程、错误码文案表。

## Acceptance Criteria

- [x] `npm test` 全绿（含 `test/web-api.test.js`）；`node --check web/assets/*.js` 通过。
- [x] 服务端停止时打开同源页面显示“未连接服务”，不出现演示账号、不读写 `tw.session.demo`。
- [x] `?demo=1` 与 `file://` 不可达时进入演示模式，功能与参考 demo 一致。
- [x] 将 `settings.loginMethods.password=false` 且 SSO 有效（C2/C3 合并后联调）时，登录页只出现一个“使用 {providerName} 登录”按钮；`register=false` 时没有注册标签。（本地 SSO-only 渲染已验证：`research/sso-only-*.png`；真实 IdP 联调留 C7）
- [x] 访问 `/#sso_code=<有效码>` 后自动进入应用，地址栏不再含 `sso_code`；访问 `/?auth_error=state_mismatch` 显示对应中文提示且地址栏清除该参数。
- [x] 非管理员菜单中无“管理后台”；管理员有，并跳到 `/admin`。
- [x] `git grep -n "TW.sso" web/assets/app.js` 无结果；`web/admin*` 无改动（`git diff --stat main -- web/admin.html web/assets/admin.js web/assets/admin.css` 为空）。
- [x] 390px 与 1280px、浅色与深色下登录页与主界面无横向滚动、无控制台错误（截图在 `research/`）。
- [x] 分支 CI success；提交规范、无署名。

## 2026-12-04 审查复审补充要求

- [x] 同一身份内并发请求共享一次 refresh；迟到 401 用当前已轮换令牌重试一次即成功，不登出、不清会话、`onAuthLost` 不触发。
- [x] 退出、重新登录（含同一账号）、切换用户、切换服务时，旧刷新响应（200/403）与旧请求一律作废，不得写回会话、不得用新账号令牌重放。
- [x] `WEB_API_ORIGINS` 只允许合法 http/https origin；CSP `connect-src` 默认仅 `self`，配置项才追加，且不从 `?api=` 或其它 query 生成。
