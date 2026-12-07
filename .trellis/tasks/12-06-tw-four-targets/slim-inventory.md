# Slim inventory — SQL baseline

Task: `.trellis/tasks/12-06-tw-four-targets` · E (`feat/tw-slim`)

`rebase-sql.md` is authoritative. Main baseline: `36c7a69`; merged tree: `6207e08`;
compatibility deletion: `184b49a`. These numbers replace the pre-SQL inventory, not
append SQL growth to the old deletion claims. No local tests or builds were run.

## 1. Counting contract and before/after

Count physical lines in tracked Git blobs (UTF-8, split on LF, ignore the empty item
following a final LF; blank/comment lines count). Use `git ls-tree -r --name-only <ref>`
and `git show <ref>:<path>`; `.bench-scratch/areas.js 36c7a69` independently reproduces
the current worktree totals. Scripts are retained locally; output stays on stdout.

Included: `src/**/*.js`, direct `web/assets/*.{js,css}`, `web/*.html`, `test/**/*.js`,
`scripts/**/*.{js,sh}`, `docs/**/*.md`. Excluded: README, task/spec prose (including this
inventory), root configs/Dockerfile, lockfile, images and stock credits. This is a
source-area denominator, **not every line in the repository**.

| Area | Main files | Main `36c7a69` | Merged `6207e08` | After `184b49a` | vs main | This round after merge |
|---|---:|---:|---:|---:|---:|---:|
| Backend JS | 35 | 5,207 | 5,107 | 5,080 | −127 | −27 |
| Web asset JS | 5 → 6 | 6,036 | 6,042 | 6,042 | +6 | 0 |
| Web asset CSS | 3 | 1,124 | 1,096 | 1,096 | −28 | 0 |
| Web HTML | 3 | 136 | 138 | 138 | +2 | 0 |
| Tests/helpers JS | 44 → 45 → 44 | 6,530 | 6,568 | 6,462 | −68 | −106 |
| Scripts | 6 | 1,085 | 1,085 | 1,085 | 0 | 0 |
| Docs | 5 | 682 | 641 | 641 | −41 | 0 |
| **Total** | | **20,800** | **20,677** | **20,544** | **−256 (1.23%)** | **−133** |

The merged history also brings the shared `bf4f385` `test/prop.test.js` (+30 lines).
It is not an E deletion: exclude that shared addition and E's listed source-area
changes are **−286 lines (1.38%)** relative to main. The full branch-tree comparison
above remains −256. Runtime source alone (`src` + Web JS/CSS/HTML) is
12,503 → 12,356, **−147 (1.18%)**. No 50% deletion is claimed.

### Individual changed files

| File | Main | After | Delta |
|---|---:|---:|---:|
| `src/catalog.js` | 105 | 5 | −100 |
| `src/db.js` | 603 | 577 | −26 |
| `src/routes/admin.js` | 378 | 377 | −1 |
| `web/assets/api.js` | 1,403 | 1,307 | −96 |
| `web/assets/destinations.js` | 0 | 112 | +112 |
| `web/assets/app.js` | 2,516 | 2,514 | −2 |
| `web/assets/admin.js` | 1,708 | 1,700 | −8 |
| `web/assets/style.css` | 878 | 852 | −26 |
| `web/assets/admin.css` | 187 | 185 | −2 |
| `test/auth-legacy-data.test.js` | 106 | 0 | −106 |
| `docs/deploy.md` | 266 | 226 | −40 |

`docs/sso.md` and `docs/admin.md` only change wording (no line delta); `docs/web.md`
is −1. HTML adds two script lines; existing browser sandbox/auth-config tests gain
8 lines, and the shared property-helper test adds 30.

## 2. Current feature inventory

### Backend (all 35 files; non-overlapping groups sum to 5,080)

| Area | Files | Lines |
|---|---|---:|
| Runtime and SQL | `config`, `server`, `router`, `static`, `db`, `store/*` | 1,652 |
| Local auth/bootstrap/validation | `auth`, `jwt`, `passwords`, `bootstrap`, `validators`, `accounts` | 326 |
| OIDC and login settings | `oidc`, `routes/oidc`, `sso-config`, `sso-users`, `settings`, `secretbox` | 1,319 |
| Huawei provider | `huawei` | 64 |
| Admin and app settings | `routes/admin`, `routes/admin-sso`, `routes/admin-settings`, `admin-shape`, `app-settings` | 718 |
| Auth routes (mixed local/Huawei/session) | `routes/auth` | 186 |
| Trips and collections | `routes/trips` | 495 |
| Catalog routes/data loader | `routes/catalog`, `catalog` | 100 |
| AI | `routes/ai` | 220 |

### User Web (`app.js`, all 2,514 lines)

| Section (inclusive lines) | Lines |
|---|---:|
| Constants/state/utils/forms/theme 1–438 | 438 |
| Login and connection 439–570 | 132 |
| App chrome 571–639 | 69 |
| Router 640–774 | 135 |
| Home 775–892 | 118 |
| Trip list 893–936 | 44 |
| Trip detail and collections 937–1287 | 351 |
| Destination views 1288–1379 | 92 |
| AI views 1380–1517 | 138 |
| Dialogs and mixed feature actions 1518–2362 | 845 |
| Event wiring/closure 2363–2514 | 152 |

