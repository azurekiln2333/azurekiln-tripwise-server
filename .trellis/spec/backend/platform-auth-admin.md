# Platform management and authentication contracts

## 1. Scope / Trigger

Read before changing management routes, user/session state, login switches or OIDC. The implementation is in `src/routes/admin.js`, `src/admin-shape.js`, `src/auth.js`, `src/db.js`, `src/settings.js`, `src/routes/auth.js` and the SSO modules below. Keep existing mobile API shapes additive. Static/CSP and container contracts remain in [static-hosting.md](./static-hosting.md) and [container-deployment.md](./container-deployment.md).

## 2. Signatures

All `/api/admin/*` routes use `auth.requireAdmin(handler)`. `requireAuth` sets `ctx.auth`; an active `ctx.auth.user.role === 'admin'` is required. Public identity is exactly `publicUser(user) -> { id, account, nickname, source, role }`.

| Method / path | Request | Successful response |
|---|---|---|
| GET `/api/admin/overview` | — | `{ counts, recentTrips, destinationDistribution, events, attention }` |
| GET `/api/admin/users` | `q, role=user\|admin, status=active\|disabled, page, pageSize` | `{ items: AdminUser[], total }` |
| POST `/api/admin/users` | `{ account, nickname, password, role?, disabled? }` | 201 `{ user: AdminUser }` |
| PUT `/api/admin/users/:id` | `{ account?, nickname?, password?, role?, disabled? }` | `{ user: AdminUser }` |
| DELETE `/api/admin/users/:id` | — | `{ deleted: true }` |
| GET `/api/admin/trips` | `q, userId, status=upcoming\|ongoing\|past, page, pageSize` | `{ items: AdminTrip[], total }` |
| GET `/api/admin/trips/:id` | — | `{ trip: fullTripWithOwner }` |
| POST `/api/admin/trips` | `{ userId, title, destination, startDate, endDate, budget?, note? }` | 201 `{ trip: fullTripWithOwner }` |
| PUT `/api/admin/trips/:id` | Partial trip fields plus optional `userId` | `{ trip: fullTripWithOwner }` |
| DELETE `/api/admin/trips/:id` | — | `{ deleted: true }` |
| GET `/api/admin/destinations` | `q, published=true\|false, page, pageSize` | `{ items, total }`, including drafts |
| POST / PUT `/api/admin/destinations[/:id]` | Destination fields described below | 201 / 200 `{ destination }` |
| DELETE `/api/admin/destinations/:id` | — | `{ deleted: true }` |
| GET `/api/admin/settings` | — | `{ loginMethods, effectiveMethods, sso, callbackUrl, ai, huaweiConfigured, authMode }` |
| PUT `/api/admin/settings/login-methods` | `{ password, register, huawei }`, all booleans | `{ loginMethods, effectiveMethods }` |
| PUT `/api/admin/settings/sso` | Partial SSO configuration | `{ sso: SanitizedSso }` |
| POST `/api/admin/settings/sso/test` | Current configuration `{}` or draft fields | `{ ok: true, issuer, authorizationEndpoint, tokenEndpoint }` or `{ ok: false, error, error_description }` |
| GET `/api/admin/events` | `limit=50` (1–1000), optional `before` date | `{ items: Event[] }`, no `total` |
| GET `/api/auth/config` | Public | `{ authMode, methods: { password, register, huawei, sso }, sso }` |
| GET `/api/auth/oidc/login?next=/admin` | `next` allows only `/` and `/admin` | 302 to provider |
| GET `/api/auth/oidc/callback` | Provider authorization code/state and transaction cookie | 302 to `next#sso_code=...` or `next?auth_error=...` |
| POST `/api/auth/sso/exchange` | `{ code }` | `{ access_token, refresh_token, token_type, expires_in, user }` |

Only the three paginated admin resource lists use `{ items, total }`; defaults are page 1 / pageSize 20, pageSize ≤100. Public lists retain their original envelopes, such as `{ trips }`.

## 3. Contracts

### Management data and audit

