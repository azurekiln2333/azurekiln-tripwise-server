# Slim inventory — SQL baseline and UI cleanup

Task: `.trellis/tasks/12-06-tw-four-targets` · E · `feat/tw-slim`

**Current integration:** section 8 records approved B/main `2805d371` to
`7445d646`; runtime is **12,586 → 12,380 (−206)** and source areas + README +
all browser JS are **22,786 → 22,767 (−19)**. Sections 1–7 preserve the earlier
formal-base inventory and evidence; their baseline is historical.

`rebase-sql.md` and its 2026-12-08 additions are authoritative. Historical counts
compare approved main **`3f8bb7c`** with integration **`5eab8f7`**, which merges
that main without conflicts. Original E delivery was **`6a3a511`**; all `src/`,
`web/`, `docs/`, README and `e2e/slim.spec.js` blobs are unchanged by integration.
F's recursive collector is retained unchanged. Formal PR #16 **`539ba825`** is
now an ancestor through main **`6ab756e`**, including graceful fixture cleanup,
its verifier/tests and the image publication dependency on E2E. Shared F/G/property
additions are not E deletion savings or costs. No local tests/builds/browsers ran.

## 1. Counting contract

Count physical UTF-8 lines in tracked Git blobs: split on LF, exclude only the
empty item after a final LF; blank/comment lines count. Reproduce with
`git ls-tree -r --name-only <ref>` and `git show <ref>:<path>`. The exact line count
is `text.count('\n') + int(bool(text) and not text.endswith('\n'))`.

Source-area denominator: `src/**/*.js`, direct `web/assets/*.{js,css}`,
`web/*.html`, `test/**/*.js`, `scripts/**/*.{js,sh}`, `docs/**/*.md`.
README is reported separately (newly authorized scope). Exclude task/spec prose,
configs/Dockerfile, dependencies/lockfile, images, credits and untracked drafts.
This is **not every line in the repository**, and no 50% deletion is claimed.

| Area | Before main `3f8bb7c` | After E `5eab8f7` | Delta |
|---|---:|---:|---:|
| Backend JS | 5,207 | 5,080 | −127 |
| Web asset JS | 6,036 | 5,997 | −39 |
| Web asset CSS | 1,124 | 1,084 | −40 |
| Web HTML | 136 | 136 | 0 |
| Tests/helpers JS | 6,549 | 6,686 | +137 |
| Scripts | 1,106 | 1,106 | 0 |
| Docs | 682 | 643 | −39 |
| **Source-area total** | **20,840** | **20,732** | **−108 (0.52%)** |
| README (separate) | 308 | 270 | −38 |
| **Source areas + README** | **21,148** | **21,002** | **−146 (0.69%)** |

Runtime (`src` + Web JS/CSS/HTML) is **12,503 → 12,297, −206 (1.65%)**. The
source-area comparison includes shared `bf4f385` `test/prop.test.js` (+30), which
E did not author. Excluding that shared addition, E's net source-area delta is
−138; including README, −176. Regression tests are counted, not hidden to make
a deletion claim look larger. Browser files stay outside the original source-area
denominator but are included explicitly in the complete comparison:

| Browser files | Main `3f8bb7c` | E `5eab8f7` | Delta |
|---|---:|---:|---:|
| Shared G `account.js` / `ai-stub.js` / `server.js` / `smoke.spec.js` | 135 | 135 | 0 |
| Shared G `runtime-contract.spec.js` / `verify-cleanup.js` | 36 | 36 | 0 |
| E `slim.spec.js` | 0 | 157 | +157 |
| **All browser JS** | **171** | **328** | **+157** |
| **Source areas + README + all browser JS** | **21,319** | **21,330** | **+11** |

Excluding only the shared property-test addition of **30** gives E-attributable
**−19 net lines** against the latest main. No 50% deletion is claimed. The real
gain is less runtime/duplicate code and no passive UI clutter, not a reduction
concealed behind excluded tests. Config/Dockerfile and task/spec prose remain
outside this expressly defined denominator.

Historical baseline **`9a8044c` → `6a3a511`** remains reproducible: source areas
**20,821 → 20,713 (−108)**; source+README+browser **21,129 → 21,275 (+146)**.
Integrating formal #16 adds exactly **19** test lines and **36** browser lines to
the original E tree: source **20,713 → 20,732 (+19)**; browser **292 → 328 (+36)**;
complete counted tree **21,275 → 21,330 (+55)**. These are shared base additions,
not new E product work. Runtime, scripts, docs, README and E's browser spec are
unchanged across the merge; only the shared test/browser additions alter these
counted totals.

