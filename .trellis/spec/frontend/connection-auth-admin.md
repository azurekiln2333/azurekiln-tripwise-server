# Browser connection, authentication and management contracts

## 1. Scope / Trigger

Read before changing `web/assets/api.js`, `admin-api.js`, login views or their tests. The API scripts remain plain JS with no build or runtime dependency; the views are Vue components (see [index.md](./index.md)). Backend signatures live in [platform-auth-admin.md](../backend/platform-auth-admin.md); CSP/API-origin configuration lives in [static-hosting.md](../backend/static-hosting.md). Preserve existing page features, interaction and visual tokens from [index.md](./index.md).

## 2. Signatures

```js
TW.connect(base?) -> Promise<Connection>
TW.conn() -> { mode, base, authMode, service, checkedAt, sameOrigin, explicitBase }
TW.useDemo() / TW.leaveDemo() -> Promise<Connection>
TW.authConfig({ force = false } = {}) -> Promise<AuthConfig>
TW.ssoLogin(next = '/') // navigation; next is / or /admin
TW.finishSsoReturn() -> Promise<null | { ok, user? , code?, message? }>
TW.login(account, password) / TW.register(account, nickname, password)
TW.logout() / TW.me() / TW.introspect()
TW.get(path) / TW.post(path, body) / TW.put(path, body) / TW.del(path)
new TW.ApiError(status, code, message)

TW.admin.overview()
TW.admin.users.list(query) / create(body) / update(id, body) / remove(id)
TW.admin.trips.list(query) / get(id) / create(body) / update(id, body) / remove(id)
TW.admin.destinations.list(query) / create(body) / update(id, body) / remove(id)
TW.admin.settings.get() / updateLoginMethods(body) / updateSso(body) / testSso(body?)
TW.admin.settings.updateAi(body) / testAi(body?) / updateHuawei(body)
TW.admin.settings.updateAccess(body) / updateSessions(body)
TW.admin.events.list(query)

loadApi({ href, fetchImpl, storage, sessionStorage } = {})
// => { TW, context, location, requests, replacements, assignments,
//      localStorage, sessionStorage }
```

`loadApi` is exported by `test/helpers/web-sandbox.js`, with `memoryStorage` and `response`. It loads the real api.js into a Node vm; it does not create a browser or start a real server.

`AuthConfig = { authMode: 'local', methods: { password, register, huawei, sso }, sso }`。`GET /api/health` 的 `authMode` 同样固定为 `'local'`；密码、华为与 OIDC SSO 均建立本地应用会话。初始管理员由服务启动时创建，账号和密码只在启动日志里；没有浏览器初始化码入口。

| 客户端方法 | 管理 API | 请求 → 成功响应 |
|---|---|---|
| `settings.updateAi(body)` | PUT `/api/admin/settings/ai` | `{ baseUrl?, apiKey?, model?, timeoutMs? }` → `{ ai }` |
| `settings.testAi(body?)` | POST `/api/admin/settings/ai/test` | 当前配置 `{}` 或可选草稿 → `{ ok, model?, error?, error_description? }` |
| `settings.updateHuawei(body)` | PUT `/api/admin/settings/huawei` | `{ clientId?, clientSecret?, tokenUrl?, userInfoUrl? }` → `{ huawei }` |
| `settings.updateAccess(body)` | PUT `/api/admin/settings/access` | `{ corsOrigins: string[], webApiOrigins: string[] }` → `{ access }` |
| `settings.updateSessions(body)` | PUT `/api/admin/settings/sessions` | `{ accessTokenTtl, refreshTokenTtl }` → `{ sessions }` |

`GET /api/admin/settings` 在既有 `loginMethods`、`effectiveMethods`、`sso`、`callbackUrl` 上增加：

```js
ai: { baseUrl, model, timeoutMs, hasApiKey, configured }
huawei: { clientId, tokenUrl, userInfoUrl, hasClientSecret, configured }
access: { corsOrigins, webApiOrigins }
sessions: { accessTokenTtl, refreshTokenTtl }
authMode: 'local'
```

`huaweiConfigured` 和兼容的 `ai.baseUrlHost` 保留一个发布周期；新面板读取新分组。响应绝不包含密钥明文或 `*Enc` 密文。

## 3. Contracts

### Connection and persistence

| Mode | Meaning / transition | Data behavior |
|---|---|---|
| `pending` | Initial state or connection probe running | No usable remote session restored yet |
| `remote` | `/api/health` succeeded with `status: 'ok'` | Real API and session scoped to base |
| `offline` | HTTP(S) probe failed | Display connection failure/retry; never create demo data |
| `demo` | `?demo=1`, explicit tab opt-in, or failed `file://` probe | Browser demo store only |

