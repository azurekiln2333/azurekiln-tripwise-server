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
- [x] Validate the authorized main synchronization, D fixture repair and evidence logging.
- [x] Open draft PR #23 and verify exact code head `9670174216e28934bad802b0f11b402b5803e0d1`.
- [x] Verify documentary/integrated head `614b2e86a58d021a524517a154dc6090dac6f0c0` in push `48224107982` and PR `48224112912`.
- [x] Integrate reviewed C, clock, plan chat and selector repair from exact green main `ae5f8cdbe2e8edbcd85005e15d0e9a48bb6b268b`.
- [ ] Verify the final integration/documentation head's push and PR runs and obtain the current fresh independent review.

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

### Historical measured evidence (2026-12-09 CST)

The approved main merge is `882e69e884e402f1c9dbf8837f95204dcaa4ddc0`, green
in `48122465228`. Lifecycle tests-only `c66a71887eef42bb0a6f32f937a533abc2ce8816`
fails in `48124573091` at the intended db/drop/all cleanup assertions on both
databases; success and fixture-only cases pass. Fix
`710c85dd0b88f2c0988f2ea22ac0fc8ceeea4a5e` passes `48126878405`: all resource
cleanup stages run, managed environment is restored independently, and original
errors remain identifiable in the returned error or AggregateError.

User-authorized five-line runner output `2da9a38b9b8545813f8fec322e3280a23f78933d`
passes `48129758149`. It prints only successful invariant JSON diagnostics and
changes no result, timeout or workflow. Huawei normal-regression update
`67425f717b6249add06fd28d8ac4d0a17f546b27` passes `48134915281`.
TODO diagnostics `9670174216e28934bad802b0f11b402b5803e0d1` preserve each existing
assertion and rethrow its same error; push `48142554646` and PR `48142581814`
are both completed success at that exact SHA.

Both final logs contain **50 passing test files per database**, including all
six invariant test files, smoke **120 passed / 0 failed**, Chromium **12/12**
with actual database/temp/listener cleanup, Compose **8/8**, and Docker both
SQL runtimes/restart persistence/instance lock. Image/release are skipped.
Each database emits **47 JSON diagnostics**, including eight search results,
five lifecycle cases and fourteen actual TODO outcomes. All fourteen outcomes
are `passed:false`: issuer plus twelve OIDC assertions have `ERR_ASSERTION`;
wrong-owner deletion has `storage_inconsistent`. None is an unexpected TODO pass.
Raw logs, metadata and parsed evidence are external under
`azurekiln-tripwise-server-handoff-20261208/invariants/`.

### C, clock and plan-chat integration (2026-12-09 CST)

Main `ae5f8cdbe2e8edbcd85005e15d0e9a48bb6b268b` includes independently
reviewed C/PR #19, clock/PR #25, plan chat/PR #18 and selector repair/PR #28.
Its exact push `48253374110` completed success for both SQL jobs, Chromium,
Docker and image: smoke 120/0 per database, Chromium 68/68 with independent
cleanup, Compose 8/8 and both SQL runtime/restart/lock checks. Release skipped.

Ordinary no-conflict merge `f28f41bb811e5a07783fb5cafd44ab8b88234860`
integrates that exact main into D. Product files and all incoming C properties
retain Git's merge result; D adds no product repair. The original fourteen D
counterexamples remain executable TODOs pending the separate auth and owner
repair branches. The eight measured searches above remain historical evidence
until the final combined-head runs are inspected; their values are not inferred
from a merge or a green predecessor.

This documentation commit is the final review candidate. Its immutable SHA,
push/PR run IDs, actual combined-suite counts and fresh independent review are
recorded in the external coordinator handoff after completion, avoiding another
self-referential documentation commit. No local test/build/install was run.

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
The bounds below are implemented in the named files and measured at `9670174`.
The table separates bounded searches, targeted regressions and known failures.