### Changed-file counts

| File | Before | After | Delta |
|---|---:|---:|---:|
| `src/catalog.js` | 105 | 5 | −100 |
| `src/db.js` | 603 | 577 | −26 |
| `src/routes/admin.js` | 378 | 377 | −1 |
| `web/assets/api.js` | 1,403 | 1,307 | −96 |
| `web/assets/destinations.js` | 0 | 112 | +112 |
| `web/assets/app.js` | 2,516 | 2,492 | −24 |
| `web/assets/admin.js` | 1,708 | 1,677 | −31 |
| `web/assets/style.css` | 878 | 848 | −30 |
| `web/assets/admin.css` | 187 | 177 | −10 |
| `test/auth-legacy-data.test.js` | 106 | 0 | −106 |
| `test/migration.test.js` | 116 | 124 | +8 |
| `test/web-slim.test.js` | 0 | 197 | +197 |
| `test/helpers/web-sandbox.js` | 49 | 55 | +6 |
| `test/web-api.test.js` | 391 | 393 | +2 |
| `test/prop.test.js` (shared) | 0 | 30 | +30 |
| `docs/deploy.md` | 266 | 226 | −40 |
| `docs/web.md` | 74 | 75 | +1 |
| `README.md` | 308 | 270 | −38 |

The HTML script additions and status-element deletions cancel (136 total).
Other docs only change wording, not physical line count. The UI-only commit
`caea9bf` removes **59 net lines**: JS −45, CSS −12, HTML −2.

## 2. Feature inventory at `5eab8f7` (runtime unchanged from `9a636a5`)

### Backend — all 35 files, 5,080 lines

| Area | Files | Lines |
|---|---|---:|
| Runtime and SQL | `config`, `server`, `router`, `static`, `db`, `store/*` | 1,652 |
| Local auth/bootstrap/validation | `auth`, `jwt`, `passwords`, `bootstrap`, `validators`, `accounts` | 326 |
| OIDC and login settings | `oidc`, `routes/oidc`, `sso-config`, `sso-users`, `settings`, `secretbox` | 1,319 |
| Huawei provider | `huawei` | 64 |
| Admin and app settings | `routes/admin`, `routes/admin-sso`, `routes/admin-settings`, `admin-shape`, `app-settings` | 718 |
| Auth routes (mixed local/Huawei/session) | `routes/auth` | 186 |
| Trips and collections | `routes/trips` | 495 |
| Catalog routes/loader | `routes/catalog`, `catalog` | 100 |
| AI | `routes/ai` | 220 |

### User Web — `app.js`, 2,492 lines

| Section (inclusive) | Lines |
|---|---:|
| Constants/state/utils/forms/theme, 1–437 | 437 |
| Login/connection, 438–562 | 125 |
| Chrome/menu, 563–622 | 60 |
| Router, 623–757 | 135 |
| Home (includes unchanged AI status helper), 758–875 | 118 |
| Trip list, 876–919 | 44 |
| Trip detail/collections, 920–1270 | 351 |
| Destinations, 1271–1362 | 92 |
| AI renderers, 1363–1500 | 138 |
| Dialogs, 1501–1605 | 105 |
| Mixed actions, 1606–2340 | 735 |
| Event wiring/closure, 2341–2492 | 152 |

The mixed actions are reachable trip, demo, auth, AI, share, favorite and collection
operations, not dead code. G owns the AI/chat blocks; E verified the AI status
helper, render block and action block are byte-identical before/after `caea9bf`.

### Remaining Web

- `api.js` **1,307**: transport/auth 1–404 (**404**), demo 405–1277 (**873**),
  exports 1278–1307 (**30**). Demo AI 1168–1276 (**109**) is within demo, not extra.
- `admin.js` **1,677**: core 1–67 (**67**), login 68–123 (**56**), boot/navigation
  124–183 (**60**), dispatch 184–228 (**45**), overview 229–321 (**93**), lists
  322–458 (**137**), dialogs 459–526 (**68**), users 527–640 (**114**), trips
  641–739 (**99**), destinations 740–830 (**91**), settings/events 831–1471
  (**641**), interactions/closure 1472–1677 (**206**).
