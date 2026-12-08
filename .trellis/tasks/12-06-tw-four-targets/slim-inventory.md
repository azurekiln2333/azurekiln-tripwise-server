# Slim inventory — SQL baseline and UI cleanup

Task: `.trellis/tasks/12-06-tw-four-targets` · E · `feat/tw-slim`

`rebase-sql.md` and its 2026-12-08 additions are authoritative. Source counts
compare main **`9a8044c`** with **`9a636a5`**; the final `e2e/slim.spec.js` cleanup
has **157 lines** (counted separately below). F's recursive collector is merged
unchanged in `9183ee7`. Shared F/G/property additions are not E deletion savings
or costs. No local tests/builds/browsers ran.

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

| Area | Before `9a8044c` | After `9a636a5` | Delta |
|---|---:|---:|---:|
| Backend JS | 5,207 | 5,080 | −127 |
| Web asset JS | 6,036 | 5,997 | −39 |
| Web asset CSS | 1,124 | 1,084 | −40 |
| Web HTML | 136 | 136 | 0 |
| Tests/helpers JS | 6,530 | 6,667 | +137 |
| Scripts | 1,106 | 1,106 | 0 |
| Docs | 682 | 643 | −39 |
| **Source-area total** | **20,821** | **20,713** | **−108 (0.52%)** |
| README (separate) | 308 | 270 | −38 |
| **Source areas + README** | **21,129** | **20,983** | **−146 (0.69%)** |

Runtime (`src` + Web JS/CSS/HTML) is **12,503 → 12,297, −206 (1.65%)**. The
source-area tree comparison includes shared `bf4f385` `test/prop.test.js` (+30),
which E did not author. Excluding that shared addition, E's net source-area delta
is −138; including README, −176. Regression tests are counted, not hidden to make
a deletion claim look larger. Browser tests are a new top-level directory outside
the original denominator: E's final `e2e/slim.spec.js` **+157**, shared G harness
`account.js` / `ai-stub.js` / `server.js` / `smoke.spec.js` **+135**. Including all
of those and README, the tree is **21,129 → 21,275 (+146)**. Excluding only shared
G **135** and property **30** additions gives E-attributable **−19 net lines**.
The real gain is less runtime/duplicate code and no passive UI clutter, not a
50% reduction concealed behind excluded tests. Harness follow-ups in pending
PR #16 are not included until the coordinating agent merges them.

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

## 2. Feature inventory at `9a636a5`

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

OIDC is another retained 1,319 backend lines. Removing half of 20,821 lines means
about 10,410 lines: proven dead/duplicated cuts alone are nowhere near that target.

## 3. Compatibility deletion evidence

Rechecked at `9a636a5`, from this worktree:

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

| Area | Main repeated lines | After repeated lines | After total |
|---|---:|---:|---:|
| Backend | 138 | 61 | 5,080 |
| Web assets JS/CSS | 120 | 43 | 7,081 |
| Tests | 132 | 132 | 6,667 |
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

F **PR #15** is merged (`9a8044c`) and this branch merged it in `9183ee7`.
Playwright **PR #16** remains **open at `539ba825`**: the branch contains its old
`4c3cfb4` harness through `ba83397`, not its later graceful-cleanup/publication
fixes. E does not change G's harness, workflows or package files. The coordinating
agent must review/merge #16, then E's PR can absorb main, recount shared additions
and rerun CI. Do not merge E before that gate and a fresh Pi full-repository +
diff bugs-only review. No main push/merge or other worktree cleanup is performed
by E.
