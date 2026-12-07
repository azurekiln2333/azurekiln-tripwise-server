# Slim inventory — web, catalog, docs, tests, scripts

Task: `.trellis/tasks/12-06-tw-four-targets` · line E (`feat/tw-slim`)

## SQL rebase checkpoint (2026-12-08)

`rebase-sql.md` overrides the historical measurements below. SQL baseline: main `36c7a69`;
merge resolved/pushed as `6207e08`. Retained SQL deployment/backup and initial-admin instructions;
removed the never-used 40-line deployment upgrade table and SSO migration wording.
No local tests/builds were run. Fresh measurements follow in the next inventory commit.

### Compatibility deletion evidence

- `git grep -n -E 'gatewaySub|ownerIds|findUserByOwnerId' -- src web test scripts docs`
  before deletion finds only `src/db.js`, `src/routes/admin.js` and
  `test/auth-legacy-data.test.js`; after deletion it has **zero hits**.
- Production user constructors are `src/db.js:createUser()` only: bootstrap, password
  registration, Huawei login, admin creation and SSO all call it. It initializes every
  field that the removed `migrate()` user loop filled (`role`, `disabled`, `email`,
  `ssoIssuer`, `ssoSubject`, `updatedAt`, `lastLoginAt`, `tokensValidAfter`).
  No production caller writes `gatewaySub` or creates `source: 'gateway'`.
- `src/auth.js:authenticate()` produces `sub: user.id`; trips/favorites routes use that
  `ctx.auth.sub`, and admin creation/transfer validates a real `user.id`. Thus real
  ownership is one id, not a gateway alias. Cascades and admin owner lookup now use
  exact ids; live SQL dirty marking remains intact.
- The removed legacy test was the sole producer/assertion of gateway-owned rows and
  alias lookups. Current-account cascades, owner transfer/search and session rejection
  remain covered by `test/admin.test.js`, `test/migration.test.js` and
  `test/auth-platform.test.js` (coverage must be verified in CI, not claimed locally).
- Startup settings defaults, SSO defaults, destination seeding and its persisted
  one-time marker are **kept**: an empty SQL database still needs them. Only the
  old-user fill-in loop and its now-unused `fill()` change-result tracking are removed.

### Outside E ownership / pending verification

- `test/migration.test.js` first test still asserts that incomplete legacy users get
  field defaults. Its fixture/expectations must be updated by the coordinator before
  integration; E is not authorized to edit that file.
- `.trellis/spec/backend/{index,platform-auth-admin}.md` still mandate legacy user
  filling/gateway aliases and mention the removed test; coordinator must align them.
- `README.md` still contains its own old-environment upgrade table; outside E ownership.
- GitHub Actions major outage: merge run `47901009972` (manual dispatch) is queued,
  jobs `[]`; no available failed logs and no two-dialect success claim yet.

---

## Historical pre-SQL measurements (not current SQL coverage)

Every number below is measured on `feat/tw-slim` at base `bf4f385` (after `env-deploy-only`
merged), with the scripts in `.bench-scratch/` (not committed):