| IDs | Invariant / source | Method and measured bound | Status |
|---|---|---|---|
| I01–I04 | Active admin remains; no self disable/delete/demotion; persisted password-off retains an SSO admin; usable login path matches the **current issuer**, not just a nonblank subject. PA §3; `admin.protectUser`, `settings.assertNotLockout`, `ssoConfig.save` | `domain.test.js`: two admins, two issuers, 10/11 operations, BFS depth 3, ≤400 states per run | bounded without issuer change; CE-ISSUER counterexample |
| I05–I09 | Access/refresh/introspection reject reset, disabled or deleted owners; re-enable never revives old tokens; cutoffs advance even within one ms. PA §3; `auth.invalidateSessions`, auth routes | `domain.test.js`: one old pair, reset/disable/enable/delete/rename; depth 3, ≤160 states, frozen clock | bounded, 13 states / 45 transitions |
| I10–I13 | Refresh rotates once; revoked tokens stay revoked until expiry; method disable alone does not revoke sessions; role read is live. PA §3; auth routes | `domain.test.js`: real issue/auth/refresh/reload boundary sequence | targeted regression green |
| I14–I18 | Initial admin only when no active admin; no duplicate bootstrap account; existing account is re-enabled/promoted; old sessions invalidated on recovery; plaintext absent from persisted rows/audit. `bootstrap.ensureAdmin` | `domain.test.js`: bootstrap / disable / demote / alternate-admin; 4 operations, depth 3, ≤160 states, real hashes | bounded, 10 states / 24 transitions |
| I19–I23 | AI/Huawei/SSO secrets encrypted at rest; sanitized output excludes plaintext/ciphertext; omitted/empty retain; null clears; save/read survives reload. PA §3; `appSettings`, `ssoConfig` | `domain.test.js`: 3 separate databases, 5 secret edits, depth 3, ≤40 states each | projected fixed points, each 3 states / 15 transitions |
| I24–I27 | Session TTL bounds and refresh≥access; access origins normalized/deduped; invalid settings atomic; SSO validation requires complete enabled config/openid/valid issuer. PA §3; settings validators | `domain.test.js`: 9 rejected app settings + 4 rejected SSO settings; accepted TTL edges and origin deduplication | targeted regression green |
| I28–I32 | SSO matches issuer+subject only, never email; domain/admin-email requires strict boolean verification; disabled SSO owner denied; account allocation unique. PA §3; `ssoUsers` | `identity.test.js`: two issuers / subjects, shared email, 20 policy combinations; disabled/auto-create/domain checks | targeted regression green; 20 combinations logged |
| I33–I37 | Callback rechecks live SSO after discovery/exchange/verification/userinfo awaits; changed issuer/policy cannot issue obsolete credentials. PA §3/§7; OIDC callback | `interleavings.test.js`: 4 true provider primitives × 4 conflicts (switch, issuer, admin policy, domain policy); real mock IdP PKCE/signature flow | four switch cases green; twelve CE-OIDC-CONFIG counterexamples |
| I38–I40 | OIDC login discovery conflict cannot create local credentials; exchange consumes code and rechecks disabled/deleted owners; transactions/codes single use. PA §3; OIDC login/callback/exchange | `interleavings.test.js`: discovery gate, three exchange conflicts, replay after all callback gates | targeted regression green |
| I41–I43 | Huawei and password awaits recheck live method, owner, actor and bearer constraints. PA §3; auth routes; rebase B §3 | D: two actual Huawei exchange conflicts. Integrated B: `auth-async-unit`, `login-race`, `auth-async-passwords`; coverage boundaries below | Huawei normal regression green; inherited B tests green, no exhaustive await claim |
| I44–I48 | Marked operations + flush equal SQL readAll; deletion cascades; destination deletion cleans favorites; failed write does not silently clear future writes; verify catches unmarked changes. BE Data access; `db` | `storage.test.js`: 8 operations, BFS depth 3, ≤600 states, verify + independent SQL canonical comparison; owner-delete TODO | bounded, 53 states / 160 transitions; CE-DELETE-OWNER counterexample |
| I49–I52 | Insertion order survives restart/update; transactions retry idempotently; terminal failure stays failed; actual HTTP never delivers 2xx for a failed commit. BE Data access; db/store/server | `storage.test.js`: close/init order + real HTTP rollback, 503/exit 1; `interleavings.test.js`: before/after SQL, retry delay window, verify readAll, permanently failed queue | targeted regression green; HTTP 503 / exit 1 / no partial user logged |
| I53–I58 | Access typ/expiry/signature checked; public user field allowlist; safe redirects/cookie attributes; exact code/transaction TTL; issuer/claim/signature verification; deployment single-writer lock | Existing `auth-platform`, `oidc*`, `secretbox`, `store-init` tests and Docker lock checks; D does not claim new exhaustive proofs of these protocols | existing regressions green in current dual CI |

This register groups related clauses; it does **not** assert that an arbitrary
count of prose “must/never” statements equals complete project coverage. Static
hosting, deployment, frontend and cryptographic primitive correctness remain
outside D's new state-space model.

## Implemented checks and exact limits

- Seven database-backed BFS runs: lockout (without/with issuer change), session,
  bootstrap, and three secret groups; plus the store mutation run (eight total).
  Bounds are depth 3 with caps stated above. Successful runs append JSON to
  `$GITHUB_STEP_SUMMARY` and, through the authorized narrow runner change, logs.
- Every restore awaits SQL reconciliation, `db.reload()` and `db.flush()`;
  sessions compare the actual ISO cutoff, and lockout keys include issuer.
- Await schedule: 16 OIDC callback cases, 1 OIDC login discovery case, 3 OIDC
  exchange owner/switch cases, 2 Huawei cases, 2 in-flight SQL write cases, 3
  retry backoff gates (200/500/1000 ms), 1 verification read race and 1 permanent-failure queue.
- Original history had **15 executable expected-failure assertions**. B fixed
  CE-HUAWEI, now a normal regression; **14 remain**: CE-ISSUER (1),
  CE-OIDC-CONFIG (12), CE-DELETE-OWNER (1). These use nested
  `node:test` TODO assertions so CI can still test all unaffected invariants.
  They are not skips and contain the desired behavior assertion, not an
  assertion that the bug exists. After a fix, remove TODO; unexpected TODO
  passes must be reviewed, not mistaken for a still-failing counterexample.
