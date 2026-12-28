# Static hosting contract

## 1. Scope

`src/static.js` serves the built web client on the API listener. Validate paths before WHATWG URL normalization, which otherwise erases dot segments.

## 2. Signatures

`serveStatic(req, res, rawPathname) -> boolean` completes non-API requests. `startServer(extraEnv)` in `test/helpers/server.js` returns `{ base, child, dataDir, stop }` and uses an OS-assigned port.

## 3. Contracts

- `HOST` defaults to `0.0.0.0`; `WEB_DIR` defaults to `<repo>/web/dist`, the output of `npm run build`; when its `index.html` is missing the server logs a warning at startup and keeps serving the API; `APP_VERSION` defaults to package version.
- CORS 从面板持久设置 `settings.access.corsOrigins: string[]` 读取；空列表保持 `*` 且不使用凭据 Cookie，非空时按请求 Origin 匹配并使用 `Vary: Origin`。每次请求读取最新设置，保存无需重启。
- GET/HEAD `/`, `/admin`, `/share` map to HTML. `/admin/` and `/share/` redirect with query preserved.
- HTML: `no-cache` and CSP. Assets: five-minute public cache, weak mtime/size ETag, conditional 304.
- All responses include nosniff, same-origin referrer policy and frame denial.

## 4. Validation and errors

Malformed percent encoding returns plain 400. Hidden segments, dot segments, backslashes, NUL, NTFS stream separators, escaped roots and symlinks outside the root return plain 404. Unknown API routes retain JSON 404. Unsupported static methods return plain 404.

## 5. Cases

Good: GET `/assets/style.css` returns CSS with ETag. Base: HEAD `/` returns the same content length without a body. Bad: raw `/%2e%2e/package.json` returns 404 before URL normalization.

## 6. Tests

`test/static.test.js` covers aliases, headers, ETag, HEAD, redirect queries, raw traversal and WEB_DIR. `test/health.test.js` covers version and CORS/preflight. `npm test` also runs the 120-assertion smoke suite. Windows test data belongs under `E:/MyNewProjects/Temp/azurekiln-tripwise-server-validation-YYYYMMDD`; helper cleanup moves it to `ARecyclerBin`.

## 7. Wrong vs correct

Wrong: pass only `new URL(req.url, base).pathname` into the static guard and test traversal with fetch (both normalize dot segments). Correct: guard the raw request pathname and use `http.get({ path })` for traversal tests.

## 可信 API 来源与跨域设置

### 1. 范围与触发

修改 `?api=`、HTML CSP、API CORS 或管理面板“跨域与连接”时适用。来源只由管理员保存到数据库设置 `settings.access`，不得新增环境变量或从请求参数授权。

### 2. 签名

```js
settings.access = { corsOrigins: [], webApiOrigins: [], updatedAt: null }
appSettings.corsOrigins() -> string[]
appSettings.webApiOrigins() -> string[]
PUT /api/admin/settings/access { corsOrigins: string[], webApiOrigins: string[] }
// 200 { access: { corsOrigins, webApiOrigins } }
```

路由在 `src/routes/admin-settings.js` 注册并使用 `requireAdmin`；`src/app-settings.js` 负责校验、规范化、保存与脱敏。HTML `connect-src` 始终是 `'self'` 加 `webApiOrigins`，只更新连接来源，不放宽其它 CSP 指令。

### 3. 契约

- 两个列表均存储纯 HTTP(S) origin，每项 trim、规范化并去重，各最多 50 项。
- `corsOrigins: []` 允许任意来源（`*`），不使用凭据 Cookie；非空时只向命中的请求来源返回允许头，响应按 Origin 区分缓存。
- `webApiOrigins: []` 保持 `connect-src 'self'`。额外来源只来自面板保存值，`?api=`、Host 与其它请求输入都不能修改允许列表。
- 保存立即影响下一次 API 请求或 HTML 响应，不重启；已打开网页须刷新取得新 CSP。若缓存 CSP，缓存键使用 `settings.access.updatedAt`，不能在模块加载时冻结设置。
- 跨源 API 部署还须独立允许前端的 origin，页面 CSP 与 API CORS 缺一不可。
- 每次保存记录不含密钥的 `settings.access` 审计事件。旧环境变量不再生效。

### 4. 校验与错误矩阵

| 输入或操作 | 结果 |
|---|---|
| `https://api.example.test/` 与重复来源 | 规范化为纯 origin 并去重 |
| 空列表 | CORS 使用 `*`；CSP 仅同源 |
| 凭据、非根路径、query/hash、通配符、非 HTTP(S) 或无效 URL | 保存返回 400 `invalid_request` 与对应字段的中文 `fields`，不写入 |
| 列表不是字符串数组，或超过 50 项 | 400 `invalid_request` 与字段错误 |
| 未登录或非管理员保存 | 分别 401 / 403，不修改存储 |
| 请求带任意 `?api=` | 不改变 CSP 或 CORS 配置 |

允许根路径末尾 `/`，不允许业务路径。错误不回显含凭据的原始输入；无效面板输入不能变成启动失败。

### 5. 正常、默认与错误用例

- 正常：面板保存 `webApiOrigins: ['https://api.example.test', 'http://127.0.0.1:18787']`，下一次 HTML 响应只追加这两个 origin；对应 API 单独允许前端来源后可正常连接。
- 默认：空设置保持 `connect-src 'self'` 与 API CORS `*`，同源网页和 Bearer 移动客户端可用。
- 错误：保存 `https://user:password@api.example.test/path` 返回字段错误，旧设置与响应策略保持不变，错误中不含原始值。

### 6. 必须验证

- 设置校验测试断言规范化、去重、50 项上限及每类非法来源；失败不改变存储、不回显凭据。
- `test/static.test.js` 断言默认与保存后的 HTML CSP、其它安全指令不变，以及查询参数不能自授权。
- `test/health.test.js` 与运行时设置集成测试断言保存后的下一次请求 / preflight 使用新 CORS，且不重启服务器；旧环境变量无效。
- 浏览器验证未配置的跨源 fetch 被 CSP 阻断，正确配置页面来源与 API CORS 后成功。Node VM 不执行浏览器 CSP，不能替代该验证。

### 7. 错误与正确做法

错误：把任意 `?api=` 追加到 CSP、使用 `connect-src *`，或在模块加载时缓存后永不更新。

正确：每次 HTML 响应通过 `appSettings.webApiOrigins()` 获取面板校验后的来源（或按 `settings.access.updatedAt` 缓存），API 请求通过 `appSettings.corsOrigins()` 使用当前白名单。
