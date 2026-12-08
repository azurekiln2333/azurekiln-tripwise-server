# D — SQL-backed invariant checks

Task: `12-06-tw-four-targets`; branch: `feat/tw-invariants`.
Authoritative plan: [rebase-sql.md](./rebase-sql.md), D steps 1–6.

## Execution / evidence ledger

- [x] Merge SQL main (`50ecaa1`) and commit the explorer (`468d62b`).
- [x] Merge F's recursive CI runner (`5a8d58f`), without editing F's file.
- [x] Write this source / method / bound register.
- [x] Commit real-module bounded exploration, with an independent database per exploration.
- [x] Commit store equivalence, restart-order and actual HTTP fail-stop checks.
- [x] Commit deterministic await interleavings and executable counterexamples.
- [x] Independently inspect the old PostgreSQL and MySQL CI for `e7cec161122143aa3bc2f5d3f9572004aef8c1cb`.
- [ ] Validate the new head after the authorized main synchronization and D fixture repair.

**Old-head bookkeeping correction (2026-12-09 CST, session `01a256b5`):**
`gh run view 47904651579` independently confirms completed success at the exact
old D SHA above. PostgreSQL job `146926247738` and MySQL job `146926248673`
each passed all 43 test files, including all five invariant test files, plus
smoke 120/120. Docker-smoke job `146927652995` succeeded; image/release were
conditionally skipped. There was no browser job at that old head. The runner
suppresses successful-file details, so this evidence alone does not establish
per-assertion TODO outcomes or BFS counts; those remain to be extracted or rerun.

The earlier `47901006582` startup failure and dependency-only `47902477716`
success remain historical facts, not the latest D validation. The only approved
incoming main is `9c59479b7d7ae13d837733105a882799fb93c762`, independently
verified with CI `48091945219` (both SQL dialects, Chromium, Docker and image
success; release conditionally skipped). That incoming run and the old D run
**do not validate their merged tree or the forthcoming fixture repair**. All
execution remains CI-only; no local tests, builds or installs.

## Interpretation of results

A finite search is evidence only for its documented initial states, operation
alphabet, state projection and bound. It is not a proof about all JavaScript,
all external providers, arbitrary inputs or unbounded concurrency. `explore`
reports states, transitions, truncation and shortest counterexample traces.
Database restore is test-fixture work between transitions, not a product
operation. All transitions invoke real domain functions or registered handlers;
HTTP delivery / fail-stop claims must use the real server, not a simulated router.

Status vocabulary: **planned** (not yet implemented), **CI pending** (implemented,
not run), **bounded** (CI executed the stated bounded check), **counterexample**
(executable desired-behavior assertion fails), **existing** (outside D's new
coverage). Expected-failure assertions must remain visibly TODO until assigned
fixes land; a green suite containing TODOs does not prove those invariants.

## Source / method / bound register

Sources below refer to `.trellis/spec/backend/platform-auth-admin.md` (PA),
`.trellis/spec/backend/index.md` (BE), or the named production function.
Bounds are to be finalized alongside the test implementation, never inferred
from an old CI run.

| IDs | Invariant / source | Method and intended bound | Status |
|---|---|---|---|
| I01–I04 | Active admin remains; no self disable/delete/demotion; persisted password-off retains an SSO admin; usable login path matches the **current issuer**, not just a nonblank subject. PA §3; `admin.protectUser`, `settings.assertNotLockout`, `ssoConfig.save` | `domain.test.js`: two admins, two issuers, 10/11 operations, BFS depth 3, ≤400 states per run | CI pending; CE-ISSUER TODO |
| I05–I09 | Access/refresh/introspection reject reset, disabled or deleted owners; re-enable never revives old tokens; cutoffs advance even within one ms. PA §3; `auth.invalidateSessions`, auth routes | `domain.test.js`: one old pair, reset/disable/enable/delete/rename; depth 3, ≤160 states, frozen clock | CI pending |
| I10–I13 | Refresh rotates once; revoked tokens stay revoked until expiry; method disable alone does not revoke sessions; role read is live. PA §3; auth routes | `domain.test.js`: real issue/auth/refresh/reload boundary sequence | CI pending |
| I14–I18 | Initial admin only when no active admin; no duplicate bootstrap account; existing account is re-enabled/promoted; old sessions invalidated on recovery; plaintext absent from persisted rows/audit. `bootstrap.ensureAdmin` | `domain.test.js`: bootstrap / disable / demote / alternate-admin; 4 operations, depth 3, ≤160 states, real hashes | CI pending |
| I19–I23 | AI/Huawei/SSO secrets encrypted at rest; sanitized output excludes plaintext/ciphertext; omitted/empty retain; null clears; save/read survives reload. PA §3; `appSettings`, `ssoConfig` | `domain.test.js`: 3 separate databases, 5 secret edits, depth 3, ≤40 states each | CI pending |
| I24–I27 | Session TTL bounds and refresh≥access; access origins normalized/deduped; invalid settings atomic; SSO validation requires complete enabled config/openid/valid issuer. PA §3; settings validators | `domain.test.js`: 9 rejected app settings + 4 rejected SSO settings; accepted TTL edges and origin deduplication | CI pending |
| I28–I32 | SSO matches issuer+subject only, never email; domain/admin-email requires strict boolean verification; disabled SSO owner denied; account allocation unique. PA §3; `ssoUsers` | `identity.test.js`: two issuers / subjects, shared email, 20 policy combinations; disabled/auto-create/domain checks | CI pending |
| I33–I37 | Callback rechecks live SSO after discovery/exchange/verification/userinfo awaits; changed issuer/policy cannot issue obsolete credentials. PA §3/§7; OIDC callback | `interleavings.test.js`: 4 true provider primitives × 4 conflicts (switch, issuer, admin policy, domain policy); real mock IdP PKCE/signature flow | CI pending; 12 CE-OIDC-CONFIG TODO assertions |
| I38–I40 | OIDC login discovery conflict cannot create local credentials; exchange consumes code and rechecks disabled/deleted owners; transactions/codes single use. PA §3; OIDC login/callback/exchange | `interleavings.test.js`: discovery gate, three exchange conflicts, replay after all callback gates | CI pending |
| I41–I43 | Huawei awaited exchange rechecks method and disabled owner; future async password awaits require equivalent rechecks. PA §3; auth routes; rebase B §3 | `interleavings.test.js`: 2 Huawei conflicts; baseline auth has no password awaits; B-specific awaits await integration | CI pending; CE-HUAWEI TODO |
| I44–I48 | Marked operations + flush equal SQL readAll; deletion cascades; destination deletion cleans favorites; failed write does not silently clear future writes; verify catches unmarked changes. BE Data access; `db` | `storage.test.js`: 8 operations, BFS depth 3, ≤600 states, verify + independent SQL canonical comparison; owner-delete TODO | CI pending; CE-DELETE-OWNER TODO |
| I49–I52 | Insertion order survives restart/update; transactions retry idempotently; terminal failure stays failed; actual HTTP never delivers 2xx for a failed commit. BE Data access; db/store/server | `storage.test.js`: close/init order + real HTTP rollback, 503/exit 1; `interleavings.test.js`: before/after SQL, retry delay window, verify readAll, permanently failed queue | CI pending |
| I53–I58 | Access typ/expiry/signature checked; public user field allowlist; safe redirects/cookie attributes; exact code/transaction TTL; issuer/claim/signature verification; deployment single-writer lock | Existing `auth-platform`, `jwt`, `oidc*`, `secretbox`, `store-init` tests; D does not claim new exhaustive proofs of these protocols | existing (not independently rerun yet) |