- HTTP(S) initial base is `location.origin`, ignoring stale saved `tw.base`. `?api=` or an explicit connect base overrides it and is persisted. File preview may use stored base or `http://localhost:17652`.
- `connect` probes health with a 4-second abort timer and ignores stale probe completion via `connectionGeneration`. It resets session and auth-config cache before establishing the new connection.
- `useDemo` stores `tw.demo.optin=1` in **sessionStorage**. `leaveDemo` removes it and `?demo=1`, then reconnects. Do not turn a persistent localStorage marker into production demo opt-in.
- Sessions use `tw.session.remote@<base>` or `tw.session.demo` and include `{ access_token, refresh_token, expires_at, user, scope, uid }`. If localStorage is unavailable, the shared store falls back to memory. Views and admin-api must not maintain another token store.
- Non-auth 401 attempts one shared refresh and one retry. A same-identity request whose 401 arrives after rotation retries with the current access token. It must not clear the already refreshed session.
- Session snapshots are immutable across token rotation. Identity is scoped by storage key and user id, plus session/connection generations. `authGeneration` changes on interactive password login, including re-login to the same account; shared refresh is bound to all three generations. A refresh begun before logout, user/service switch or password re-login must not write credentials into the newer session.
- Plain refresh replaces tokens without advancing the identity generation. A delayed response body after such rotation remains valid for the same identity. A stale request after a real identity/login change rejects `session_changed` and cannot log out the newer session.
- Logout clears local session immediately, then attempts revocation of both access and refresh tokens. Revocation network failure does not restore local credentials.

### Auth configuration and SSO

- `authConfig` returns a clone of its cache; force/reconnect refresh it. A 404, malformed response, network error or 5xx remains an error, never an implicit set of enabled login methods.
- `authMode` 固定 `'local'`，页面不渲染认证模式或访问令牌有效/过期状态；账号信息只请求 `TW.me()`，不为纯展示调用 `TW.introspect()`。不展示连接成功文字、圆点、chip 或成功/模式切换 toast。同源登录正常时连空连接卡片也不渲染；配置读取失败、离线重试、显式地址输入和演示切换操作保留。
- Render only enabled server flags. Password false hides credentials and registration; register false hides registration; Huawei and SSO follow their flags. SSO-only shows a single primary provider button. Admin login has no registration entry. Escape provider names like any external text.
- Admin logout refreshes `authConfig({ force: true })`, so setting changes are visible immediately at its login gate.
- Capture `#sso_code` and `?auth_error` synchronously during api.js evaluation, before routers or asynchronous startup; remove only callback parameters with `history.replaceState`. Keep unrelated query/hash data.
- Exchange a captured code once, via POST `{ code }` without a bearer header, after remote connection. Failed exchange never establishes a session or retries a consumed code. Errors use the safe `SSO_ERRORS` mapping; unknown reason text is not echoed as HTML.
- `ssoLogin` sends `next=/admin` only for exact `/admin`; every other input maps to `/`. Do not use a provider URL read from browser-local configuration.

### Management client and views