- `AdminUser = { id, account, nickname, source, role, disabled, email, createdAt, updatedAt, lastLoginAt, tripCount }`. Use `toAdminUser`; do not spread DB users into a response.
- `AdminTrip = { id, title, destination, startDate, endDate, budget, owner, counts, updatedAt }`. `owner` is `{ id, account, nickname }` or null. `counts` includes activities, todos, packing, expenses, bookings, journal and members. Detail and write responses retain complete trip contents, including days and notes.
- Account/nickname/password validation is shared from `src/validators.js`. Account changes apply only to local users and preserve user id/data. Resetting a password, disabling a user or changing an account invalidates existing sessions. Re-enabling does not restore old tokens.
- Prevent disabling/deleting/demoting oneself and removing the last active admin. When the **persisted** password switch is false, retain an active admin with a nonblank `ssoSubject` and `ssoIssuer` exactly equal to the enabled/configured SSO issuer, including during emergency password access.
- User deletion cascades trips and favorites by the exact user id. Destination deletion cleans favorites; draft destinations are excluded from public list/detail and favorite writes. Seeding is idempotent, including after an admin deletes the entire catalog.
- Destination creation requires name (1–40), region, summary and integer suggestedDays (1–14). Optional id is a unique `^[a-z0-9-]{2,40}$` string; absent id becomes `dest-<8 hex>`. Names are unique ignoring case. Tags are ≤8 strings, highlights strings, dailyPlan a string matrix, published a boolean; id is immutable on update.
- `db.addEvent({ actor, action, target, detail })` stores `{ id, at, actor: { id, account }, action, target: { type, id, label }, detail }`, newest first, capped at 1000. `listEvents({ limit, before })` uses `event.at < before`. Record operations and safe labels, never passwords, bearer tokens or client secrets.

### Local sessions and initialization

- Password, Huawei and OIDC SSO login issue locally signed JWTs only. Access authentication checks `typ`, expiry, `jti` revocation, user existence/disabled state and session version. Refresh rotates local refresh tokens; logout and RFC 7662-shaped introspection remain local.
- `invalidateSessions(user)` monotonically advances ISO `tokensValidAfter` by at least 1 ms. Local tokens contain `session` equal to that value and an `iat` at/after the cutoff. This handles two resets within one millisecond.
- All production user constructors call `db.createUser()`, which initializes role, disabled, SSO bindings and session fields. Startup initializes settings and seeds destinations once; it does not patch user records from an undeployed data format. Trip/favorite ownership is the exact `user.id` used as the local token subject.
- With no usable admin, `bootstrap.ensureAdmin()` creates or restores `admin@tripwise.local`, generates a password and invalidates its prior sessions. The password appears only in that startup log; no initialization-code endpoint or environment account-promotion list exists. With a usable admin, restart leaves users and audit unchanged.
- `/api/health`, `/api/auth/config` and `/api/admin/settings` retain `authMode: 'local'` for client compatibility.

### Login switches and OIDC boundaries

- `getLoginMethods()` applies `FORCE_PASSWORD_LOGIN=1` to the effective password setting without rewriting persisted switches. `getEffectiveMethods()` additionally gates registration on password, Huawei on client id/secret, and SSO on `enabled && configured`. `methods` keeps all four boolean keys, including false values.
- `updateLoginMethods(next, actor)` validates all three booleans. Turning password off requires configured/enabled SSO and an active admin bound to its issuer. `isUsableSsoAdmin(user, sso)` is shared with administrator removal guards. `assertNotLockout({ password, ssoEnabled, sso })` evaluates the proposed SSO configuration before every save, including issuer replacement; emergency override cannot bypass the persisted-password rule. Rejection preserves settings, users and audit events. Existing sessions remain valid merely when a method is disabled.
- `src/oidc.js`: protocol primitives, discovery/JWKS, PKCE S256, state/nonce, signature/claim verification and identity extraction; no DB settings ownership.
- `src/secretbox.js`: AES-256-GCM with a 32-byte hex/base64 `SETTINGS_ENCRYPTION_KEY` or protected `DATA_DIR/master.key`. Persist `clientSecretEnc` (`v1:iv:tag:ciphertext`), not plaintext. Losing a required key is a recovery error, never permission to replace it silently.
- `src/sso-config.js`: validate/encrypt/sanitize stored panel settings, callback calculation and lockout invocation. Each store instance reads current `db.load().settings.sso`; no environment seed or independent cached settings truth.
- `src/sso-users.js`: match `(ssoIssuer, ssoSubject)`, never auto-link by email. A nonempty domain allowlist and email-based admin promotion both require `email_verified === true`. Existing disabled users cannot log in.
- `src/routes/oidc.js`: in-memory transactions (10 minutes), one-time codes (60 seconds), cookie/redirect flow and local token issuance. A transaction/code is consumed before further validation. Bind transactions and grants to issuer, client id, encrypted client secret and callback URL. Recheck that binding after login discovery, at callback entry, after all callback awaits and at grant exchange. Trust changes reject with existing `not_allowed` redirects or `invalid_grant` exchange errors; display-name changes remain harmless.
- Callback rechecks live enabled/configured state and applies the latest admin/domain/auto-create policy synchronously before user creation/promotion/code issuance. Removed promotion policy cannot promote a new user through an old snapshot; established user roles are retained. Exchange reads the current user's existence, disabled state and role before token issuance.
- Cookie `tw_oidc` is HttpOnly, SameSite=Lax, Path=/api/auth/oidc; Secure follows validated request security. Malformed cookie encoding is ignored. Only `/` and `/admin` are redirect destinations.
- `SanitizedSso` includes enabled, providerName, issuer, clientId, **hasClientSecret**, scope, callbackUrl, autoCreateUsers, allowedEmailDomains, adminSubjects, adminEmails and configured. Secret omitted/empty keeps it; null clears it. The management UI must not refill secret inputs.
- Issuer uses HTTPS, with loopback HTTP allowed only by `OIDC_ALLOW_INSECURE_HTTP=1`. Scope includes `openid`. Default callback resolution is stored callback → `PUBLIC_URL/api/auth/oidc/callback` → request origin; forwarded headers require `TRUST_PROXY=1`.

