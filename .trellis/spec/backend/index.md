# Backend Development Guidelines

> Real conventions of `azurekiln-tripwise-server` (Node, CommonJS, PostgreSQL / MySQL storage). Read before touching `src/` or `scripts/`.

## Runtime & dependencies

- CommonJS with `'use strict';` at the top of every file. Node built-ins first (`http`, `crypto`, `fs`, `path`, global `fetch`). The only npm dependencies are the database drivers `pg` and `mysql2`, installed from `package-lock.json` (`npm ci --omit=dev`). **Do not add other npm dependencies** without an explicit user decision (OIDC/JWKS/AES-GCM are all doable with `node:crypto`).
- Node `>=22` (CI and Docker use `.node-version`).
- 环境变量只能在 `src/config.js` 读取。只有部署配置进入 `config.js` / `.env.example`，并为模板项添加中文注释；SSO、AI、华为、跨域与会话等业务设置一律通过管理面板保存到数据库的 `tw_settings`（内存里是 `db.load().settings`），密钥使用 `secretbox` 加密，不能新增环境变量入口。`DATABASE_URL` 是部署配置：`postgres://` / `postgresql://` 或 `mysql://`，没有合法值时服务不启动，绝不回落到文件存储。

## Layout

```
src/server.js        HTTP server: CORS, body parsing, router dispatch, commit-before-response, fail-stop, shutdown
src/router.js        Minimal router: router.get/post/put/delete(path, ...handlers), ":param" segments
src/config.js        Env → 仅部署配置
src/app-settings.js  AI、华为、跨域与会话设置的默认值、校验、加密、脱敏和实时读取
src/db.js            Working set in memory; record helpers mark rows dirty; flush() commits them in one transaction
src/store/           SQL adapters (postgres.js, mysql.js), schema.js migrations, rows.js record↔row mapping, batches.js
src/auth.js          Token issue/verify, publicUser(), requireAuth() (+ requireAdmin())
src/jwt.js           HS256 JWT sign/verify
src/huawei.js        Huawei Account Kit code exchange
src/catalog.js       Destination seed data (copied into the database once)
src/routes/<area>.js Each exports registerRoutes(router)
src/routes/admin-settings.js  管理员分组设置 API 与 AI 连接测试
scripts/grant-admin.js  Offline admin recovery; takes the instance lock, so the service must be stopped
scripts/smoke.js     End-to-end smoke test (spawns the server on a random port with a temp DATA_DIR and a fresh test database)
scripts/ci-test-files.js  CI: runs each test file in its own process with a timeout
test/*.test.js       node:test unit/integration tests
web/                 Vue frontend; `npm run build` writes web/dist, served on the same port (see frontend spec)
```

New features go into **new files** (`src/routes/admin.js`, `src/oidc.js`, `src/settings.js`, …); edits to hot files (`server.js`, `routes/auth.js`, `db.js`) should be minimal registration-style changes to reduce merge conflicts between parallel branches.

## Handler pattern

```js
function getThing(ctx) {
  // ctx = { req, res, params, query, body, json(status, payload), auth? }
  const thing = db.findThing(ctx.params.id);
  if (!thing) return ctx.json(404, { error: 'not_found', error_description: '目标不存在' });
  return ctx.json(200, thing);
}

function registerRoutes(router) {
  router.get('/api/things/:id', auth.requireAuth(getThing));
}
module.exports = { registerRoutes };
```

- Error shape is always `{ error: '<snake_case_code>', error_description: '<中文说明>' }`. Status codes: 400 validation, 401 `invalid_token`, 403 `forbidden` / `login_method_disabled` / `account_disabled`, 404 `not_found`, 409 conflict (`lockout_risk`, duplicates), 413, 429, 500 `internal`, 502/503/504 upstream.
- Validation helpers return a Chinese message string or `null` (see `validateAccount` in `src/validators.js`). Reuse them instead of duplicating rules.
- Paginated admin users/trips/destinations return `{ items, total }`. Public list envelopes remain unchanged; admin events return `{ items }`.

## Data access