| Tool | What it measures |
|---|---|
| `.bench-scratch/count.js` | total / non-blank / comment lines per file (CRLF-safe: Node's `readline` skips a `\r\n` blank last line, so earlier counts were 1 line low per file) |
| `.bench-scratch/dup.js` | lines inside 8-line windows that occur 2+ times (normalized whitespace) |
| `.bench-scratch/fnsizes.js` | largest blocks, names referenced only once |
| `.bench-scratch/cov-preload.js` + `cov-stats.js` | function coverage of `src/**` including `server.js` / `scripts/smoke.js` child processes (`v8.takeCoverage()` after each response and every 100 ms, union across 1036 reports) |
| `.bench-scratch/cov-web-preload.js` + `cov-web-detail.js` | function coverage of `web/assets/*.js` (gives `vm.runInContext` sources a `file://` URL so V8 attributes them; inner functions of executed top-levels) |

Signals: function coverage = **executed at least once** by `node --test "test/**/*.test.js"` (191 tests) + `node scripts/smoke.js` (120 checks).

## 1. Line counts by area

Counted from git blobs (`.bench-scratch/areas.js`), so CRLF and a blank last line cannot skew it:

| Area | Files | Lines (base `bf4f385`) | Lines (after this line) | Delta |
|---|---|---|---|---|
| Backend `src/**/*.js` | 28 | 4193 | 4093 | −100 |
| `web/assets/*.js` | 5 → 6 | 6073 | 6079 | +6 |
| `web/assets/*.css` | 3 | 1124 | 1096 | −28 |
| `web/*.html` | 3 | 136 | 138 | +2 |
| `web/assets/stock/` images + `credits.json` | 7 | 86 (credits.json) | unchanged | — |
| Tests `test/**/*.js` | 28 | 5135 | 5143 | +8 |
| Scripts `scripts/` | 4 | 799 | 799 | 0 |
| Docs `docs/*.md` | 5 | 589 | 548 | −41 |
| **Total** | | **18 049** | **17 896** | **−153** |

Individually: `web/assets/api.js` 1403 → 1307, `src/catalog.js` 105 → 5, new
`web/assets/destinations.js` 112, `app.js` 2516 → 2514, `admin.js` 1742 → 1734,
`style.css` 878 → 852, `admin.css` 187 → 185.

`web/assets` JS+CSS before: 7197 lines; 7205 non-comment lines, **130 (1.8 %)** inside repeated 8-line
windows — 110 of them the duplicated destination catalog (§5). After the dedupe (`5995ad7`): `src` 45
(1.1 %), `web/assets` 53 (0.7 %); the rest is OIDC test scaffolding and a few layout rules.

## 2. Feature inventory

`app.js` / `api.js` / `admin.js` are attributed line-by-line with explicit ranges
(`.bench-scratch/features.js`); the three ranges cover 2516/2516, 1403/1403 and 1742/1742 lines.

Columns: lines · user visible · coverage evidence · impact if deleted.

### 2.1 User web — `web/assets/app.js` (2516 lines)

| Feature | Lines | Visible | Coverage evidence | Impact if removed |
|---|---|---|---|---|
| Infrastructure (constants, `S`, utils, toast, delete-confirm, form validation, router, `$`/`$$`, dlg infra, ACT dispatch, `wire`) | 1114 | — | most handlers only exercised through `test/web-app.test.js` (6 tests) render helpers; ACT object itself never executed by tests | everything breaks; this is the shared core |
| Local login / register (`loginHTML`, conn card, `auth-*` handlers) | 347 | yes | `loginHTML`/`connCardHTML` covered by 5 tests in `test/web-app.test.js`; handlers not covered | no way to sign in (unless SSO-only) |
| Trip + home main flow (home, list, detail, activities, todos, packing, budget, bookings, journal, members) | 941 | yes | no test executes these renderers (only the login/shell helpers are exported into the sandbox) | the product itself — 37 % of the file |
| Destination catalog UI (`destHTML`, filters, favourites, route detail) | 146 | yes | not covered | "目的地" tab disappears; favourites and `create-from-dest` (turns a catalog route into a trip) break |
| AI (`aiHTML`, chat, itinerary edit/save, suggestions) | 258 | yes (needs a key or demo) | not covered | AI generate + travel chat disappear |
| "Destination catalog UI" duplicates nothing in the backend; the *data* is the duplicate (§5) | — | — | — | — |

### 2.2 User web — `web/assets/api.js` (1403 lines)

| Feature | Lines | Visible | Coverage evidence | Impact if removed |
|---|---|---|---|---|
| Infrastructure (store shim, `ApiError`, `uid`, export object) | 72 | — | all session/transport tests depend on it | everything breaks |
| Sessions + transport (generations, refresh sharing, 401 retry, `connect`, demo opt-in, `useDemo`/`leaveDemo`) | 284 | yes (invisible but user-facing) | `test/web-api.test.js` 20 tests (delayed refresh ×3, shared refresh, `account_disabled`, auth config cache, demo opt-in, offline) | sign-in, token refresh, offline detection |
| Local login / register / SSO (`login`, `register`, `logout`, `me`, `introspect`, `authConfig`, `ssoLogin`, `finishSsoReturn`, `SSO_ERRORS`) | 210 (326–402 + SSO capture 30–41) | yes | covered except `register()`, `introspect()`, legacy `authConfig` 404 branch | cannot log in / SSO return breaks |
| Demo backend (seed, `loadDb`, demo routes for every endpoint, demo AI) | 858 (516–1373) | only with `?demo=1`, `file://` or explicit choice — **not deleted** | 65 never-called inner functions ≈ 429 lines, but the whole demo router is only exercised through `admin-api` demo tests and `TW.useDemo` handshake; per-request demo data path has no test that drives it | user loses the offline demo (decision: keep, only list the size) |
| Duplicated destination catalog inside demo section | 113 (403–515) | — | identical data to `src/catalog.js` (JSON-identical, checked) | see §5 |

### 2.3 Admin web — `web/assets/admin.js` (1742 lines), `admin-api.js` (280)

| Feature | Lines | Visible | Coverage evidence | Impact if removed |
|---|---|---|---|---|
| Infrastructure (helpers, `S`, theme, dialog, event wiring) | 69 + 234 (interaction section) | — | not covered | everything breaks |
| Login card / bootstrap | 66 + 66 | yes | not covered | first admin cannot be created |
| Shell / overview / list (search, filter, paging) | 45 + 96 + 143 | yes | not covered | admin unusable |
| Users / trips editors | 114 + 99 | yes | not covered | admin cannot manage accounts or trips |
| Destinations editor | 348 | yes | `test/web-admin-api.test.js` demo destination tests (write paths in `admin-api.js`) | destinations can no longer be curated; public catalog is admin-managed so removing this also freezes the catalog |
| Settings (login methods, SSO, AI, Huawei, access, sessions) | 390 | yes | demo tests assert settings are rejected in demo mode | no way to enable SSO / AI / Huawei / CORS |
| Dialog | 68 | yes | — | — |
| `renderRecords()` | 5 | — | **0 references** (`fnsizes.js`: refs 1 = definition only) | none — dead (§6) |
| `admin-api.js` demo adapter (whole file switches to `TW.demoAdmin` shapes) | 281 total, demo-only paths inside | demo only | `test/web-admin-api.test.js` 5 demo tests | demo admin stops working (not deleted) |

### 2.4 Share — `share.js` (133) + `share.css` (59) + `share.html` (30)

Visible (any link holder), 2 tests round-trip Chinese content and fail-closed decoding. Not duplicated; keep.

### 2.5 Catalog data — `src/catalog.js` (106)

Only consumer: `src/db.js:81` seeds `data.destinations` on first run; `routes/catalog.js` serves from the DB;
`GET /api/admin/destinations` edits it. 0 uncovered functions (data only). Two copies exist (§5).

### 2.6 Backend, by feature (uncovered = never executed by tests+smoke)

| Area | Files (lines) | Uncovered evidence |
|---|---|---|
| Auth / bootstrap / lockout | `auth.js` 110, `bootstrap.js` 97, `routes/auth.js` 187, `routes/bootstrap.js` 29 | 0 uncovered functions |
| SSO / OIDC / Huawei | `oidc.js` 336, `routes/oidc.js` 294, `sso-config.js` 354, `sso-users.js` 159, `huawei.js` 65, `routes/admin-sso.js` 87 | `admin-sso.js:22 fail()` never executed (3 lines) |
| Admin | `routes/admin.js` 379, `admin-shape.js` 43, `routes/admin-settings.js` 46 | 0 uncovered |
| AI | `routes/ai.js` 221 | 0 uncovered |
| Trips / favorites / catalog routes | `routes/trips.js` 464, `routes/catalog.js` 96 | `routes/trips.js:296 updatePacking` (12 lines), `routes/catalog.js:42 removeFavorite` (4 lines) |
| DB / settings / misc | `db.js` 334, `app-settings.js` 169, `settings.js` 72, `secretbox.js` 110, `jwt.js` 50, `passwords.js` 34, `static.js` 89, `server.js` 159, `config.js` 61, `router.js` 44, `validators.js` 26, `admin-shape.js` | `db.js:112 findUserByHuaweiId` (7), `db.js:147 updateNickname` (6), `server.js:151` (5) |

Total `src`: **270/284 functions executed (95.1 %), ~37 of 5886 lines never executed (0.6 %).**
The never-executed set is missing tests, not dead code: every one of them is reachable from a route or a db helper that a test does call. → list only, don't delete (owned by other lines anyway).

### 2.7 Tests and scripts

| File | Lines | Note |
|---|---|---|
| `test/oidc.test.js` | 706 | largest; 60 lines inside repeated windows |
| `test/sso-config.test.js` | 316 | 20 repeated lines |
| `test/web-admin-api.test.js` | 577 | only web tests that drive the demo backend |
| `scripts/smoke.js` | 537 | 120 checks; 0 repeated 8-line windows |
| `scripts/ci-docker-smoke.sh` | 197 | compose verification; 0 repeated windows |

## 3. Largest code blocks (`.bench-scratch/fnsizes.js`)

| Lines | Block |
|---|---|
| 621 | `app.js:1732 ACT` (75 handlers) |
| 222 | `scripts/smoke.js:311 main` |
| 148 | `app.js:2366 wire` |
| 144 | `api.js:526 seed` |
| 124 | `api.js:700 demoAdmin` |
| 115 | `admin-api.js:142 demo` |
| 101 | `scripts/smoke.js:209 runConfiguredAiChecks` |
| **96** | `src/catalog.js:8 kDestinations` |
| **96** | `web/assets/api.js:408 kDestinations` (same data, §5) |
| 94 | `src/routes/oidc.js:157 callback` |
| 68 | `scripts/smoke.js:45 fakeItinerary` |
| 49 | `src/static.js:38 serveStatic` |

## 4. Duplication

8-line windows: `src` 122 lines (2.9 %), `web/assets` 130 (1.8 %), `test` 116 (2.2 %), `scripts` 0.
Almost all of it is the destination catalog (110 of the 130 web lines, 77 of the 122 src lines,
`src/catalog.js` vs `web/assets/api.js`) plus OIDC test scaffolding. Outside the catalog there is no
copy-paste block large enough to be worth an abstraction.

## 5. Catalog dedupe (executed)

`src/catalog.js` and `web/assets/api.js` carry the same six destinations (JSON-identical objects,
checked with `.bench-scratch/catdiff.js` → `identical JSON true`), 113 web lines vs 96 src lines.

Chosen approach (smallest change that keeps the demo offline): the demo needs the catalog **before any
network call** and from `file://`, so serving it from the API or a build step is out. Instead the web copy
becomes a shared asset loaded by both:

- `web/assets/destinations.js` — one copy of the data, plain script:
  `window.TW_CORE = window.TW_CORE || {}; window.TW_CORE.kDestinations = [...]` (works as a classic
  `<script>`, in `vm.runInContext` and via `require`).
- `web/index.html` / `web/admin.html` load it **before** `assets/api.js`; `api.js` reads
  `window.TW_CORE.kDestinations` and keeps working if the file is missing (no hard dependency for
  embedders).
- `src/catalog.js` requires `../web/assets/destinations.js` (the file falls back to
  `module.exports` when `module` exists) — the backend keeps exporting `kDestinations` with the same shape,
  so `db.js` and every test are unchanged.

Trade-off: server now depends on a file under `web/`. It is shipped in the image (Dockerfile copies `web/`),
and `Dockerfile`/`.dockerignore` do not exclude `web/assets`. Rejected alternative: generating the src file
from the web one at build time — no build step in this repo, and it would break `node src/server.js` from a
fresh clone.

## 6. Deletions executed (each with its evidence)

| Commit | What | Evidence |
|---|---|---|
| `refactor(web): dedupe the destination catalog into one shared asset` (`5995ad7`) | catalog `api.js` copy → `assets/destinations.js`; `src/catalog.js` re-exports it | JSON-identical copies; `api.js` 1403→1309, `src/catalog.js` 106→5, new asset 112; repeated 8-line lines `src` 122→45, `web/assets` 130→53 |
| `style(css): drop selectors no view can emit, merge od-clamp-2 rules` (`f16c7e0`) | 25 selectors, `renderRecords()` | 0 references each; `style.css` 878→852, `admin.css` 187→185, `admin.js` 1742→1736 |
| `refactor(web): drop legacy auth-config fallback and gateway source label` (`02d2be8`) | `LEGACY_AUTH_CONFIG` + 404 branch, `gateway` label, stale comment | server always answers 200 (`routes/auth.js`); `db.js:134` stores only local\|huawei\|sso; `web-api.test.js:122` updated |
| `style(web): drop icon entries no call site requests` (`02e9882`) | `ICONS.sparkle`, `ICONS.server`, `icons.menu` | literal grep over `web/**` = 0 uses; every other icon key is a literal `ic('x')` argument or a table value (TYPE/CAT/BOOK_ICON/NAV/meta), enumerated |
| `style(web): drop admin reload-settings action no button emits` (`33b8123`) | 1 dispatch line | 0 `data-action="reload-settings"` in `admin.js`/`admin.html`; the settings error panel emits `data-action="reload"` instead |
| `docs(deploy): drop the upgrade-from-.env section and its migration table` (`aecafea`) | `deploy.md` 42 lines, `sso.md` 4 lines | never deployed ⇒ no operator upgrades from a pre-panel `.env`; the 28-row old-variable table and the OAuth2-gateway paragraph describe a migration nobody performs; the rollback line stays under "自动更新与固定版本" |
CSS proof (references counted outside the CSS file itself, so `.btn-sm` inside `.btn-icon.btn-sm` does not
count): `.chip-sm`, `.btn-sm` (0 refs; `field-sm` also 0 but its rule is scoped `.inline-form .field-sm` and
`inline-form` is used), `.od-touch`, `.od-screen`, `.od-scroll`, `.od-spacer`, `.od-keep`, `.od-lines-2`,
`.od-row-top`, `.od-stat`, `.od-tile`, `.od-fixed`, `.od-clamp-3`, `.promo` (+`.promo p` + media query),
`.day-chip .pip`, `.li .item-title.as-btn`, `.form-grid .span-2` (+ media query), `.sso-address`,
`admin.css .admin-nav-count`, `admin.css .admin-nav-label`.
Kept on purpose: `bk-flight/hotel/train/other` are emitted dynamically (`app.js:1219 'ticket bk-' + type`),
`accent-text`/`org`/`w3` hits are substring matches of other names (`--accent-text`, `forg…`, `w3.org`).

## 7. Legacy compatibility candidates (user confirmed: never deployed ⇒ no data/token compatibility needed)

| Candidate | Lines | Evidence | Decision |
|---|---|---|---|
| `api.js` `LEGACY_AUTH_CONFIG` + `GET /api/auth/config` → 404 fallback | 4 | `web-api.test.js:122` was the only test; the server always answers 200 (`src/routes/auth.js`) | **deleted** (`02d2be8`) |
| `admin.js` `SOURCE_LABEL.gateway = '网关（旧）'`, `app.js` `src.gateway` | 2 | gateway mode deleted from the server (`docs/deploy.md:126`); `db.js:134` can only store local\|huawei\|sso | **deleted label, kept the `sourceText` fallback** (`02d2be8`) |
| `admin.js:165` comment “local leftover session without user is cleared” | 0 (comment) | that record shape came from the deleted `TW.sso`/gateway era (`web.md:67`); `restoreSession()` already ignores records without `user.id` (`api.js:199`) | **reworded** (`02d2be8`) |
| server-generated token compatibility (`gatewaySessions`, `gatewayTombstones`, `gatewaySub`) | src-side | `src/db.js:18-19,134,159,164`, `test/auth-legacy-data.test.js` | report only — other line's files |
| `api.js` `tw.base` read from `localStorage` when not http(s) | 1 | only `file://`; saved by the same build (`api.js:124`) | keep (live path for `file://` demo) |
| `api.js` `uid()` Math.random fallback when `crypto.randomUUID` missing | 4 | every browser since 2022 has `randomUUID`; demo only | keep (demo data ids, 4 lines, no risk) |
| `admin.js:402` `try/catch` around `history.replaceState` ("旧浏览器忽略") | 1 | comment only | keep (1 line) |
| `share.js` `window.TW ?` guard for the share-dialog base URL | 1 | `share.js` also loads on `share.html` without `TW` | keep — **not** legacy, `share.html` has no `api.js` |
| `src/db.js` gateway fields/session helpers, `auth-legacy-data.test.js` | src-side | another line's file; still asserted by 110-line test | report only |



- 后端列表（§2.6）统计的是 `src/**` 所有 `.js`，含空行与注释；测试与脚本同口径。
- `web/assets/destinations.js`（112 行）是 §5 去重后的唯一目的地副本，服务器与浏览器共用。
## 8. To delete 50 % of the code: what would have to go

Total measured (git blobs): src 4193 + web/assets 7197 + web HTML 136 + test 5135 + scripts 799 + docs 589 = **18 049 lines**.
50 % = ~9 000 lines. Deleting only dead/duplicated code removes 113 lines, 0.6 % (`areas.js`). Reaching 50 % means removing\r\nwhole features; ordered by what they cost:

| Rank | Feature to remove | Lines | Why it is the cheapest big cut | What users lose |
|---|---|---|---|---|
| 1 | **Demo mode (web)** — `api.js` demo backend 858 + `admin-api.js` demo adapter ~200 + demo-only tests ~330 | ~1 390 | Never runs unless `?demo=1`/`file://`; a real backend exists; site then always needs the server | offline preview without a server; `file://` preview |
| 2 | **Destination catalog as a product feature** — admin editor 348 + public UI 146 + routes 96 + `db.js` seed/edit paths ~60 + `catalog.test.js`, parts of `admin.test.js` ~120 | ~770 | It is a curated content feature (6 cities), not infrastructure; trips have a free-text `destination` field | the "目的地" tab, favourites, `create-from-dest`; admin loses catalog curation |
| 3 | **Huawei login** — `huawei.js` 65 + `routes/auth.js` branch ~25 + admin panel ~40 + UI ~20 + `auth-platform` parts | ~170 | Needs a Huawei app id; the web UI already says "网页版暂不支持" | native app login via Huawei |
| 4 | **Bootstrap / init-code flow** — `bootstrap.js` 97 + `routes/bootstrap.js` 29 + admin card 66 + `grant-admin.js` 59 + docs | ~260 | `scripts/grant-admin.js` alone can create the first admin from the server shell | first-admin creation from the browser |
| 5 | **AI** — `routes/ai.js` 221 + `app.js` AI 258 + admin panel ~90 + smoke AI checks ~120 | ~690 | Optional, needs an API key, other lines own it | AI itinerary + chat |
| 6 | **Share page** — `share.js` 133 + `share.css` 59 + `share.html` 30 + tests 38 | ~260 | Strictly additive convenience | shareable read-only links |
| 7 | **Admin settings panels** (SSO/OIDC 336+294+354+159, access/CORS, sessions) | ~1 500 | Largest remaining block; SSO is the only real login for orgs, so removing it also removes SSO | org SSO, CORS control, TTL tuning |
| 8 | Tests + docs trimmed in proportion | ~2 500 | Only after the features above | regression safety |

Realistic ceiling without touching the product: ~1 400–2 600 lines (demo + catalog) = 8–14 %.
50 % (9 000 lines) means removing **ranks 1–6 and half of 7**: i.e. keeping only local password login,
trips/todos/budget/bookings/journal, admin users/trips, and the settings that make login work.
That is a product decision — listed, not executed.