- `admin-api.js` **277**: dedicated demo shape helpers **38** (26–63), demo adapter
  **157** (99–255), shared/remote/export **82**.
- Shared catalog **112**; `share.js` **132**. CSS: shared **848**, admin **177**,
  share **59**. HTML **136** combined, including share **30**.

### Product removal options — **sizes only, no feature removed**

Rows overlap; do not sum them as promised savings. Shared settings, routes, styles,
auth, mixed tests and mobile contracts would need a separate product decision.

| Feature | Dedicated implementation | Additional/shared code | Decision |
|---|---|---|---|
| Huawei | provider 64 + auth route 33 = **97** | Settings, credentials, login flags/UI and mixed tests | **keep** |
| Offline demo | API demo 873 + admin demo helpers/adapter 195 = **1,068** | Opt-in/session dispatch, catalog 112, UI/demo controls, mixed tests | **keep** |
| AI | backend 220 + app renderer functions 136 + actions 117 + demo AI 109 = **582** | Admin credentials/tests, shared styles, smoke; demo AI overlaps prior row | **keep**, G owns changes |
| Share | JS 132 + CSS 59 + HTML 30 = **221** | `test/web-share.test.js` 42; dialog/shell wiring | **keep** |

OIDC is another retained 1,319 backend lines. Removing half of the current
20,840 source-area lines means 10,420 lines: proven dead/duplicated cuts alone
are nowhere near that target.

## 3. Compatibility deletion evidence

Rechecked at integration `5eab8f7`, from this worktree:

```text
git grep -n -E 'gatewaySub|ownerIds|findUserByOwnerId|auth-legacy-data' -- src web test docs README.md .trellis/spec/backend .trellis/spec/frontend
# no output, exit 1

git ls-files test/auth-legacy-data.test.js
# no output

git grep -n -E '^## 升级说明|^\| 旧变量|旧数据库仍可加载' -- docs README.md
# no output, exit 1
```

| Removed | Proof and retained behavior |
|---|---|
| Owner aliases/cascades (`184b49a`) | No live constructor produces an upstream ownership alias. `authenticate()` uses `sub: user.id`; public and admin trip/favorite consumers now use exact ids. SQL delete/dirty marks remain. |
| Old-user `migrate()` fill loop (`184b49a`) | The `migrate()` function contains **no `data.users` reference**. All five production constructor paths use `createUser()` (bootstrap, registration, Huawei, SSO, admin); it initializes live fields. Settings/SSO defaults, catalog seeding and its persisted marker stay. |
| Legacy data test (`184b49a`) | Sole fixture producer for removed aliases. Current-id ownership, cascades, transfer/search, session resets and startup are covered by admin/auth/migration tests. |
| Deploy upgrade table (`aecafea`, SQL merge resolution `6207e08`) | −40 lines; undeployed environment migration is unnecessary. Both SQL backup/restore and pinned-image rollback instructions remain. |
| README upgrade table/spec requirements (`77ac36e`, explicitly authorized) | README −38 lines; specs describe current SQL init/exact-id ownership and auth-config 404 errors rather than mandatory compatibility. Current mobile/API fields are unchanged. |
| SQL init test (`1a9778a`, explicitly authorized) | Replaces impossible old-user patch assertions with production-created records, defaults, startup-only admin creation, persistent session/data, two restarts, no reseeding after deletion; cascade/audit retention test remains. |

## 4. UI deletion and preserved feedback

```text
git grep -n -E '已连接服务|本地 JWT|运行正常' -- web
# no output, exit 1
```

`caea9bf` removes normal connection/login/menu/header status copy and dots, the
chip and empty healthy same-origin connection card, account auth-mode/token status
and its introspection-only request, connection success/mode-switch toasts, admin
mode/role badges, healthy auth overview rows, configuration/effect/progress badges,
and CSS with no remaining emitters.

**Retained, intentionally** (actionable or real product state, not status clutter):

- Offline: “未连接服务”, “无法连接 …，请稍后重试”, reconnect and explicit demo
  actions; failed reconnect toast “未连接服务，请稍后重试”.
- Missing auth config, session expiry, disabled account, no login method and
  permission errors; field validation, failed saves/loads and retry controls.
