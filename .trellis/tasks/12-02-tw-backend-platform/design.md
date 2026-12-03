# C2 技术设计

契约：父 `design.md` §3（数据）、§4（身份）、§5（登录方式）、§6（API）。本文件只写实现落点与约束。

## 1. 文件落点

| 文件 | 变更 |
|---|---|
| `src/db.js` | `EMPTY` 增加 `destinations: []`、`settings: {}`、`events: []`；`load()` 末尾调用 `migrate(state)`（幂等）；新增 `listDestinations({ includeDrafts })`、`findDestination(id)`、`saveDestination(dest)`、`deleteDestination(id)`（同时从所有用户收藏中移除）、`addEvent(evt)`（`unshift` 并截断到 1000）、`listEvents({ limit, before })`、`listUsers()`、`deleteUser(id)`（级联删行程与收藏）、`listAllTrips()`。只做数据操作，不做权限判断。 |
| `src/auth.js` | `publicUser` 加 `role`；`authenticate()` 先本地验签再网关；停用用户 → `null`；导出 `requireAdmin(handler)`；导出 `isAdmin(user)`。 |
| `src/settings.js`（新） | `getLoginMethods()`、`getEffectiveMethods()`、`updateLoginMethods(next, actor)`、`getSsoStatus()`、`assertNotLockout({ password, ssoEnabled })`（C3 复用）。 |
| `src/routes/auth.js` | `register`/`login`/`huaweiLogin` 开头检查有效开关；`login`/`refresh`/`huaweiLogin` 对停用用户 403；成功登录写 `lastLoginAt`；`ADMIN_ACCOUNTS` 命中时提升 `role`；新增 `GET /api/auth/config`。改动保持最小、集中在函数开头。 |
| `src/routes/catalog.js` | 目的地与收藏校验改读 `db.listDestinations()`（只含已发布）。 |
| `src/routes/admin.js`（新） | 全部 `/api/admin/*`（SSO 两个端点除外）。 |
| `src/admin-shape.js`（新，可选） | `toAdminUser(user, tripCount)`、`toAdminTrip(trip, owner)`，集中脱敏。 |
| `src/server.js` | 仅新增一行 `adminRoutes.registerRoutes(router)`。 |
| `src/config.js` | `adminAccounts`（`ADMIN_ACCOUNTS`）、`forcePasswordLogin`（`FORCE_PASSWORD_LOGIN === '1'`）。 |
| `.env.example` | 在文件末尾追加独立段落 `# ---- 管理与登录方式（C2） ----`。 |
| `scripts/grant-admin.js`（新） | `node scripts/grant-admin.js <account>`：读 `DATA_DIR/db.json`，设 `role: 'admin'`、`disabled: false`，写审计事件（actor `{ id: 'system', account: 'grant-admin' }`），原子写回（tmp+rename，与 db.js 一致）。必须先停服务再离线授权：`docker compose stop tripwise` → `docker compose run --rm --no-deps tripwise node scripts/grant-admin.js <account>` → `docker compose up -d tripwise`。Node 部署同样先停服务；脚本帮助明确警告运行服务的 SIGTERM/saveNow 会覆盖离线修改，不能在运行中 exec 后 restart。 |
| `docs/admin.md`（新） | 见 PRD 7。 |
| `test/*.test.js` | 见 §6。 |

## 2. 迁移细节（`migrate(state)`）

- 每个 user：`role ??= 'user'`，`disabled ??= false`，`email ??= null`，`ssoIssuer ??= null`，`ssoSubject ??= null`，`updatedAt ??= createdAt`，`lastLoginAt ??= null`。
- `settings.loginMethods` 缺失 → `{ password: true, register: true, huawei: true }`；缺字段逐个补 `true`。
- `settings.sso` 缺失 → 父 design §3 的默认存储形状。
- `destinations` 为空数组**且** `settings.destinationsSeeded !== true` → 从 `kDestinations` 深拷贝播种（`published: true`、`image: null`、时间戳），并置 `settings.destinationsSeeded = true`（这样管理员删光目的地后重启不会复活）。
- 迁移后若有变更 → `scheduleSave()`。

## 3. 身份与管理员