- TLA+ is skipped as explained below. Passing normal checks do not prove the
  remaining counterexamples or complete product-wide formal verification.

### Measured searches

Push and PR runs agree in both SQL dialects on all counts and classifications.
All have `maxDepth:3`, `boundedComplete:true`, `truncated:false`.

| Search | States | Transitions | State cap | Termination | PR milliseconds PG / MySQL |
|---|---:|---:|---:|---|---:|
| Admin lockout without issuer edit | 44 | 190 | 400 | depth limited, no violation | 1430 / 1137 |
| Issuer edit | 72 | 297 | 400 | depth limited, one violation | 1186 / 1729 |
| Session invalidation | 13 | 45 | 160 | depth limited, no violation | 0 / 0 |
| Bootstrap | 10 | 24 | 160 | depth limited, no violation | 304 / 304 |
| AI secret edits | 3 | 15 | 40 | projected fixed point | 156 / 138 |
| Huawei secret edits | 3 | 15 | 40 | projected fixed point | 135 / 142 |
| SSO secret edits | 3 | 15 | 40 | projected fixed point | 215 / 133 |
| Store mutations | 53 | 160 | 600 | depth limited, no violation | 808 / 1049 |

Milliseconds are explorer wall-clock observations, not speedup measurements.
Fixed points apply only to the chosen finite alphabet and state projection.

### Current authentication coverage boundary

B is already integrated; password operations are asynchronous. The inherited
`auth-async-unit.test.js` runs actual handlers and SQL with stubbed await return
values for password/Huawei operations. It covers captured login state, switches,
registration uniqueness, admin actor/target/session/bearer changes, competing
demotions and bootstrap races. It is not a real-provider or real-hash await test.

`login-race.test.js` uses actual HTTP and a real `crypto.scrypt` callback gate
for login disable/delete/reset/method conflicts, duplicate registration and
admin create/update logout. `auth-async-passwords.test.js` checks real hash
format and existing hash compatibility. D's Huawei gate runs the actual exchange
and response parsing with mocked HTTP responses; both method and owner changes
return 403 with no tokens. D's OIDC matrix uses actual mock-provider PKCE/RSA
primitives. These checks have different boundaries; together they do not claim
every possible dependency, await schedule or external provider is enumerated.

## Executed counterexamples and disposition

1. **CE-ISSUER — password-off issuer change loses the usable admin path.**
   Start with a password admin and an SSO admin bound to issuer A; enable SSO A;
   turn password off; save enabled SSO with issuer B. `ssoConfig.save()` checks
   lockout only when enabled transitions to false. `assertNotLockout()` and
   `admin.protectUser()` test nonblank subject, not issuer equality. A bound A
   administrator does not establish an administrator identity at B. Both SQL
   logs report the shortest selected trace as `["***", "issuer A -> B"]`;
   GitHub masks the first label. Source mapping in `domain.test.js` identifies
   that operation as disabling password login; this is not an unmasked log quote.
   The desired-behavior assertion actually fails with `ERR_ASSERTION`.
2. **CE-HUAWEI — resolved by B (`98daf8f`), retained as normal regression.**
   The current route rechecks the effective method after exchange and the live
   owner's disabled state. Both executed gates return 403 and issue no tokens;
   the old TODO is removed by `67425f7`. This is not a new D product fix.
3. **CE-OIDC-CONFIG — callback uses stale configuration.**
   After a callback's upstream await, only enabled/configured booleans are
   re-read; user mapping still uses the old issuer/admin policy snapshot. Gate
   each await and change issuer, admin policy or domain policy before resuming.
   All twelve desired-behavior assertions actually fail with `ERR_ASSERTION`;
   their corresponding diagnostics have `issuedCode:true`. The four method-off
   controls have `issuedCode:false` and pass.
4. **CE-DELETE-OWNER — rejected owner-scoped deletion still marks SQL deletion.**
   `db.deleteTrip(otherOwner, tripId)` filters no in-memory trip but unconditionally
   calls `markDelete('trips', tripId)`. Verify mode should detect the SQL/memory
   mismatch. This is a repository-function boundary, not a claim that current
   public HTTP routes expose the operation. The executed sequence is create a
   trip for owner A, request deletion as owner B, then flush/verify; both SQL
   logs report the desired-behavior TODO failing with `storage_inconsistent`.

No product fixes are made by D. Coordinator wA8:p9 owns the remaining issuer,
stale OIDC configuration and wrong-owner deletion repair queue. These actual
failures are reported before integration; a green TODO-bearing suite is not a
claim that they are fixed. E/C integration is complete as recorded above; final
combined-head CI and a fresh independent review remain mandatory before merging
D into main.

## TLA+ / TLC

Skipped: D owns neither a workflow job nor an approved downloaded TLC toolchain;
there is no existing TLC CI job. The revised plan permits deterministic
interleavings instead. No jar is downloaded or committed, and no local test is
run. These interleavings are not labeled a TLA+ proof.
