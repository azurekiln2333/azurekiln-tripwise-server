# Design: move admin-panel settings out of .env

Read with `prd.md`. Specs: `.trellis/spec/backend/index.md`, `platform-auth-admin.md`, `static-hosting.md`, `container-deployment.md`, `.trellis/spec/frontend/index.md`, `connection-auth-admin.md`.

## 1. Boundary

`src/config.js` stays the only place that reads `process.env`, and it reads only these variables:

`PORT`, `HOST`, `DATA_DIR`, `WEB_DIR`, `APP_VERSION`, `JWT_SECRET`, `SETTINGS_ENCRYPTION_KEY`, `PUBLIC_URL`, `TRUST_PROXY`, `FORCE_PASSWORD_LOGIN`, `OIDC_ALLOW_INSECURE_HTTP`

The last three groups are kept for tests, the image build and emergency recovery. `WEB_DIR`, `APP_VERSION` and `OIDC_ALLOW_INSECURE_HTTP` are not documented as deployment settings.

The following are removed from `config.js`: `webApiOrigins`, `corsOrigins`, `accessTokenTtlSeconds`, `refreshTokenTtlSeconds`, `adminAccounts`, `llm`, `oauth2`, `huawei`, `introspectionCacheTtlMs`, `sso`. `parseWebApiOrigins` moves to the new settings module, because it validates panel input now.

## 2. Storage (`db.json`)

All new data is additive under `data.settings`. `db.load()` fills defaults in the same way `loginMethods` and `sso` are filled today.

```js
settings.ai = { baseUrl: 'https://api.openai.com/v1', apiKeyEnc: null, model: '', timeoutMs: 60000, updatedAt: null }
settings.huawei = { clientId: '', clientSecretEnc: null,
  tokenUrl: 'https://oauth-login.cloud.huawei.com/oauth2/v3/token',
  userInfoUrl: 'https://account.cloud.huawei.com/oauth2/v3/userinfo', updatedAt: null }
settings.access = { corsOrigins: [], webApiOrigins: [], updatedAt: null }
settings.sessions = { accessTokenTtl: 7200, refreshTokenTtl: 2592000, updatedAt: null }
settings.bootstrap = { codeHash: null, createdAt: null, attempts: 0 }   // runtime only, see §5
```

- Secrets are stored as `*Enc`, using `secretbox.encrypt` (`v1:iv:tag:ciphertext`) like `clientSecretEnc`. They are decrypted only at the point of use.
- Existing fields stay where they are: `gatewaySessions`, `gatewayTombstones`, `user.gatewaySub`, `source: 'gateway'`. Nothing reads or writes them any more. No migration deletes them, per the spec rule against removing fields.

## 3. Modules

New `src/app-settings.js`: one module that owns the four new groups. The existing SSO store keeps owning `settings.sso`.

- `get(group)` returns the normalized stored value with defaults applied.
- `sanitize(group)` returns a value that is safe for responses: secrets are replaced by `hasApiKey` / `hasClientSecret`.
- `validate(group, input, current)` returns the next stored value or throws `{status:400, code:'invalid_request', fields}`.
  - Secret field semantics: omitted or `''` keeps the current value, `null` clears it, and a non-empty string replaces it.
- `save(group, input, actor)` runs validate, persists with `db.scheduleSave()`, and calls `db.addEvent({action:'settings.<group>'})`. The event detail never contains secret values.
- Helpers for request handling: `llm()` returns the decrypted runtime config, or null when unconfigured. `huawei()` works the same way. `corsOrigins()`, `webApiOrigins()` and `ttl()` return the stored values.

Validation rules:

- `ai.baseUrl`: an http(s) URL. Trailing slashes are trimmed.
- `ai.timeoutMs`: an integer from 1000 to 120000. This is the same range as today's `boundedTimeoutMs`, but out-of-range input is rejected rather than clamped.
- `ai.model`: a trimmed string of at most 200 characters.
- `huawei.*Url`: https URLs only.
- `access.*Origins`: each entry is validated with the current `parseWebApiOrigins` rules (pure origin, no credentials, no path or wildcard), then deduplicated. At most 50 entries.
- `sessions.accessTokenTtl`: an integer from 300 to 86400.
- `sessions.refreshTokenTtl`: an integer from 3600 to 31536000, and no less than `accessTokenTtl`.

