# Browser connection, authentication and management contracts

## 1. Scope / Trigger

Read before changing `web/assets/api.js`, `admin-api.js`, login views or their tests. The application remains vanilla JS with no build/runtime dependency. Backend signatures live in [platform-auth-admin.md](../backend/platform-auth-admin.md); CSP/API-origin configuration lives in [static-hosting.md](../backend/static-hosting.md). Preserve existing page features, interaction and visual tokens from [index.md](./index.md).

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
TW.admin.events.list(query)

loadApi({ href, fetchImpl, storage, sessionStorage } = {})
// => { TW, context, location, requests, replacements, assignments,
//      localStorage, sessionStorage }
```

`loadApi` is exported by `test/helpers/web-sandbox.js`, with `memoryStorage` and `response`. It loads the real api.js into a Node vm; it does not create a browser or start a real server.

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

- `authConfig` returns a clone of its cache; force/reconnect refresh it. Only a 404 uses the legacy-method compatibility response. Network/500 failures must remain errors rather than enabling buttons by default.
- Render only enabled server flags. Password false hides credentials and registration; register false hides registration; Huawei and SSO follow their flags. SSO-only shows a single primary provider button. Admin login has no registration entry. Escape provider names like any external text.
- Admin logout refreshes `authConfig({ force: true })`, so setting changes are visible immediately at its login gate.
- Capture `#sso_code` and `?auth_error` synchronously during api.js evaluation, before routers or asynchronous startup; remove only callback parameters with `history.replaceState`. Keep unrelated query/hash data.
- Exchange a captured code once, via POST `{ code }` without a bearer header, after remote connection. Failed exchange never establishes a session or retries a consumed code. Errors use the safe `SSO_ERRORS` mapping; unknown reason text is not echoed as HTML.
- `ssoLogin` sends `next=/admin` only for exact `/admin`; every other input maps to `/`. Do not use a provider URL read from browser-local configuration.

### Management client and views

- admin.html loads api.js → admin-api.js → admin.js. Views call `TW.admin.*`; the adapter delegates remote calls through `TW.get/post/put/del`, retaining shared auth/refresh/errors. It does not call fetch or store credentials itself.
- Each adapter access selects demo/remote from current connection state. Query construction omits null, undefined, empty string and `all`, but retains false; ids use `encodeURIComponent`.
- Demo users/trips/destinations read/write `TW.demoAdmin` and keep server envelopes. Partial writes merge the current record, preserving days, notes, ownership and destination dailyPlan. The server is authoritative for production permission and validation.
- Demo settings and event-list requests reject `demo_unsupported`; never report fake successful SSO/settings writes. Demo destination publication filters accept booleans and `true`/`false` strings.
- Users, trips and destinations list methods return `{ items, total }`; events returns only `{ items }`. Trip detail/write responses return `{ trip }`, user writes `{ user }`, destination writes `{ destination }`, deletes `{ deleted: true }`. SSO test checks `ok`, not just HTTP status.
- Rendering settings uses `hasClientSecret`; the secret input remains empty and an empty submitted value retains the stored secret. Role checks show the management UI only to admins, with server-side guards still required.
- Preserve the small-radius, border-based, light/dark UI and keyboard dialog behavior. Changes to shared UI require checking both front and management pages at 390/1280px.

## 4. Validation & Error Matrix

| Trigger | Client result / required behavior |
|---|---|
| Request while pending/offline | `ApiError(0, 'offline', ...)`; no demo write |
| Remote fetch throws | `ApiError(0, 'network', ...)` |
| Identity, login or connection changed while request awaited | `ApiError(0, 'session_changed', ...)`; preserve newer session |
| Non-auth request still 401 after refresh/retry | Clear session, notify onAuthLost, `session_expired` |
| 403 `account_disabled`, including refresh | Clear session, notify exact `account_disabled`; do not mask it as expiry |
| Other API failure | Preserve status and server `error`/`error_description` in ApiError |
| Auth config 404 | Legacy compatibility flags only |
| Auth config other failure | Error; no legacy fallback |
| SSO callback reason / failed exchange | `{ ok: false, code, message }`; safe Chinese mapping, no credentials |
| Demo settings or events list | `ApiError(0, 'demo_unsupported', ...)` |
| Ordinary user opening admin | Permission state and return-to-front link; no admin content |

## 5. Good / Base / Bad Cases

- Good: two concurrent protected requests share one refresh; a third old 401 arriving after rotation uses the new token once and preserves login.
- Base: same-origin HTTP page connects to live API; explicit demo is tab-scoped; file preview can fall back to demo. Existing route/filter/export controls stay available.
- Bad: request A begins refreshing, user logs out and back into the same account, request B gets 401. B must start a refresh for the new login; A cannot overwrite or expire it, even if the server issued identical token strings.
- Bad: admin changes to SSO-only and signs out. Both login pages show only SSO; password/register/Huawei API attempts return 403 independently of hidden buttons.

## 6. Tests Required

- `test/web-api.test.js`: base selection, explicit demo vs offline, no demo-store writes on failure; synchronous callback cleanup, one exchange without Authorization; config cache/force/404-only fallback; delayed refresh after logout/re-login/service switch, staggered 401 and delayed response body.
- `test/web-admin-api.test.js`: methods/paths/body/query encoding, false filters, safe fields, mode switching, demo partial updates and unsupported operations.
- `test/web-app.test.js`: server flags, escaped provider names, SSO-only hiding and admin-entry role behavior.
- Use `loadApi` to inspect `requests`, `replacements`, `assignments` and storage snapshots. Use deferred promises to control ordering; assert final credentials and outgoing token, not merely request counts.
- UI acceptance uses a real local server/mock IdP: provider round-trip, post-logout flags, role gate, settings secret blank, no console/CSP errors or horizontal overflow at 390/1280px in light/dark. The Node vm tests do not prove layout.

## 7. Wrong vs Correct

```js
// Wrong: treats false as absent and drops a draft-only filter.
if (value) params.set(key, value);

// Correct: preserve boolean false, omit only the explicit empty/all values.
if (value !== '' && value != null && value !== 'all') {
  params.set(key, String(value));
}
```

Wrong: reuse a global refresh promise solely because the user id matches. Correct: bind it to the captured session, connection and auth generations; re-check them before writing tokens and before retrying the protected request.