## 4. Validation & Error Matrix

JSON errors use `{ error, error_description }`; SSO setting validation may add `fields`.

| Condition | Result |
|---|---|
| Missing/invalid/revoked access; disabled account on protected route | 401 `invalid_token` |
| Authenticated ordinary user at admin route | 403 `forbidden` |
| Disabled password/register/Huawei method | 403 `login_method_disabled`, before body validation |
| Disabled user during login/refresh/exchange | 403 `account_disabled` |
| Invalid admin fields, pagination or SSO draft | 400 `invalid_request` |
| Duplicate account | 409 `account_exists` |
| Self/last-admin removal, non-local account rename, duplicate destination | 409 `conflict` |
| Login configuration would lock out admins | 409 `lockout_risk` |
| Missing management resource/target owner | 404 `not_found` |
| SSO test draft valid but discovery/JWKS fails | HTTP 200 `{ ok: false, error, error_description }`; caller checks `ok` |
| Missing/expired/consumed SSO code or deleted code owner | 400 `invalid_grant` |
| Valid SSO code but SSO has been disabled | 403 `sso_disabled` |
| OIDC login/callback failure | 302 `?auth_error=<reason>`, no token in query |

Redirect reasons: `sso_disabled`, `transaction_expired`, `provider_error`, `state_mismatch`, `missing_code`, `discovery_failed`, `token_exchange_failed`, `invalid_id_token`, `not_allowed`, `account_disabled`, `internal_error`. A missing encryption key maps to `discovery_failed` during login setup. Bad signature/nonce/audience/issuer/expiry and mismatched userinfo subject map to `invalid_id_token`.

## 5. Good / Base / Bad Cases

- Good: SSO admin completes PKCE login; admin closes password/register/Huawei; config returns three false flags and sso true, rejected methods return 403, disabling SSO returns 409.
- Base: old mobile user/trip/destination data retains existing fields; only `role` is added to publicUser. Unconfigured optional integrations remain unavailable without affecting health.
- Bad: deleting a user must not leave trips or favorites under that id, and recreating the same account must not revive old local credentials.

## 6. Tests Required

- `test/admin.test.js`: guards, safe response fields, CRUD, owner transfer, shared validation and audit. `test/migration.test.js` covers fresh SQL defaults, complete constructor fields, restart idempotency, one-time destination seeding/no revival after deletion, exact-id cascades and audit retention.
- `test/auth-platform.test.js`: initial-admin creation/restoration, startup-only password, same-ms local reset and disabled-user access/login/refresh rejection.
- `test/login-methods.test.js`, `test/sso-config.test.js`: effective flags, exact 403/409, emergency restart preserving persisted false, no lockout through recovery override.
- `test/sso-lockout.test.js`: real HTTP/SQL/restart checks for wrong/missing/disabled issuer membership, issuer handover, emergency override, last usable administrator removal and unchanged persisted state on rejection.
- `test/oidc-policy-freshness.test.js`: actual local-provider discovery/exchange/signature/userinfo awaits, stale issuer/client rejection, current policy, unchanged success, one-time consumption, cosmetic changes and current account state.
- `test/oidc.test.js`, `test/oidc-client.test.js`, `test/oidc-ttl.test.js`, `test/secretbox.test.js`, `test/sso-users.test.js`: real local mock IdP PKCE flow, claim tampering, callback/exchange replay, secret redaction/encryption, switch changed during token await, exact TTL boundaries 59999/60000 and 599999/600000 ms.
- Before offline fixture edits, `halt()` the server (it holds the database instance lock), edit the database, then `restart()` it on the same database and `DATA_DIR`. Reading needs no stop: a response means the write is committed. Close services before recycling temporary directories. Never use arbitrary sleeps or force-exit to mask races.