Call sites switch from `config.X` to `appSettings.X()`, read per request so a save applies without a restart:

| Current | New |
|---|---|
| `src/routes/ai.js` `config.llm.*` | `appSettings.llm()` read at the start of each request |
| `src/huawei.js` `config.huawei.*` | `appSettings.huawei()` |
| `src/settings.js` Huawei effective check | `Boolean(appSettings.huawei())` |
| `src/server.js` `cors()` | `appSettings.corsOrigins()` |
| `src/static.js` constant `CSP` | build the CSP per response from `appSettings.webApiOrigins()` (cache it per `settings.access.updatedAt`) |
| `src/auth.js` `issueLocalTokens` TTLs | `appSettings.ttl()` |

Changing a TTL affects only tokens issued after the change. Existing tokens keep their embedded `exp`.

## 4. Admin API

The response of `GET /api/admin/settings` is extended. `authMode` stays as `'local'` for compatibility.

```
{ loginMethods, effectiveMethods, sso, callbackUrl,
  ai: { baseUrl, model, timeoutMs, hasApiKey, configured },
  huawei: { clientId, tokenUrl, userInfoUrl, hasClientSecret, configured },
  access: { corsOrigins, webApiOrigins },
  sessions: { accessTokenTtl, refreshTokenTtl },
  huaweiConfigured, authMode: 'local' }
```

`huaweiConfigured` and the old `ai.model` / `ai.baseUrlHost` fields stay for one release so the current panel build keeps working during a rolling update. The new panel reads the new fields.

New routes, all behind `requireAdmin`, registered from a new `src/routes/admin-settings.js` so `routes/admin.js` stays a registration-only change:

| Route | Body | Response |
|---|---|---|
| PUT `/api/admin/settings/ai` | `{ baseUrl?, apiKey?, model?, timeoutMs? }` | `{ ai }` (sanitized) |
| PUT `/api/admin/settings/huawei` | `{ clientId?, clientSecret?, tokenUrl?, userInfoUrl? }` | `{ huawei }` |
| PUT `/api/admin/settings/access` | `{ corsOrigins: string[], webApiOrigins: string[] }` | `{ access }` |
| PUT `/api/admin/settings/sessions` | `{ accessTokenTtl, refreshTokenTtl }` | `{ sessions }` |
| POST `/api/admin/settings/ai/test` | optional draft | `{ ok, model?, error?, error_description? }`. Makes one minimal `/models` or chat call with a 10 s cap; never echoes the key |

Errors use the standard shape `{error, error_description, fields?}`.

## 5. First-admin bootstrap

- On startup, after `db.load()`: if there is no user with `role==='admin' && !disabled`, generate `code = crypto.randomBytes(16).toString('base64url')` and store `settings.bootstrap = { codeHash: sha256(code), createdAt, attempts: 0 }`. Print one log line: `[tripwise-server] 初始化管理员：登录后在 /admin 输入初始化码 <code>`. The code itself is never written to `db.json`.
- If an active admin exists, clear `settings.bootstrap` and print nothing.
- `POST /api/admin/bootstrap` with `{ code }`, behind `requireAuth` (not admin):
  - If an active admin already exists, or `codeHash` is null: return 409 `bootstrap_closed`.
  - If `attempts >= 10`: return 429 `too_many_attempts` until the next restart issues a new code.
  - Compare `sha256(input)` with `codeHash` using `timingSafeEqual`. On a mismatch, increment `attempts` and return 403 `invalid_code`.
  - On a match: set `user.role='admin'`, call `invalidateSessions(user)` so the client re-logs in and gets a token that reflects the role, clear `settings.bootstrap`, add the audit event `user.bootstrap_admin`, and return `{ user: publicUser(user) }`.
- `GET /api/auth/config` gains `bootstrapOpen: boolean`, so the admin login screen can show a "输入初始化码" form to a signed-in non-admin user.
- Restarts: each start issues a new code while no admin exists, so the newest log line always holds the valid code.

## 6. Gateway removal

Delete:
- `src/oauth2.js`.
- `test/auth-gateway-compat.test.js` and `test/auth-gateway-sessions.test.js`.
- Gateway cases inside `test/admin.test.js`, `test/auth-platform.test.js` and `test/login-methods.test.js`.
- The `OAUTH2_*` env in `test/helpers/server.js`.