- Missing Huawei credentials guidance inside the checkbox description, SSO admin
  prerequisite/recovery guidance; checkbox state expresses each setting.
- User-triggered AI/SSO connection test success/failure results and escaped errors.
- Saved-secret placeholder/explicit clear controls, save/delete/login/logout
  operation feedback; resource filters, trip progress and publication state.
- Demo data-locality disclosure (not a healthy connection chip); prevents editing
  browser samples from being mistaken for a real service write.

AI-specific model status/dot still belongs to G; reported to its owner and not
silently edited by E. The specified grep terms do not occur in those blocks.

## 5. Carried-forward dead/duplicate cuts

| Commit | Cut | Reference/UI-wiring evidence |
|---|---|---|
| `5995ad7` | Catalog dedupe | One data copy in `destinations.js`, CommonJS re-export via catalog, both HTML pages load it before API. Before copies JSON-identical; offline demo requires no network. Combined catalog files −82. |
| `f16c7e0` | Unemittable CSS, duplicate clamp, `renderRecords()` | Full Web HTML/JS/dynamic-class inspection; no callers/emitters. Dynamic booking classes and icons kept. CSS −28; renderer −6. |
| `02d2be8` | 404 auth-config fallback and old source label | Server config route exists; explicit config error tests reject 404, do not enable hidden methods. |
| `02e9882` | Unrequested icon entries | No literal/table-based request for `sparkle`, `server`, admin `menu`; requested dynamic entries kept. |
| `33b8123` | `reload-settings` arm | No button emits it; load failure retry still emits `reload`. |

Historical browser-sandbox/auth-config test edits and the Dockerfile comment predate
the revised file ownership. No new edits to those files were made this round.
Shared `bf4f385` is retained but not presented as E deletion work.

## 6. Duplication and coverage limits

Count lines covered by repeated eight-meaningful-line windows over tracked
JS/CSS/shell: trim each line, collapse whitespace, skip empty lines, pure
`{}()[];,` lines and `//` comments; identical windows count when they occur twice.
Count covered physical line indices once per file, with the final-LF-safe totals.

Build one shared window index across all four source areas below, then group the
covered line indices by area; cross-area duplicates count on both sides. E2E
remains outside this original scanner denominator. Re-measured on approved main
`3f8bb7c` and integrated E `5eab8f7`:

| Area | Main repeated lines | After repeated lines | After total |
|---|---:|---:|---:|
| Backend | 138 | 61 | 5,080 |
| Web assets JS/CSS | 120 | 43 | 7,081 |
| Tests | 132 | 132 | 6,686 |
| Scripts | 0 | 0 | 1,106 |

Remaining repetition includes SQL dialect statements, trip validation and test
scaffolding, not proven dead code. Raw scanner misses are insufficient deletion
proof. The historical pre-SQL function-coverage probe was not rerun locally and is
**not** coverage of this SQL tree. No current execution-coverage percentage is
claimed; CI regression results are listed below.

## 7. CI, dependencies and review gate