The large mixed action section is not dead code. It holds trip editing, collections,
login, demo, favorites, AI, share and interaction handlers used by emitted `data-act`.

### API/admin/other Web (remaining 3,528 JS lines)

- `api.js` **1,307**: transport/session/auth 1–404 (**404**), demo backend 405–1277
  (**873**), export surface 1278–1307 (**30**). Demo AI 1168–1276 (**109**) is a
  subset of the demo backend, not an extra block.
- `admin.js` **1,700**: core 68; login 56; boot/navigation 62; view dispatch 45;
  overview 96; lists 137; dialog infrastructure 68; users 114; trips 99;
  destinations 91; settings 587; audit 53; interactions/closure 224.
  These contiguous sections cover the whole file without overlaps.
- `admin-api.js` **277**: demo shape helpers 26–63 (**38**) and demo adapter
  99–255 (**157**); remaining **82** lines are shared/remote routing and exports.
- Shared `destinations.js` **112**; share implementation `share.js` **132**.
- Styles: `style.css` **852**, `admin.css` **185**, `share.css` **59**.
  HTML: combined **138**, including `share.html` **30**.

### User-visible features: size only, **none removed**

These are measured dedicated blocks, **not promises of total removable lines**.
Shared settings, routing, helpers, UI state, styles and mixed tests need a separate
scope decision. Rows overlap (notably demo AI), so do not sum them as savings.

| Feature | Measured dedicated implementation | Tests/shared code | Decision |
|---|---|---|---|
| Huawei | provider 64 + `routes/auth.js:77–109` 33 = **97** core lines | Huawei credentials/login toggles share app settings/admin/UI; mixed `auth-platform`/store/setting tests | **keep** |
| Offline demo | `api.js:405–1277` 873 + `admin-api.js:26–63,99–255` 195 = **1,068** | Does not count opt-in/session dispatch, shared catalog 112, app demo controls, or demo tests mixed into `web-admin-api.test.js` (575 total) | **keep** |
| AI | `routes/ai.js` 220 + app renderers 1381–1516 (136) + actions 2233–2349 (117) + demo AI 1168–1276 (109) = **582** | Demo AI is inside the previous row; admin credentials/test controls and smoke provider checks are additional mixed code | **keep** |
| Share | JS 132 + CSS 59 + HTML 30 = **221** | `test/web-share.test.js` **42**; app/shell wiring remains | **keep** |

Other large retained product blocks include OIDC (1,319 backend lines), the catalog
(data/routes/editor/views), and trip collections. Main's 50% target is 10,400 source
area lines; the actual net reduction is 256. Reachable optional features are not
"unused" just because a coverage run misses their paths. Removing half requires a
new product decision and corresponding test/doc changes, not more dead-code cuts.

## 3. Deletion evidence

### Never-deployed compatibility (`184b49a`)

Before deletion:

```text
git grep -n -E 'gatewaySub|ownerIds|findUserByOwnerId' -- src web test scripts docs
```

Only `src/db.js`, `src/routes/admin.js` and `test/auth-legacy-data.test.js` match.
After deletion the same search, plus `auth-legacy-data`, has **zero hits** in those
production/test/doc areas. Task/spec history is intentionally not rewritten by E.

| Deleted/simplified area | Evidence of no live dependency | Net lines |
|---|---|---:|
| Gateway owner lookup, alias exports and cascades in `db.js` | No production constructor writes `gatewaySub` or `source: 'gateway'`; `authenticate()` sets `sub: user.id`; trip/favorites routes use `ctx.auth.sub`; admin creation/transfer validates actual ids. Replace aliases with exact-id reads/cascades, retaining SQL dirty marks. | −17 |
| Old-user `migrate()` loop and `fill()` change-result bookkeeping | Every production constructor calls `db.createUser()`: bootstrap, registration, Huawei, SSO and admin create. It already sets `role`, `disabled`, `email`, `ssoIssuer`, `ssoSubject`, `updatedAt`, `lastLoginAt`, `tokensValidAfter`; remaining `fill()` callers need no return value. | −9 |
| Admin alias filter/owner lookup | Five alias owner lookups become `findUserById`; the sixth alias consumer (the filter) compares `trip.userId` directly. Password hash lines are untouched (B ownership). | −1 |
| `test/auth-legacy-data.test.js` | Sole producer/assertion of gateway-owned rows and alias lookups; no imports refer to the file. Current-user cascade/owner transfer/search/session tests remain in admin/migration/auth-platform tests. | −106 |
| **This round after merge** | | **−133** |

Startup settings/SSO defaults, destination seeding and its persisted one-time marker
are **kept**: fresh SQL databases still need initialization. No token formats, live
record fields, SQL schema, password logic or optional features were removed.

### Carried-forward cuts, rechecked after the SQL merge