## 7. Wrong vs Correct

```js
// Wrong: a previously valid snapshot bypasses changes made during the await.
const status = settings.getSsoStatus();
await exchangeWithProvider();
if (status.enabled) createUserAndCode();

// Correct: after upstream work, re-read the shared store before synchronous writes.
await exchangeWithProvider();
const current = settings.getSsoStatus();
if (!current.enabled || !current.configured) return rejectSso();
createUserAndCode();
```

Likewise, a valid local signature alone is insufficient after a session reset; verify the current user, revocation state and session version before accepting a token.

## 8. Token-exchange diagnostic boundary

### Scope / Trigger

Applies to error metadata in `src/oidc.js` and the token-exchange catch in `src/routes/oidc.js`. Distinguish upstream credential rejection from an invalid grant without exposing provider text or changing login behavior.

### Signatures

```js
errorDiagnostics(error) -> { httpStatus: integer | null, oauthError: string }
// Non-2xx OidcError adds only these two safe diagnostic fields.
// Log: [sso] token exchange failed: http_status=<status|unknown> oauth_error=<classification>
```

### Contracts

- Status must be an integer in 100–599, without coercion. Invalid or unavailable status becomes `null` in the projection and `unknown` in the log.
- Provider `error` is accepted only as an exact member of `invalid_request`, `invalid_client`, `invalid_grant`, `unauthorized_client`, `unsupported_grant_type`, `invalid_scope`. No trimming, truncation, string conversion or pattern-based acceptance of arbitrary provider codes.
- Unknown/missing/non-string/nested/array/newline/oversized codes become `unknown_error`. Invalid JSON, oversized or unreadable non-2xx bodies become `invalid_response`. Keep the existing 1 MiB response limit and timeout; do not retry.
- Diagnostic projection revalidates metadata before logging, retaining only those six codes and the two local classifications. It never reads `reason`, `message`, `stack`, `cause`, URLs/query, authorization code, client secret, Authorization, PKCE verifier, tokens, raw body or `error_description`.
- Non-2xx errors retain no body, parsed payload or parser cause; their message is fixed. Existing reasons remain `provider_error` / `response_too_large` / `invalid_response` as applicable. Other failures with no metadata project to `null` / `unknown_error`.
- Callback failure remains an empty 302 to `<next>?auth_error=token_exchange_failed`, with transaction cookie cleared; no diagnostic data enters the API response, redirect or frontend.

### Validation & Error Matrix

| Input | Diagnostic result |
|---|---|
| 401 JSON `error: 'invalid_client'` | `401` / `invalid_client` |
| 400 JSON `error: 'invalid_grant'` | `400` / `invalid_grant` |
| 400 custom code, newline, long string, object, array, number, null or boolean | `400` / `unknown_error` |
| Non-2xx invalid JSON or body exceeding 1 MiB | Verified status / `invalid_response` |
| String, fractional, out-of-range or nonfinite status | `null` (log `unknown`), never echo the supplied value |
| Network/other error without safe metadata | `null` / `unknown_error`, never log its message or cause |

### Good / Base / Bad Cases

- Good: operators can distinguish 401 `invalid_client` and 400 `invalid_grant` in server logs while both callbacks retain the same frontend error.
- Base: successful PKCE, user mapping, local token issuance and TTL behavior are unchanged.
- Bad: provider reflects credentials into `error_description`, an unknown `error` or a nested cause; all are discarded, even if the error string looks syntactically harmless.

### Tests Required

`test/oidc-client.test.js` uses a real mock token endpoint for the six accepted codes, malformed shapes, invalid JSON and oversized bodies; asserts fixed message, safe metadata, absent cause and no retained provider text. Projection tests cover status bounds/types, every finite classification and forged message/cause fields. `test/oidc.test.js` asserts exact callback log lines, 302 target/cookie/body unchanged and absence of every request/response secret sentinel. PostgreSQL, MySQL, existing Playwright and Docker gates must pass in CI only.

### Wrong vs Correct

```js
// Wrong: any provider string (or a nested cause) can include credentials or forge a log line.
console.warn('[sso] token exchange failed:', error.reason || error.message, error.cause);
// Correct: the protocol owner provides a finite, revalidated projection only.
const diagnostic = oidc.errorDiagnostics(error);
console.warn(`[sso] token exchange failed: http_status=${diagnostic.httpStatus ?? 'unknown'} oauth_error=${diagnostic.oauthError}`);
```