- Reads are synchronous from memory (`db.load()`, `db.findUserById()`, …). Every mutation must go through a record helper that marks the row dirty: `createUser`, `saveUser`, `deleteUser`, `insertTrip`, `saveTrip`, `setTripOwner`, `deleteTrip`, `setFavorites`, `saveDestination`, `deleteDestination`, `addEvent`, `revokeToken`. Settings changes call `scheduleSave()`, which marks all settings rows dirty. Mutating an object and not calling a helper is a bug: the change never reaches the database. Verify mode (`TRIPWISE_STORE_VERIFY=1`, on in every test server) compares memory with a full database read after each flush and fails on such a mismatch.
- `deleteTrip(userId, tripId)` queues a SQL deletion only after removing a trip owned by that exact user. Returning `false` for a wrong owner or missing trip leaves persisted rows and pending inserts/updates unchanged. Test rejected deletion through normal flush and restart with verification both enabled and disabled; do not accept a verifier error as a successful rejection.
- Request handlers do not call `db.flush()`: `server.js` holds the response, commits all dirty rows in one transaction, then sends it. Code outside a request (startup, timers, scripts) must `await db.flush()` itself.
- A commit that still fails after retries returns `503 storage_unavailable` and the process exits non-zero (fail-stop); the restart reloads from the database. Never reload or roll back memory in-process: other requests share it.
- Only one instance may use a database: `db.init()` takes a PostgreSQL advisory lock / MySQL `GET_LOCK`. Plain `openStore(url).connect()` + `readAll()` takes no lock and is safe for read-only checks while the service runs.
- Startup initialization is idempotent: `db.js` `migrate()` initializes settings defaults and the one-time destination seed marker; user fields are initialized by `createUser()`, not backfilled from an undeployed format. `src/store/schema.js` holds versioned DDL. Never remove or rename live record fields — the Flutter / HarmonyOS clients read them. List order is insertion order (`seq` column); do not depend on primary-key order.
- Column type for documents is `TEXT` / `LONGTEXT`, not `jsonb` / `JSON` (NUL characters). MySQL tables use `utf8mb4_0900_bin` so uniqueness matches JS `===`.

## Security rules

- Never return or log `passwordHash`, OIDC client secrets, LLM keys or Huawei IDs. Tokens belong only in the intended authentication responses, never in logs, audit events or ordinary resource/settings responses. Use `publicUser()` / dedicated sanitizers for every response containing a user or settings.
- Compare secrets with `crypto.timingSafeEqual` (length-checked).
- Redirect targets must come from a fixed allowlist (`/`, `/admin`). No open redirects.
- Static file paths must be resolved and checked to stay inside `WEB_DIR`.
- Audit events (`db.events`) must not contain secrets.

## Comments & language

- Short Chinese comments explaining *why*, matching existing files. User-facing messages in Chinese.

## Testing

- Static serving, environment and reusable test-server contracts: [static-hosting.md](./static-hosting.md).
- Docker, Compose, Watchtower, publication and deployment safety: [container-deployment.md](./container-deployment.md).
- 管理 API、审计、本地会话吊销、初始管理员、登录方式与 OIDC：[platform-auth-admin.md](./platform-auth-admin.md)。
- 异步哈希后的实时身份、令牌与权限复核：[async-auth.md](./async-auth.md)。
- 属性变异的真实执行、SQL 夹具清理与错误分类：[property-fixtures.md](./property-fixtures.md)。

- `npm test` = `node --test "test/**/*.test.js"` then `node scripts/smoke.js`, and needs `TEST_DATABASE_URL` (an admin connection string for PostgreSQL or MySQL; each test creates and drops its own database). Without it, database tests are skipped with a loud message; with `CI=true` a missing value is an error. CI runs the suite against both `postgres:17-alpine` and `mysql:8.4`.
- 用户要求（2026-12-07）：测试与构建只在 CI 上跑，不在本机跑；提交后用 `gh run list` / `gh run view --log-failed` 看分支 CI 结果。项目目录与 worktree 不得留下测试产物（`.test-runtime/`、`data/` 等）。
- 测试文件默认**并行、跨平台**运行（CI 为 Linux）。服务对写请求“提交后才响应”，所以拿到响应后直接读库即可（`openStore(server.database).readAll()`，不取实例锁，服务运行时也能读）。禁止用固定 sleep 等落库，禁止 `--test-force-exit` 掩盖挂起。
- `test/helpers/server.js` 的 `startServer(env, initialData)`：只在给了 `initialData` / `seed` 时写库，默认设置与目的地播种由服务自己的启动迁移完成。需要跑占实例锁的脚本（`runScript` 里的 `db.init()`、`grant-admin.js`）时先 `server.halt()`，之后 `server.restart()` 在同一个库、同一个 `DATA_DIR` 上重启（JWT 密钥与 `master.key` 不变）；`stop()` 才回收自建的库和目录。加载测试辅助模块会把 `DATA_DIR` 指到临时目录，测试进程里 require `src/config` 不会在仓库里建 `data/`。
- 集成测试通过管理 API 或测试数据助手准备业务设置，不从环境变量播种设置或按账号提权。运行时设置用例须验证保存后不重启即可生效；密钥留空保留、`null` 清除，响应与审计均不含明文或密文。
- Integration tests spawn the real server through `startServer` on a random port with a temp `DATA_DIR` and its own database, wait for the `listening` log line, then use global `fetch`. Stop it in `t.after()`.
- 外部服务（OIDC IdP、AI 提供方、华为）使用监听端口 0 的本地 `http.createServer` 模拟，测试不访问互联网。

## Git

- Conventional Commits (`feat(admin): …`, `fix(auth): …`, `test(oidc): …`, `ci: …`, `build(docker): …`, `docs: …`, `chore: …`). Subject in English or Chinese, imperative, ≤ 72 chars.
- **No attribution trailers** of any kind (`Co-Authored-By`, `Signed-off-by`, "Generated with …").
- Commit after every verified change. See `AGENTS.md` → 项目规则.