This register groups related clauses; it does **not** assert that an arbitrary
count of prose “must/never” statements equals complete project coverage. Static
hosting, deployment, frontend and cryptographic primitive correctness remain
outside D's new state-space model.

## Implemented checks and exact limits

- Seven database-backed BFS runs: lockout (without/with issuer change), session,
  bootstrap, and three secret groups; plus the store mutation run (eight total).
  Bounds are depth 3 with caps stated above. State/edge/time counts are **not yet
  measured**. Successful runs append JSON evidence to `$GITHUB_STEP_SUMMARY`
  because F's runner only prints detailed stdout for failing files.
- Every restore awaits SQL reconciliation, `db.reload()` and `db.flush()`;
  sessions compare the actual ISO cutoff, and lockout keys include issuer.
- Await schedule: 16 OIDC callback cases, 1 OIDC login discovery case, 3 OIDC
  exchange owner/switch cases, 2 Huawei cases, 2 in-flight SQL write cases, 3
  retry backoff gates (200/500/1000 ms), 1 verification read race and 1 permanent-failure queue.
- **15 executable expected-failure assertions**: CE-ISSUER (1),
  CE-OIDC-CONFIG (12), CE-HUAWEI (1), CE-DELETE-OWNER (1). These use nested
  `node:test` TODO assertions so CI can still test all unaffected invariants.
  They are not skips and contain the desired behavior assertion, not an
  assertion that the bug exists. After a fix, remove TODO; unexpected TODO
  passes must be reviewed, not mistaken for a still-failing counterexample.
- TLA+ is skipped as explained below. No claim of complete product-wide formal
  verification or passing tests is made.

## Candidate counterexamples (source inspection; execution pending)

1. **CE-ISSUER — password-off issuer change loses the usable admin path.**
   Start with a password admin and an SSO admin bound to issuer A; enable SSO A;
   turn password off; save enabled SSO with issuer B. `ssoConfig.save()` checks
   lockout only when enabled transitions to false. `assertNotLockout()` and
   `admin.protectUser()` test nonblank subject, not issuer equality. A bound A
   administrator does not establish an administrator identity at B.
2. **CE-HUAWEI — method disabled during upstream exchange.**
   `routes/auth.huaweiLogin()` reads the method before its await but not after;
   pending exchange can issue local tokens after Huawei is disabled. B owns this
   product fix.
3. **CE-OIDC-CONFIG — callback uses stale configuration.**
   After a callback's upstream await, only enabled/configured booleans are
   re-read; user mapping still uses the old issuer/admin policy snapshot. Gate
   each await and change issuer or admin policy before resuming.
4. **CE-DELETE-OWNER — rejected owner-scoped deletion still marks SQL deletion.**
   `db.deleteTrip(otherOwner, tripId)` filters no in-memory trip but unconditionally
   calls `markDelete('trips', tripId)`. Verify mode should detect the SQL/memory
   mismatch. This is a repository-function boundary, not a claim that current
   public HTTP routes expose the operation.

No product fixes are made by D. Coordinator wA8:p7 assigns them. Candidate status
will be upgraded only with CI execution evidence.

## TLA+ / TLC

Skipped: D owns neither a workflow job nor an approved downloaded TLC toolchain;
there is no existing TLC CI job. The revised plan permits deterministic
interleavings instead. No jar is downloaded or committed, and no local test is
run. These interleavings are not labeled a TLA+ proof.
