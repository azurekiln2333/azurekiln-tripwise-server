# Move admin-panel settings out of .env

## Goal

`.env` holds only Tripwise's own deployment configuration. Everything that can be set in the admin panel is stored and edited only there, including SSO. A single downloaded `docker-compose.yml` can still pull and run the app, with or without `.env`.

## User requirements (2026-12-06, verbatim intent)

- 不要在 env 配除了本程序的部署配置以外的东西。
- 后台面板的设置项，包括 SSO 之类，全部不要保存在 env 文件。
- 必须做到没 env 有 env 都能正常跑，必须灵活。
- 单独一个 `docker-compose.yml` 能拉取项目和部署（已满足，本任务不得破坏）。
- 网关模式（`OAUTH2_*`）整个删掉，只用 SSO。
- 首个管理员：日志打印一次性初始化码。
- `CORS_ORIGINS`、`WEB_API_ORIGINS`、令牌有效期移到管理面板。

## Requirements

### R1. What stays in `.env`

Only these variables remain readable from the environment:

- Server and runtime: `PORT`, `HOST`, `DATA_DIR`.
- Deployment secrets: `JWT_SECRET`, `SETTINGS_ENCRYPTION_KEY`.
- Reverse proxy: `PUBLIC_URL`, `TRUST_PROXY`.
- Emergency switch: `FORCE_PASSWORD_LOGIN`. It recovers access when no admin can reach the panel, so it cannot live in the panel.
- Compose and Watchtower knobs: every `TRIPWISE_*`, `COMPOSE_PROJECT_NAME`, `WATCHTOWER_*`, `DOCKER_SOCKET`. These are read by Compose only, not by the app.

Development and test overrides (`WEB_DIR`, `APP_VERSION`, `OIDC_ALLOW_INSECURE_HTTP`) may stay readable in code for tests and the image build. They are removed from `.env.example` and the deployment docs.

### R2. Moved to the admin panel

Each group becomes a panel form, is stored in `db.json` settings, and is no longer read from the environment:

| Group | Fields | Secret handling |
|---|---|---|
| AI assistant | API base URL, API key, model, timeout | API key encrypted with the existing secretbox; never returned or logged |
| Huawei Account Kit | client ID, client secret, token URL, userinfo URL | client secret encrypted; never returned |
| Access / CORS | `CORS_ORIGINS` list, `WEB_API_ORIGINS` list | none |
| Sessions | access-token TTL, refresh-token TTL | none |
| SSO | already in the panel | the env seeding path (`SSO_ENABLED`, `SSO_PROVIDER_NAME`, `OIDC_*`) is removed |

- A saved change takes effect without restarting the server.
- Secret fields behave like the current SSO client secret: blank means keep, an explicit clear removes it, and the panel shows only whether a value is saved.
- Defaults when nothing is saved match today's env defaults: AI unavailable, Huawei unavailable, CORS `*`, CSP `connect-src 'self'`, access TTL 7200 s, refresh TTL 2592000 s.
- Invalid values are rejected with field-level Chinese errors, using the current validators (for example, `WEB_API_ORIGINS` origin rules and the LLM timeout range 1000–120000 ms).
- Every change writes an audit event that contains no secret values.

### R3. Gateway mode removed

- Delete `OAUTH2_*` and `INTROSPECTION_CACHE_MS`, `src/oauth2.js`, the gateway branches in auth, refresh, logout, introspect and register, gateway session storage, the gateway test files, and the gateway wording in the web UI and docs.
- After this change, the login methods are local password, Huawei and OIDC SSO.
- `/api/health` and `/api/auth/config` keep the `authMode` field fixed at `'local'`, so existing Flutter and HarmonyOS clients do not break.
- Existing `db.json` files that contain `gatewaySessions` or users with `source: 'gateway'` must still load. Additive-migration rule: old fields stay in place and are only ignored.

### R4. First admin without `ADMIN_ACCOUNTS`

- Remove `ADMIN_ACCOUNTS`.
- When the server starts and no active admin exists, it generates a one-time bootstrap code and prints it to the startup log. It never prints the code again after an admin exists.
- A signed-in user who submits a valid code becomes admin. The code then becomes invalid, and the action is audited. The admin panel offers a place to enter the code.
- The code must be long enough that it cannot be guessed. Only a hash is stored, comparisons use constant time, and attempts are rate-limited.
- Restarting before the code is used invalidates the old code and prints a new one.
- `scripts/grant-admin.js` stays as the offline recovery path.

### R5. Compose and docs

- `docker-compose.yml` and `docker-compose.build.yml` keep working as they do today: all values come from `${VAR:-default}`, and `.env` is optional.
- `.env.example`, README, `docs/deploy.md`, `docs/sso.md`, `docs/web.md`, `docs/admin.md` and `docs/admin-panel.md` describe only the R1 variables, and point every moved setting to the panel.
- Trellis specs are updated so that "new settings get a line in `.env.example`" no longer applies to panel settings.

## Acceptance Criteria

- [x] `git grep` for each moved variable name (`LLM_`, `HUAWEI_`, `CORS_ORIGINS`, `WEB_API_ORIGINS`, `ACCESS_TOKEN_TTL`, `REFRESH_TOKEN_TTL`, `ADMIN_ACCOUNTS`, `SSO_ENABLED`, `SSO_PROVIDER_NAME`, `OIDC_ISSUER`, `OIDC_CLIENT_`, `OIDC_SCOPES`, `OIDC_ADMIN_`, `OAUTH2_`, `INTROSPECTION_CACHE_MS`) returns no hits in `src/`, `.env.example`, `README.md` or `docs/`. Archived task folders are excluded.
- [x] Setting any moved variable in the server's environment has no effect. A test covers at least LLM, Huawei, CORS and TTL.
- [x] The admin panel can save and read back the AI, Huawei, CORS/CSP and TTL settings. Secrets are never returned in any response, audit event or log line. The new values apply to the next request without a restart.
- [x] A fresh `DATA_DIR` with no `.env` starts, prints a bootstrap code, and allows one registered user to become admin with that code. A second use of the same code fails, and so does any use after an admin exists.
- [x] A `db.json` written by the current `main` (with `gatewaySessions` and gateway users) loads without errors and without data loss.
- [x] `npm test` passes locally. The branch PR and the post-merge `main` CI pass, including `docker-smoke`, which still verifies compose with and without `.env`.
- [ ] Web admin panel views work at 390 px and 1280 px, in light and dark, in the existing MD3 small-radius style. (Static CSS review only; not yet checked in a real browser.)

## Out of scope

- Changing how `JWT_SECRET` or `SETTINGS_ENCRYPTION_KEY` are provided.
- Importing values from an old `.env` into the panel. The user did not ask for it; add it only if requested.
- Changes to the azurekiln-oauth2 project.
