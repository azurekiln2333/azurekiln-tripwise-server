# Authentication after asynchronous work

## 1. Scope / trigger

Read before changing password hashing, registration/login, administrator user writes,
bootstrap or Huawei exchange. This records B/#17 as integrated in `2805d371`; it does
not claim that the separately recorded OIDC configuration counterexamples are fixed.
The existing HTTP contracts remain in [platform-auth-admin.md](./platform-auth-admin.md).

## 2. Signatures

- `passwords.hashPassword(password) -> Promise<string>`.
- `passwords.verifyPassword(password, stored) -> Promise<boolean>`.
- `bootstrap.ensureAdmin() -> Promise<null | { account, password }>`.
- Registration, password login, administrator create/update and bootstrap await the
  password operation. Server startup awaits bootstrap and SQL flush before listening.
- `hashActorIsCurrent(ctx, actor, session)` in `src/routes/admin.js` is synchronous.

## 3. Contracts

- Keep scrypt N=16384, 16-byte salt, 32-byte key and
  `scrypt$<32 hex salt>$<64 hex hash>`. Malformed stored hashes return false.
  Password hashing runs asynchronously; no production synchronous scrypt fallback.
- Password login captures object identity, id, account, passwordHash and
  tokensValidAfter before verification. After the await, re-read by id; verify the
  same object, enabled account, unchanged captured fields and effective password
  switch before recording login and issuing credentials.
- Registration rechecks the effective registration switch and normalized account
  uniqueness after hashing. A concurrent disabled account remains disabled.
- Administrator create/update captures actor identity and session version before
  hashing, then rechecks the live actor's admin/enabled state and the actual request
  bearer: signature/issuer/expiry, access type, subject, revocation and session cutoff.
  Logout can revoke the jti without changing tokensValidAfter; both checks matter.
- Update re-reads the target by id after hashing. Account uniqueness, source and
  last-admin/self-protection rules use the current target and current other users.
  There is no further await between these checks and the in-memory mutation/audit.
  The existing server commit-before-response boundary still controls SQL delivery.
- Bootstrap rechecks for any active admin after hashing. Concurrent invocations
  create or recover at most one initial admin; the losing invocation returns null.
- Huawei login rechecks the effective switch after provider exchange and checks the
  resolved live user's disabled state before issuing local tokens.

## 4. Validation / error matrix

| Change while work is awaited | Required outcome |
|---|---|
| Password-login owner deleted/replaced or account/hash/session changed | 401 `invalid_grant`, no tokens |
| Password-login or Huawei owner disabled | 403 `account_disabled`, no tokens |
| Relevant login/registration method disabled | 403 `login_method_disabled`, no new identity/tokens |
| Registration account created concurrently | 409 `account_exists`; disabled duplicate returns 403 `account_disabled` |
| Admin actor removed/disabled/demoted/session-invalidated or bearer revoked/expired | 403 `forbidden`, no target write or success audit |
| Admin target deleted during hashing | 404 `not_found` after actor validation |
| Concurrent account collision or protected admin transition | Existing 409 conflict response; no partial mutation |
| Another active admin appears during bootstrap | null; no second bootstrap write |

Where several invalidations coincide, preserve the handler's existing validation
order rather than introducing a new response precedence.

## 5. Good / base / bad cases

- Base: unchanged enabled user with a valid password receives the existing OAuth
  envelope; old correctly formatted scrypt hashes still verify.
- Good: two registrations pause at hashing; after release only one account is
  created, and only its winning password authenticates.
- Bad: an administrator logs out while a reset waits for hashing. The old bearer
  must not finish that reset merely because the actor's session cutoff is unchanged.

## 6. Tests required

- `test/auth-async-passwords.test.js`: real async scrypt format/parameters, old hashes,
  incorrect passwords and malformed/empty/truncated stored hashes.
- `test/auth-async-unit.test.js`: deterministic gates around real route handlers;
  account/hash/session/disabled/switch changes, live admin actor/target checks,
  bearer expiry/revocation, uniqueness, competing demotions and concurrent bootstrap.
- `test/login-race.test.js`: actual HTTP server and deterministic pending-hash gates;
  rejected requests leave target data and success audit unchanged. Verify revocation
  independently with `/api/me`, then release hashing and check the pending response.
- `e2e/auth-speed.spec.js`: normal login/registration/admin flows in all four browser
  projects. Preserve actual database/temp/listener cleanup and Docker gates.
- Execute tests only in CI on PostgreSQL and MySQL. Never replace synchronization
  gates with fixed sleeps or treat a static source match as the behavior proof.

## 7. Wrong / correct

Wrong: authorize the actor before hashing and trust that result afterward; or call
an asynchronous authentication function after the final live-state check, reopening
the check/write window.

Correct: `await hashPassword(...)`, synchronously revalidate live actor/bearer and
target constraints, then mutate and mark the row dirty without another await.
The request server subsequently commits the dirty rows before sending success.