| SHA | Run | Result |
|---|---|---|
| `6207e08` | `47901009972`, manual | success, both databases and docker-smoke |
| `184b49a` | `47901582228`, manual | failure, only the obsolete migration assertion on both dialects |
| `e445da9` | `47908331013`, push | same obsolete migration assertion; not an Actions outage |
| `1a9778a` (tests first) | **`47910537792`**, push | **red**, both databases: only `web-slim.test.js` fails on the intended status elements; SQL migration test now passes |
| `caea9bf` (implementation) | **`47911734572`**, push | **green**, both databases and docker-smoke, all new regressions pass |
| `77ac36e` (docs/spec) | **`47913196883`**, push | **green**, both databases and docker-smoke |
| `ea266fa` (checkpoint) | `47914877264` | green |
| `71e870c` (inventory) | `47916302094` | green |
| `92aab0e` (browser mutant) | **`47917679139`** | **red**, intentionally reverse `caea9bf`; all 12 new browser acceptance cases reject status clutter |
| `e147042` (restore lean UI) | `47919086482` | partial: 12/16 browser cases pass; four mobile account-footer clicks fail; databases/docker green |
| `32c5031` (dialog test first) | **`47972871111`** | **red**, six mobile cases fail; 14/20 browsers pass; databases/docker green |
| `a0a8409` (dialog flex rules) | `47973970347` | still red: real mobile clicks fail despite separated rectangles; not a green proof |
| `9183ee7` (merge F/main) | `47974845480` | cancelled by next push; database/docker jobs green, no overall success claim |
| `ee1e3f1` (hit-test evidence) | `47975444725` | red: 390px project reports `innerWidth=461`, mobile visual viewport offset; direct center hit succeeds but normal click fails |
| `6af255e` (strict width test) | **`47976617970`** | **red**, configured-viewport assertion reveals home trip-row overflow: demo 461px / remote 476px, not 390px |
| `fdb1732` (flex item minimum) | `47977250875` | still red: the auto-minimum grid column also needs bounding |
| `9a636a5` (bounded home grid) | **`47978030165`** | **green**, **20/20 browser tests**, **38/38 test files** + **120/120 smoke** per database, docker-smoke success |
| `00ae738` (final browser cleanup/docs) | `47979301333`, push | completed success: both databases, Chromium and docker-smoke |
| `6a3a511` (original E delivery record) | `47980322125`, push / `47980330092`, PR | completed success: both databases, Chromium and docker-smoke |
| main `3f8bb7c` (integration prerequisite) | **`47987778976`** | completed success: PostgreSQL, MySQL, Chromium, docker-smoke and image; release skipped by condition |
| `5eab8f7` (merge approved main into E) | **`47989209982`**, push / **`47989217027`**, PR | **completed success**: both databases **39/39 files + 120/120 smoke each**; Chromium **24/24**; fixture cleanup verified; docker-smoke includes **8/8 Compose scenarios**; image/release skipped by feature-branch conditions |

Checked with `gh run list` and `gh run view --log-failed`; no local tests or builds,
workflow edits, forced passes or disabled tests. Old Actions-outage manual runs are
history only; Actions has recovered.

### Mobile regression cause and prevention

- `.dlg-head/.dlg-foot` must not shrink; `.dlg-body` owns vertical scrolling and
  `min-height: 0`. Account, create/edit, share and admin dialogs share the rule.
- The first flex-only fix did not solve the click failure. CI geometry revealed
  a widened mobile layout viewport and visual offset. `.row-list`'s implicit
  `auto` grid column honored the long title/date's intrinsic width, while its
  `.row-link` flex item was also allowed an automatic minimum. Bound the grid
  to `minmax(0, 1fr)` and permit `min-width: 0`; do not hide document overflow.
- Comparing `scrollWidth <= innerWidth` was a false assurance on mobile because
  `innerWidth` expanded with overflow. The regression now compares the configured
  Playwright width, checks separated header/body/footer, scrolls the body and
  clicks “好的” normally. All four light/dark 390/1280 projects pass. Temporary
  DOM/viewport dump code is removed; no force click or pointer-event bypass.
- The authorized frontend spec records both guards. AI status/render/action and
  demo-AI blocks have matching SHA-256 hashes against `origin/main@9a8044c`.

F **PR #15** is merged (`9a8044c`) and retained. Formal Playwright **PR #16**
was independently reviewed by a different Pi session, then merged by Codex as
`6ab756eba39bfaf080673ee306b4d896f922ffe6`. Main `3f8bb7c68bd558d72f5e1ec867bae755d417c111`
passed all required jobs in **47987778976** before E integrated it as **`5eab8f7`**.
The merge has no conflicts and changes no E product behavior.

Static integration checks (no execution of product/test code):

- `git merge-base --is-ancestor 539ba82526e5f48c7c22c8457b2052d1630765b6 HEAD`
  and the same check for main `3f8bb7c68bd558d72f5e1ec867bae755d417c111` both exit 0.
- Shared workflow/config/package files, every G harness/spec/verifier and F's
  collector have identical Git blob ids to approved main. Keep `SIGTERM`/10000ms
  graceful shutdown, `if: always()` cleanup verification and
  `image.needs: [docker-smoke, e2e]`; no manual edits to any of them.
- `git diff 6a3a511 5eab8f7 -- src web docs README.md e2e/slim.spec.js` is empty.
  Four G-owned AI blocks (status helper, renderer, actions, demo-AI) have matching
  SHA-256 hashes against approved main; backend `src/routes/ai.js` is identical.