| Commit | Cut | Evidence / retained wiring |
|---|---|---|
| `5995ad7` | Destination catalog dedupe | Sole data copy is `web/assets/destinations.js`; `src/catalog.js` re-exports it; user/admin HTML load it before `api.js`. Historical comparison found the two catalogs JSON-identical. Offline/file preview still requires no network. Combined catalog-related files −82 lines before other API changes. |
| `f16c7e0` | Unemittable CSS selectors, duplicate clamp rule, `renderRecords()` | Per-selector scan of Web JS/HTML plus dynamic class inspection; current production tree has no `renderRecords` calls. Keep dynamic booking classes and icon keys; a raw grep/coverage miss alone is not deletion proof. CSS net −28; renderer −6. |
| `02d2be8` | `LEGACY_AUTH_CONFIG`/404 fallback and gateway labels | Auth route always serves config; browser config test now rejects missing config. Exact legacy constant has no references; all live login sources remain. |
| `02e9882` | Unrequested icons (`sparkle`, `server`, admin `menu`) | No emitted literal or table-based requests for those entries. Other dynamic icons remain. |
| `33b8123` | `reload-settings` dispatch arm | No button emits it; error retry emits `reload`. No remaining reference in Web. |
| `aecafea`, resolved in `6207e08` | Deploy upgrade section / SSO migration prose | Project never deployed; no old `.env`/gateway users to migrate. SQL backup/restore and fixed-version rollback instructions are kept. Main's upgrade section is 40 lines, not the old pre-SQL 42. |
| Inventory follow-up | `docs/admin.md` migration link wording | Last `docs/*` reference to the old environment upgrade table; remove the obsolete clause, keep the live settings guide link. No line delta. |

Earlier history also has a Dockerfile copy line and browser sandbox/auth-config test
adjustments needed by catalog sharing. These predate the revised Ownership table;
E made **no new edits** to those now-outside-owned paths during this SQL round.
The branch also contains the shared property-helper commit, not an E deletion.

## 4. Duplication and coverage limits

Re-measured normalized eight-meaningful-line windows across tracked JS/CSS/shell:
strip whitespace-only/bracket-only/comment-only lines, collapse whitespace, count
physical lines covered by windows occurring at least twice. Final-LF-safe totals:

| Area | Main repeated lines | After | After physical lines |
|---|---:|---:|---:|
| Backend | 138 | 61 | 5,080 |
| Web assets JS+CSS | 120 | 43 | 7,138 |
| Tests | 132 | 132 | 6,462 |
| Scripts | 0 | 0 | 1,085 |

`.bench-scratch/dup.js` finds the same repeated-line numerators but adds one phantom
final-LF line per file to its denominator; use the blob counts above. Remaining
matches include SQL dialect statements, trip validation and test scaffolding, not
proven dead code. Function-block/reference scan has no definition-only production
function candidates. Static scanners have known dynamic-use false positives (icons,
booking CSS, generated settings actions), which were **not** deleted.

The old pre-SQL executed-function coverage is historical, not coverage of this SQL
tree. It was not rerun locally, and no current percentage is claimed. CI executes
the browser/SQL regression files; coverage instrumentation was not added to CI.

## 5. CI evidence and integration blockers

| SHA | Run | Result |
|---|---|---|
| `6207e08` (merged tree) | `47901009972`, manual | **success**: PostgreSQL, MySQL and docker-smoke; image/release skipped as expected |
| `184b49a` (compatibility deletion) | `47901582228`, manual | **failure** on both dialects: only `test/migration.test.js` fails; docker-smoke skipped |

Verified via `gh run list --branch feat/tw-slim` and `gh run view <id> --log-failed`.
Actions had a major outage; pushes did not create runs, so manual dispatch was used.
No workflow/check-suite changes and no local test/build fallback.

The deletion run is a real outdated-contract assertion, not `startup_failure`:
`test/migration.test.js:43` expects `old@example.com` role `user`, actual `undefined`
after the old-user fill loop is removed. Both dialect logs identify **one failing
file**. Other top-level files pass; this is **not** a full-suite success claim.

**Coordinator action, outside E ownership:**

1. Update `test/migration.test.js` first fixture/assertions to the never-deployed
   contract. Retain settings defaults, initial admin, seed idempotency/no revival
   and live cascade checks. Do not restore legacy production fill-ins to pass it.
2. Align backend specs: `index.md` still mandates missing user-field migrations;
   `platform-auth-admin.md` mandates gateway aliases and the deleted legacy test.
   Frontend spec also mentions `.od-touch` despite no emitted class use.
3. `README.md` still has its own old-environment upgrade table; outside E ownership.
4. Recursive test discovery F has not been merged into this branch; E adds no nested
   tests. C/D tests must not be assumed covered by E's top-level CI run.

`.bench-scratch/` retains **only scripts** (untracked); there is no `.test-runtime/`,
`data/`, coverage dump, generated report, local log or scratch output in this worktree.
Only `feat/tw-slim` was pushed; main integration and global branch cleanup belong to
the coordinator.