- `isAdmin(user) = !!user && !user.disabled && (user.role === 'admin')`。`ADMIN_ACCOUNTS` 在启动迁移时和每次登录/注册成功时把命中账号写成 `role: 'admin'`（持久化），这样后续判断只看 `role`。
- `authenticate()`：
  1. 有 Bearer → 先 `jwt.verify(token, secret, issuer)`；成功且 `typ === 'access'` → 本地路径（含 jti 吊销、用户存在、未停用）。
  2. 本地验签失败且 `oauth2.gatewayEnabled()` → 现有自省路径；若映射到本地用户且 `disabled` → `null`。
  3. 返回的身份对象增加 `role`（本地用户的 role，网关无本地用户时为 `'user'`）。
- `refresh`：先本地验签（`typ === 'refresh'`）走本地刷新，否则网关模式转发。
- `requireAdmin(handler)` = `requireAuth` + `isAdmin(ctx.auth.user)`，否则 403 `{ error: 'forbidden', error_description: '需要管理员权限' }`。

## 4. 登录方式与防锁死（`src/settings.js`）

```js
getLoginMethods()      // 存储值；forcePasswordLogin 时 password 强制 true
getEffectiveMethods()  // 父 design §5 的“有效开关”，含 sso（来自 getSsoStatus）
getSsoStatus()         // { enabled, configured, providerName }，只读 db.settings.sso
assertNotLockout({ password, ssoEnabled })  // 抛 { status: 409, error: 'lockout_risk', ... }
updateLoginMethods(next, actor)             // 校验布尔、assertNotLockout、落盘、审计 settings.login_methods
```

`assertNotLockout` 规则：`!password && !ssoEffective` → 409；`!password` 时还需存在 `isAdmin(u) && u.ssoSubject` 的用户，否则 409 并给出父 design §5 的中文提示。C3 关闭 SSO 时调用 `assertNotLockout({ password: current.password, ssoEnabled: false })`。

`GET /api/auth/config` 响应：

```json
{ "authMode": "local|gateway", "methods": { "password": true, "register": true, "huawei": false, "sso": false },
  "sso": null }
```

`sso` 在 `methods.sso === true` 时为 `{ "providerName": "...", "loginUrl": "/api/auth/oidc/login" }`。

## 5. 管理 API 实现要点

- 分页：`page`（≥1）、`pageSize`（1–100，默认 20）；`q` 对账号/昵称/标题/目的地做不区分大小写包含匹配。
- `POST /api/admin/users`：复用 `routes/auth.js` 中的 `validateAccount/validateNickname/validatePassword` —— 将这三个函数移到新文件 `src/validators.js` 并在 `routes/auth.js` 中改为引用（只搬运不改逻辑），避免重复。
- `PUT /api/admin/users/:id`：`password` 提供时重置并吊销该用户所有现存 refresh（做法：在用户上记录 `tokensValidAfter = now`，`authenticate`/`refresh` 拒绝 `iat` 早于它的令牌；停用同理生效）。
- 自我保护与最后管理员保护：409 `{ error: 'conflict', error_description: '不能停用或降级自己' / '至少需要保留一个可用的管理员' }`。
- 行程编辑复用 `routes/trips.js` 的 `parseTripBody`（导出它，不复制）；`userId` 转移需目标用户存在。
- 概览 `counts` 与 `recentTrips`（按 `updatedAt` 倒序 5 条）、`destinationDistribution`（按行程 `destination` 计数，倒序）、`events`（最近 8 条）、`attention`。
- 审计：每个写操作调用 `db.addEvent({ actor: { id, account }, action, target: { type, id, label }, detail })`，`detail` 不含密码/令牌。

## 6. 测试

- `test/migration.test.js`：写一个旧格式 db.json 到临时 `DATA_DIR` 后启动，断言迁移字段、目的地播种、二次启动不重复。
- `test/admin.test.js`：用 `ADMIN_ACCOUNTS=admin01` 启动，注册 admin01 与普通用户；覆盖 PRD 验收中的权限、CRUD、自我保护、最后管理员、脱敏（对响应 JSON 字符串断言不含 `passwordHash` 等）。
- `test/login-methods.test.js`：开关强制、`/api/auth/config`、防锁死 409（通过直接写 db.json 构造“已有 SSO 管理员 + SSO 已配置”的场景，再验证可以关闭 password）、`FORCE_PASSWORD_LOGIN`。
- 现有 `scripts/smoke.js` 必须继续通过（响应形状未变）。

## 7. 与 C3 的接口约定

- C2 不写 `settings.sso` 的任何字段（只在迁移时补默认值）；C3 拥有其读写。
- C2 导出 `settings.assertNotLockout`、`settings.getLoginMethods`、`auth.requireAdmin`、`auth.isAdmin`、`db.addEvent` 供 C3 使用，签名一经合并不得随意更改。