- Compatibility/UI/upgrade grep commands above still return no matches;
  `migrate()` has zero `data.users` references; all five live constructor paths
  still call `db.createUser()`. No forced browser click or skipped/only/fixme/fail
  browser test is introduced. `git diff --check` passes.

This is implementation integration, **not** E's independent review. A fresh Pi
whole-repository + final-diff bugs-only review remains the coordinator's next
gate. PR #20's description is deliberately unchanged per dispatch; this file
and `implement.md` supersede its historical #16-open/inventory snapshot. Final
record-commit CI must be verified for its exact head and reported to `wA8:p9`;
the merge runs above are not evidence for a later head. E does not merge/push
main, archive the parent task or clean up other branches/worktrees.

## 8. Approved B/main integration — 2026-12-08

The current product comparison is approved main
`2805d37102a88dacd86491a52b2e68528095eac2` to integration
`7445d646d3a4a0bb2d0c4a12dda082b07643bb57`. The latter contains B through
`5cc50cb05f868146c10186a08375c344a3aaeb27` and documentation-only main
`52d11b85ac47513b28cbe43013b9ecf04b67fae5`. The 51 incoming paths in the
second merge are under `.trellis/`; every counted product/test/document blob
is identical between `5cc50cb` and `7445d646`.

The coordinator recounted tracked Git blobs using section 1's LF-safe physical
line formula. Per-file line counts/hashes and the read-only counting script are
preserved externally in `slim-b-integration/inventory-2805d371-7445d646-coordinator.json`
under the dated handoff directory.

| Area | Main `2805d371` | Integrated E `7445d646` | Delta |
|---|---:|---:|---:|
| Backend JS | 5,290 | 5,163 | −127 |
| Web asset JS | 6,036 | 5,997 | −39 |
| Web asset CSS | 1,124 | 1,084 | −40 |
| Web HTML | 136 | 136 | 0 |
| Tests/helpers JS | 7,349 | 7,456 | +107 |
| Scripts | 1,630 | 1,630 | 0 |
| Docs | 682 | 643 | −39 |
| **Source-area total** | **22,247** | **22,109** | **−138** |
| README | 308 | 270 | −38 |
| All browser JS | 231 | 388 | +157 |
| **Source areas + README + all browser JS** | **22,786** | **22,767** | **−19** |
| **Runtime (backend + Web JS/CSS/HTML)** | **12,586** | **12,380** | **−206 (1.64%)** |

The shared 30-line property test is already present in this baseline. No second
subtraction applies. Tests and browser additions are included in the −19 result;
the result does not meet the −50% target. B's async hashing and benchmark tooling
are baseline functionality, not E savings. Backend feature totals now are:
runtime/SQL 1,652; local auth 340; OIDC/settings 1,319; Huawei 64; admin/app 751;
auth routes 222; trips 495; catalog 100; AI 220 (sum 5,163). Web feature sizes
remain as recorded in section 2. The same repeated-window scan yields backend
138→61, Web 120→43, tests 132→132 and scripts 0→0 repeated lines; it is not a
coverage measure or permission to remove retained features.

Integration resolutions preserve both B/E implementation histories, B's async
auth/actor/bearer guards and E's exact-ID ownership cleanup. The already authorized
legacy test deletion remains; its incoming B version is preserved outside the
worktree. The second merge's backend index conflict retains “初始管理员” and adds
the async-auth contract link. Shared workflow, browser cleanup, package, collector
and benchmark files retain approved main blobs. No product/test edits accompany
the documentation merge.

| Exact head | Push CI | PR CI | Result |
|---|---|---|---|
| `5cc50cb` | `48042178588` | none: then conflicting with newer main | push success only |
| `7445d646` | `48065998380` | `48066010731` | both completed success |

At `7445d646`, PostgreSQL/MySQL each pass **44 test files + 120/120 smoke**;
Chromium passes **28/28** across the four width/theme projects, with independent
fixture cleanup success. Docker passes **8/8 Compose scenarios**, both SQL
runtimes, restart persistence, instance lock and image/non-root checks.
Feature image/release jobs are conditionally skipped. PR #20 is mergeable.
The documentation record commit must receive its own exact-head push/PR CI;
the coordinator attaches those run IDs externally to avoid a self-referential
commit loop. Fresh whole-repository/final-diff independent Pi review remains
required before main merge. No local tests, builds, installs or browser runs.
