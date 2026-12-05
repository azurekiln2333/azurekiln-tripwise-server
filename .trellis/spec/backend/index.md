# Backend Development Guidelines

> Real conventions of `azurekiln-tripwise-server` (Node, CommonJS, zero dependencies). Read before touching `src/` or `scripts/`.

## Runtime & dependencies

- CommonJS with `'use strict';` at the top of every file. Node built-ins only (`http`, `crypto`, `fs`, `path`, global `fetch`). **Do not add npm dependencies** — the zero-dependency property is a product requirement (OIDC/JWKS/AES-GCM are all doable with `node:crypto`).
- Node `>=22` (CI and Docker use `.node-version`).
- All environment variables are read in `src/config.js` only; other modules import `config`. New settings get a line in `.env.example` with a Chinese comment.

## Layout

```
src/server.js        HTTP server: CORS, body parsing, router dispatch, static fallback, shutdown
src/router.js        Minimal router: router.get/post/put/delete(path, ...handlers), ":param" segments
src/config.js        Env → config object
src/db.js            JSON-file DB (db.json, atomic tmp+rename). Collection-level functions only
src/auth.js          Token issue/verify, publicUser(), requireAuth() (+ requireAdmin())
src/jwt.js           HS256 JWT sign/verify
src/oauth2.js        azurekiln-oauth2 gateway (password grant, refresh, RFC 7662 introspection)
src/huawei.js        Huawei Account Kit code exchange
src/catalog.js       Destination catalog (C2 migrates it to db.destinations seed data)
src/routes/<area>.js Each exports registerRoutes(router)
scripts/smoke.js     End-to-end smoke test (spawns the server on a random port with a temp DATA_DIR)
test/*.test.js       node:test unit/integration tests
web/                 Static frontend served on the same port (see frontend spec)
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

- Mutate through `db.js` functions; call `scheduleSave()` after mutations. Never `fs.writeFile` the DB from route code.
- Migrations are additive and idempotent inside `db.load()` (fill missing keys/fields). Never remove or rename existing fields — the Flutter / HarmonyOS clients read them.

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
- Management API, audit, local/gateway revocation, login switches and OIDC: [platform-auth-admin.md](./platform-auth-admin.md).

- `npm test` = `node --test "test/**/*.test.js"` then `node scripts/smoke.js`. Both must pass before every commit that touches `src/`.
- 测试文件默认**并行、跨平台**运行（CI 为 Linux）。断言读 `db.json` 前必须确保落盘：`db.scheduleSave()` 是 50ms 防抖，不能只等固定毫秒，也不能默认「先写文件再启动服务」的种入用户已存在。要么调用 `saveNow()`，要么服务写过的记录直接读 `server.dataDir/db.json`。禁止 `--test-force-exit` 掩盖挂起。
- 集成测试 spawn 的服务器默认 `OAUTH2_TOKEN_URL=''`（即 local 模式）。测试文件中用到的**每一个** `OAUTH2_*` registry 特性（登记/自省/停用）都必须在 `startServer` 里显式给全 URL；漏配会让用例在 CI 上静默退化成 local 模式。
- Integration tests spawn the real server (`spawn(process.execPath, ['src/server.js'], { env: { PORT, DATA_DIR } })`) on a random port with a temp `DATA_DIR`, wait for the `listening` log line, then use global `fetch`. Kill the child in `after()`.
- External services (OIDC IdP, LLM, Huawei, OAuth2 gateway) are mocked with local `http.createServer` instances on port 0 — never hit the internet in tests.

## Git

- Conventional Commits (`feat(admin): …`, `fix(auth): …`, `test(oidc): …`, `ci: …`, `build(docker): …`, `docs: …`, `chore: …`). Subject in English or Chinese, imperative, ≤ 72 chars.
- **No attribution trailers** of any kind (`Co-Authored-By`, `Signed-off-by`, "Generated with …").
- Commit after every verified change. See `AGENTS.md` → 项目规则.