- admin.html loads destinations.js → planning.js → api.js → admin-api.js → the admin bundle built from `web/src/admin`. Views call `TW.admin.*`; the adapter delegates remote calls through `TW.get/post/put/del`, retaining shared auth/refresh/errors. It does not call fetch or store credentials itself.
- Each adapter access selects demo/remote from current connection state. Query construction omits null, undefined, empty string and `all`, but retains false; ids use `encodeURIComponent`.
- Demo users/trips/destinations read/write `TW.demoAdmin` and keep server envelopes. Partial writes merge the current record, preserving days, notes, ownership and destination dailyPlan. The server is authoritative for production permission and validation.
- Demo account changes compare the normalized account with the saved account before mutating the user object. Rename, explicit password reset and disabling revoke every access/refresh token belonging to that user. Nickname-only updates and an unchanged normalized account preserve sessions; rejected duplicate accounts preserve both data and tokens. Editing another user preserves the administrator's own credentials. Persisted demo data and independently loaded clients must observe the same revocation. After simulated request latency, demoHandle checks shared persistence before authentication, synchronous handler execution and save.
- Demo persistence tracks the last confirmed raw snapshot. If storage is unchanged or unreadable, retain successful in-memory mutations and newly issued credentials; import a visible external snapshot change. Confirm a write by reading back the same snapshot before advancing the baseline. An unchanged read-only snapshot must not be written back, and a pending memory retry must not overwrite an already visible external change. Explicit reset refreshes its baseline before intentionally replacing demo data and clearing the local session. These checks do not provide atomic cross-tab compare-and-swap.
- 演示模式下的所有设置读写、AI / SSO 连接测试与操作记录均拒绝 `demo_unsupported`，不能假保存。Demo destination publication filters accept booleans and `true`/`false` strings.
- Users, trips and destinations list methods return `{ items, total }`; events returns only `{ items }`. Trip detail/write responses return `{ trip }`, user writes `{ user }`, destination writes `{ destination }`, deletes `{ deleted: true }`. AI 与 SSO 测试连接均须检查 `ok`，不能只看 HTTP 状态。
- 接入设置按顺序展示 SSO 提供方、登录方式、只保留 SSO 指引、AI 行程助手、华为账号、跨域与连接、登录会话。各组独立草稿与保存，使用现有 `field` / `check`；华为高级端点收在 `<details>`，两个来源列表每行一个 origin，TTL 输入秒数并提示小时 / 天。
- 密钥渲染只使用 `hasApiKey` / `hasClientSecret`；读取后输入框始终为空，显示“已保存，留空不修改”。省略或 `''` 保留原密钥，显式清除提交 `null`，非空输入替换。新输入值只发给测试 / 保存接口，不写浏览器持久存储、日志或提示文字。
- 默认值：AI 根地址 `https://api.openai.com/v1`、模型与 Key 空、超时 60000 ms；华为客户端凭据空、端点使用 Account Kit 默认 HTTPS 地址；来源列表均空（API CORS `*`、页面 CSP 仅同源）；TTL 为 7200 / 2592000 秒。未配置的 AI 与华为不可用，不影响其它功能。
- 普通用户登录后台只看到无权限提示与返回前台/退出入口，不加载管理数据。只有 `TW.me()` 返回的 `role === 'admin'` 可以进入；不能在浏览器改角色假提权。
- 配置开关由 checkbox 的勾选状态表达；移除配置完成、实际生效和逐步完成徽标。未配置凭据等需要操作的原因留在控件说明；密钥占位/清除控件、用户主动触发的连接测试结果、保存/删除反馈、筛选与业务数据状态继续保留。
- Preserve the small-radius, border-based, light/dark UI and keyboard dialog behavior. Changes to shared UI require checking both front and management pages at 390/1280px.
- `.dlg-head` / `.dlg-foot` use `flex: 0 0 auto`; only `.dlg-body` shrinks and scrolls (`flex: 1 1 auto; min-height: 0; overflow-y: auto`). Keep footer actions clickable after scrolling a long body and at short viewport heights; do not mask layout bugs with `force` clicks or disabled pointer events.
- 首页 `.row-list` 的单列使用 `minmax(0, 1fr)`，`.row-link` 保留 `min-width: 0`，让行程标题收缩而不撑宽卡片。移动端验收对照 Playwright 的 `page.viewportSize().width`，不能用可能被内容一起撑大的 `innerWidth` 自证无溢出。

## 4. Validation & Error Matrix

| Trigger | Client result / required behavior |
|---|---|
| Request while pending/offline | `ApiError(0, 'offline', ...)`; no demo write |
| Remote fetch throws | `ApiError(0, 'network', ...)` |
| Identity, login or connection changed while request awaited | `ApiError(0, 'session_changed', ...)`; preserve newer session |
| Non-auth request still 401 after refresh/retry | Clear session, notify onAuthLost, `session_expired` |
| 403 `account_disabled`, including refresh | Clear session, notify exact `account_disabled`; do not mask it as expiry |
| Other API failure | Preserve status and server `error`/`error_description` in ApiError |
| Auth config 404/5xx/network/invalid response | Error with reconnect action; never enable fallback methods |
| SSO callback reason / failed exchange | `{ ok: false, code, message }`; safe Chinese mapping, no credentials |
| 演示设置、连接测试或操作记录 | `ApiError(0, 'demo_unsupported', ...)` |
| 普通用户进入后台 | 无权限提示与返回前台/退出入口，不加载管理内容 |
| AI 超时非 1000–120000 的整数、模型超 200 字符或 URL 无效 | 400 `invalid_request`，显示对应字段中文 `fields`，不回显密钥 |
| 来源含凭据、路径、query/hash、通配符、非 HTTP(S)，或每组超 50 项 | 400 `invalid_request`，按来源字段显示错误，保持原设置 |
| 访问 TTL 不在 300–86400、刷新 TTL 不在 3600–31536000，或刷新短于访问 TTL | 400 `invalid_request`，秒数须为整数 |
| AI 测试响应 `{ ok: false }` | 展示脱敏失败提示，不当作保存成功 |
| 保存跨域与连接 | 下一次请求 / 页面响应采用新设置；提醒刷新已打开页面取得新 CSP |

