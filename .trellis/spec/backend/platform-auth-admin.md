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
- Prevent disabling/deleting/demoting oneself and removing the last active admin. When the **persisted** password switch is false, retain an active admin with a nonblank `ssoSubject`, including during emergency password access.
- User deletion cascades trips and favorites across local id and legacy `gatewaySub`. Destination deletion cleans favorites; draft destinations are excluded from public list/detail and favorite writes. Seeding is idempotent, including after an admin deletes the entire catalog.
- Destination creation requires name (1–40), region, summary and integer suggestedDays (1–14). Optional id is a unique `^[a-z0-9-]{2,40}$` string; absent id becomes `dest-<8 hex>`. Names are unique ignoring case. Tags are ≤8 strings, highlights strings, dailyPlan a string matrix, published a boolean; id is immutable on update.
- `db.addEvent({ actor, action, target, detail })` stores `{ id, at, actor: { id, account }, action, target: { type, id, label }, detail }`, newest first, capped at 1000. `listEvents({ limit, before })` uses `event.at < before`. Record operations and safe labels, never passwords, bearer tokens or client secrets.

### Local and gateway sessions

- Locally signed JWTs are checked before gateway introspection, even in gateway mode. `typ`, expiry, `jti` revocation, user existence/disabled state and session version all apply. SSO local JWT logout stays local.
- `invalidateSessions(user)` monotonically advances ISO `tokensValidAfter` by at least 1 ms and revokes registered gateway sessions. Local tokens contain `session` equal to that value and an `iat` at/after the cutoff. This handles two resets within one millisecond.
- `registerGatewaySession({ token, tokenType, userId, version, expiresAt, gatewaySub })` stores only a SHA-256 digest, never the raw token. Registered sessions must match token type, user id and current version, be active and unexpired. Upstream `iat` does not override this local version.
- A deleted mapped identity must not fall through to a usable `user: null` legacy identity. Persistent `gatewayTombstones` and session rows block it after restart. Recreating the same account does not revive previously unregistered tokens. Truly unmapped legacy access keeps its prior compatibility; legacy refresh still needs a valid local user mapping.
- Gateway login/refresh snapshot identity/version before awaiting upstream and re-read before returning credentials. Reset/delete/disable during the await must prevent issuance. Introspection and authenticated routes use the same local revocation checks.

### Login switches and OIDC boundaries

- `getLoginMethods()` applies `FORCE_PASSWORD_LOGIN=1` to the effective password setting without rewriting persisted switches. `getEffectiveMethods()` additionally gates registration on password plus gateway register URL, Huawei on client id/secret, and SSO on `enabled && configured`. `methods` keeps all four boolean keys, including false values.
- `updateLoginMethods(next, actor)` validates all three booleans. Turning password off requires configured/enabled SSO and an active SSO admin. `assertNotLockout({ password, ssoEnabled })` also prevents disabling SSO while persisted password is false; emergency override cannot bypass that rule. Existing sessions remain valid merely when a method is disabled.
- `src/oidc.js`: protocol primitives, discovery/JWKS, PKCE S256, state/nonce, signature/claim verification and identity extraction; no DB settings ownership.
- `src/secretbox.js`: AES-256-GCM with a 32-byte hex/base64 `SETTINGS_ENCRYPTION_KEY` or protected `DATA_DIR/master.key`. Persist `clientSecretEnc` (`v1:iv:tag:ciphertext`), not plaintext. Losing a required key is a recovery error, never permission to replace it silently.
- `src/sso-config.js`: validate/encrypt/sanitize stored settings, environment seed only when issuer is empty, callback calculation and lockout invocation. Each store instance reads current `db.load().settings.sso`; no independent cached settings truth.
- `src/sso-users.js`: match `(ssoIssuer, ssoSubject)`, never auto-link by email. A nonempty domain allowlist and email-based admin promotion both require `email_verified === true`. Existing disabled users cannot log in.
- `src/routes/oidc.js`: in-memory transactions (10 minutes), one-time codes (60 seconds), cookie/redirect flow and local token issuance. A transaction/code is consumed before further validation. Callback rechecks live enabled/configured state after all upstream awaits and before user creation/promotion/code issuance; exchange rechecks before token issuance.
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
- Bad: delete a gateway user, restart, recreate the account, then send old access/refresh: both remain refused while a fresh login works. Reset during a blocked upstream refresh also refuses issuance.

## 6. Tests Required

- `test/admin.test.js`: guards, safe response fields, CRUD, owner transfer, shared validation and audit. `test/migration.test.js` covers additive migration, one-time destination seeding and audit retention.
- `test/auth-platform.test.js`, `test/auth-gateway-sessions.test.js`, `test/auth-gateway-compat.test.js`: same-ms local reset, gateway rotation/reset/disable/delete/recreate, delayed upstream responses, legacy ownership and local SSO logout in gateway mode.
- `test/login-methods.test.js`, `test/sso-config.test.js`: effective flags, exact 403/409, emergency restart preserving persisted false, no lockout through recovery override.
- `test/oidc.test.js`, `test/oidc-client.test.js`, `test/oidc-ttl.test.js`, `test/secretbox.test.js`, `test/sso-users.test.js`: real local mock IdP PKCE flow, claim tampering, callback/exchange replay, secret redaction/encryption, switch changed during token await, exact TTL boundaries 59999/60000 and 599999/600000 ms.
- Before offline fixture edits, wait for the expected persisted state, stop the server, then edit. Close services before recycling temporary directories; unit DB fixtures flush pending writes with `saveNow()` before recycling. Never use arbitrary sleeps or force-exit to mask races.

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

Likewise, returning upstream `active: true` alone is wrong after a local reset; apply the registered local session version, deletion record and active-user checks before accepting it.