Edit:
- `src/auth.js`: `authenticate` handles local JWT only. Remove the `gateway*` helpers and `registerGatewaySession` / `registeredSessionUser`. `invalidateSessions` keeps advancing `tokensValidAfter` and drops the gateway revocation.
- `src/routes/auth.js`: register, login, refresh, logout and `/api/introspect` keep only the local branch. The Huawei route drops `huawei_gateway_unsupported`.
- `src/db.js`: stop exporting gateway session helpers. Keep the fields in loaded data (§2). `findUserByIdOrSub` style lookups that also match `gatewaySub` may stay, because they only widen matching for legacy data.
- `src/settings.js`: registration no longer depends on gateway.
- `src/server.js`: startup log loses the gateway lines. `/api/health` keeps `authMode:'local'`.
- `web/assets/app.js`, `web/assets/admin.js` and `web/assets/api.js`: remove the "网关认证 / OAuth2 网关" wording and keep the source label `gateway: '网关（旧）'` for legacy users in the admin user list.

## 7. Admin panel UI (`web/assets/admin.js`, `admin-api.js`)

The settings view gets these panels, in this order, using the existing `field`/`check` helpers and the MD3 small-radius style:

1. SSO 提供方 (unchanged)
2. 登录方式 (gateway badge removed)
3. 只保留 SSO 登录 guide. The recovery note mentions `FORCE_PASSWORD_LOGIN=1` and `grant-admin.js`, not `ADMIN_ACCOUNTS`.
4. AI 行程助手: base URL, model, timeout, API key (password input; "已保存，留空不修改"; clear checkbox), 测试连接, 保存.
5. 华为账号: client ID, client secret (same pattern), advanced URLs in a `<details>`, 保存.
6. 跨域与连接: two textareas, one origin per line, with field errors.
7. 登录会话: two number inputs, in seconds, with hint text showing hours and days.

The demo/offline mode keeps showing `demoUnsupported()` for all of these. `admin-api.js` adds `updateAi`, `testAi`, `updateHuawei`, `updateAccess`, `updateSessions` and `bootstrap`, with demo stubs that return `unsupported`.

## 8. Tests

- Replace env-seeded setups in tests with panel API calls or a `seedSettings(dataDir, settings)` helper that writes `db.json` before start:
  - `ADMIN_ACCOUNTS` (about 15 call sites): bootstrap a first admin through the helper or `grant-admin`-style seeding.
  - `SSO_ENABLED`/`OIDC_*` (oidc.test.js): seed `settings.sso` through the helper, with the secret encrypted by secretbox using the test key.
  - `LLM_*` (smoke.js): set AI config through `PUT /api/admin/settings/ai` after creating an admin, or seed it.
- New tests:
  - `test/app-settings.test.js`: validation matrix, secret keep/clear/replace, sanitize never leaks, audit has no secrets.
  - Runtime effect without restart: CORS header, CSP header, TTL in new tokens, AI unavailable → available, Huawei.
  - Env ignored: start with `LLM_API_KEY`, `CORS_ORIGINS`, `HUAWEI_CLIENT_ID` and `ACCESS_TOKEN_TTL` set and assert that none take effect.
  - Bootstrap: code printed once, single use, closed after an admin exists, rate limit, a restart rotates the code, and the code is never present in `db.json`.
  - Legacy `db.json` containing `gatewaySessions` and a `source:'gateway'` user loads, and that user can still be listed and deleted by an admin.
- `docker-smoke` and the compose files stay unchanged. Re-run CI to confirm.

## 9. Compatibility and rollback

- Breaking change for operators: AI, Huawei, CORS, CSP origins, TTLs, SSO env seeding and `ADMIN_ACCOUNTS` set in `.env` stop working after upgrade, and must be re-entered in the panel. README and `docs/deploy.md` get a short "升级说明" section listing every removed variable and where it moved.
- Gateway-mode deployments stop working. None are known; the user confirmed removal.
- Rollback: `git revert -m 1 <merge>`. The old code ignores the new `settings.*` groups, and the additive data shape means the old version still loads `db.json`. Pin `TRIPWISE_IMAGE=…:sha-<previous>` for the container.