## 5. Good / Base / Bad Cases

- Good: two concurrent protected requests share one refresh; a third old 401 arriving after rotation uses the new token once and preserves login.
- 正常：管理员填写 AI 草稿后测试，只有 `ok: true` 才提示连接成功；保存后状态使用返回的 `ai`，Key 输入框清空，已保存提示来自 `hasApiKey`。
- 默认：新部署管理员从启动日志取初始密码登录后台；普通用户只能看到无权限提示。
- 错误：删除状态徽标时同时删除错误或表单开关，或恢复 404 默认登录方式以掩盖配置读取失败。
- Base: same-origin HTTP page connects to live API; explicit demo is tab-scoped; file preview can fall back to demo. Existing route/filter/export controls stay available.
- Bad: request A begins refreshing, user logs out and back into the same account, request B gets 401. B must start a refresh for the new login; A cannot overwrite or expire it, even if the server issued identical token strings.
- Bad: admin changes to SSO-only and signs out. Both login pages show only SSO; password/register/Huawei API attempts return 403 independently of hidden buttons.

## 6. Tests Required

- `test/web-api.test.js`: base selection, explicit demo vs offline, no demo-store writes on failure; synchronous callback cleanup, one exchange without Authorization; config cache/force and 404 rejection; delayed refresh after logout/re-login/service switch, staggered 401 and delayed response body.
- `test/web-admin-api.test.js`：保留 methods/paths/body/query 编码、false 筛选、模式切换与演示局部更新测试；覆盖分组更新、AI 测试的请求/响应和演示设置拒绝，断言空密钥与 `null` 不被适配器改写、响应无明文或密文。
- 管理视图测试覆盖初始管理员登录说明、普通用户不能读取管理数据、接入设置密钥空框、显式清除、字段错误、AI `ok: false` 和默认值。`test/web-slim.test.js` 覆盖删去纯状态展示后控件、身份信息、错误与主动测试结果仍可用，重连成功静默且失败可重试。
- `test/web-app.test.js`: server flags, escaped provider names, SSO-only hiding and admin-entry role behavior.
- `e2e/slim.spec.js`: remote/demo login, home, trip creation/list/detail, AI page, admin/settings and actionable offline retry at 390/1280px in light/dark. Assert removed status elements stay absent, page width does not exceed the configured viewport, account details make no introspection request, and a 360px-high dialog body scrolls while its footer remains separated, hit-testable and normally clickable.
- Use `loadApi` to inspect `requests`, `replacements`, `assignments` and storage snapshots. Use deferred promises to control ordering; assert final credentials and outgoing token, not merely request counts.
- UI acceptance uses a real local server/mock IdP: provider round-trip, post-logout flags, role gate, settings secret blank, no console/CSP errors or horizontal overflow at 390/1280px in light/dark. The Node vm and jsdom tests do not prove layout.
- Demo regressions in `test/web-admin-api.test.js` exercise real independent adapters, both credential types, saved-data reload, unchanged-account/nickname controls, rejected duplicates, quota failures, cold/warm stale reads, pending-memory recovery and explicit reset. `e2e/demo-session.spec.js` uses real login and administrator edit forms in separate pages, then verifies member expiry and login under the new account. It also checks create/edit/navigation persistence with rejected database writes, using the existing keyboard menu and form-submit paths in all four browser projects. The regression does not establish pointer-layout behavior.

## 7. Wrong vs Correct

```js
// Wrong: treats false as absent and drops a draft-only filter.
if (value) params.set(key, value);

// Correct: preserve boolean false, omit only the explicit empty/all values.
if (value !== '' && value != null && value !== 'all') {
  params.set(key, String(value));
}
```

错误：读取到 `hasApiKey` 后把占位文字填成输入框的实际值，或清除时提交空字符串。

正确：密钥框保持空，用占位提示已保存；只有勾选清除才提交 `null`，空字符串保留原值。

Wrong: reuse a global refresh promise solely because the user id matches. Correct: bind it to the captured session, connection and auth generations; re-check them before writing tokens and before retrying the protected request.