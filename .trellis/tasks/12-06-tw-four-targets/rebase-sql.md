# Rebase on SQL storage (2026-12-08)

The original prd/design/implement (2026-12-06) assumed `db.json`. Main now stores everything in PostgreSQL / MySQL (`cbff600`). This file overrides the parts of `design.md` and `implement.md` that conflict; the four targets and acceptance criteria in `prd.md` stay.

## State at handoff (main `6df9297`, CI 47829854009 green)

| Line | Branch | State |
|---|---|---|
| A store | `feat/tw-store` | deleted: SQL replaced it. Corruption-safe load, append log and Windows rename retry no longer apply. |
| B speed | `feat/tw-speed` | 3 commits (async scrypt, bench, recheck after await). Conflicts with main in `package.json`, `test/admin.test.js`, `test/helpers/seed.js` (deleted on main). Bench scripts still drive `db.json`. |
| C bug props | `feat/tw-bug-props` | 4 commits pushed (`a8421c8`). `admin-guard`, `session-invalidation`, `sso-rules` use `test/props/helpers.js` `world()`/`seed()`, which write `db.json` and call `db.saveNow()`; both are gone. No `bug-map.md` yet. |
| D invariants | `feat/tw-invariants` | only an uncommitted `test/invariants/explore.js` (BFS state explorer). |
| E slim | `feat/tw-slim` | 10 commits pushed, −153 lines net. Conflicts with main in `docs/deploy.md`, `docs/sso.md`. |

## Rules that changed

- **No local tests or builds** (user, 2026-12-07). Overrides AGENTS.md "npm test before commit". Push the branch and read CI with `gh run list --branch <b>` / `gh run view <id> --log-failed`. Leave no `.test-runtime/`, `data/`, logs or scratch output in a worktree.
- **Never deployed** (user): no old data, tokens or gateway users exist. Compatibility code for them is deletable.
- **Test runner**: CI runs `scripts/ci-test-files.js`, which only picks up `test/*.test.js` (top level). Tests under `test/props/` or `test/invariants/` do not run in CI until line F lands.
- **Test databases**: `test/helpers/server.js` `startServer(env, initialData)` creates a database per call; `test/helpers/db.js` `createDatabase()`/`seedDatabase()` for in-process tests. A file that needs a database starts with `if (require('./helpers/db').bailWithoutDatabase()) return;` (path adjusted for depth).
- **Fix commits**: 50 on main now (was 29). The 21 new ones are mostly storage and validation fixes from the SQL work.

## Line F (new, Claude, `fix/ci-measure`)

`scripts/ci-test-files.js` reads `test/**/*.test.js` recursively and prints a per-file timing table sorted by duration. Lands first; B–E merge main after it.

## Revised lines

### B speed — p3, `feat/tw-speed`
1. Merge `origin/main`; resolve the three conflicts. Seeding now goes through `startServer(env, initialData)`; drop `test/helpers/seed.js`.
2. Keep async scrypt. Every call site awaits: `src/bootstrap.js:26`, `src/routes/admin.js:61,121`, `src/routes/auth.js:38,54`. `test/helpers/server.js:39` may keep a sync variant (only if needed).
3. Recheck after each await (`98daf8f` rule): password login (account, passwordHash, tokensValidAfter, disabled, password method still on), Huawei login (`src/routes/auth.js:87`: method still on and user not disabled after the exchange), admin create/update.
4. Bench: rewrite `scripts/bench/*` to seed a database via `TEST_DATABASE_URL` / `DATABASE_URL`, not `db.json`. Add a manual workflow `.github/workflows/bench.yml` (`workflow_dispatch` only) that runs them against both databases and prints the numbers. Not part of `npm test` or the push CI.
5. Report before/after: health p50 while 16 logins run, logins/s, `GET /api/trips` p50 at 100k trips, write latency per request, per-dialect CI job time.

### C bug properties — p4, `feat/tw-bug-props`
1. Merge `origin/main` (after F lands).
2. Rewrite `test/props/helpers.js` for SQL: one database per world (`createDatabase`), seed with `seedDatabase`, `await db.init()`, `await db.flush()` instead of `saveNow`, `await db.close()` then `drop()` at the end. Port `admin-guard`, `session-invalidation`, `sso-rules`.
3. `bug-map.md` in this task: all 50 fix commits → property test name → fail-on-parent evidence (the property run in CI on a branch that reverts the fix, or a mutant when the old code is gone). Several commits may share one property.
4. Properties for the SQL-era fixes: dirty-swap concurrent writes (`2fd3a75`), delete-before-upsert (`2917a6a`), byte collation (`c1380f5`), lowercase account length (`f62a807`), lone surrogates, Huawei case-only ids (`991a052`), trip size cap (`afff836`), batch sizing (`55b64cb`, `629de8f`), insertion order (`cb99d9b`), fail-stop (`ad9c544`).

### D invariants — p5, `feat/tw-invariants`
1. Merge `origin/main`; commit `test/invariants/explore.js`.
2. `invariants.md` in this task: each invariant with source (spec line or code), method, bound, status.
3. Bounded exhaustive checks with `explore` against real modules on a per-run database: admin lockout guard (never zero usable login paths; includes changing the SSO issuer while password login is off), session invalidation (old tokens never revive after reset/disable/delete), initial admin (at most one auto-created; re-enabled only when no usable admin), settings round trip (secrets never in sanitized output).
4. Store invariants: after any op sequence and `flush`, memory equals `readAll()` (verify mode); restart preserves insertion order; a failed commit never returns 2xx.
5. Interleavings: deterministic tests that pause each `await` in `routes/auth.js`, `routes/oidc.js` and `db.flush()` and apply a conflicting op. TLA+ only if a CI job can run TLC without committing the jar; otherwise skip and record why.
6. Every counterexample: failing test + report to Claude. Do not fix product code outside your files; Claude assigns the fix.

### E slim — p2, `feat/tw-slim`
1. Merge `origin/main`; resolve `docs/deploy.md` and `docs/sso.md`.
2. Delete never-deployed compatibility code with evidence: `gatewaySub` / `ownerIds` / `findUserByOwnerId` (`src/db.js`, `src/routes/admin.js`), `test/auth-legacy-data.test.js`, the "升级说明" migration table in `docs/deploy.md`, old-field fill-ins in `db.js` `migrate()` that only exist for pre-SQL data.
3. Re-measure the inventory on the merged tree; update `slim-inventory.md` with before/after per area.
4. Feature removals (Huawei, demo mode, AI, share) stay listed with sizes only; the user decides.

## Ownership (to avoid conflicts)

| Line | Owns |
|---|---|
| F | `scripts/ci-test-files.js` |
| B | `src/passwords.js`, `src/bootstrap.js`, `src/routes/auth.js`, the hash call sites in `src/routes/admin.js`, `scripts/bench/*`, `.github/workflows/bench.yml`, `test/auth-async*.test.js`, `test/login-race.test.js` |
| C | `test/props/*`, `bug-map.md` |
| D | `test/invariants/*`, `invariants.md` |
| E | `web/*`, `src/catalog.js`, `docs/*`, `test/auth-legacy-data.test.js`, gateway code in `src/db.js` and `src/routes/admin.js`, `slim-inventory.md` |

Both B and E touch `src/routes/admin.js` (B: hash lines 61/121; E: gateway helpers). Claude resolves that at integration.

## Integration (Claude)

Superseded 2026-12-08 by the AGENTS.md section "给 Pi 派任务": every line opens its own PR to `main`. A fresh pi session reviews each PR (whole repo + diff, bugs only, file:line). Claude merges once the findings are fixed and CI is green. Merge order: F → B → E → C → D; a later line merges `main` before it is merged.

## Additions 2026-12-08

- **E** also removes the status clutter the user named: "运行正常"-style status text, the connection chip/dot "已连接服务 · 本地 JWT" / "已连接服务", the "认证模式 本地 JWT" row and connection toasts. Errors that ask the user to act stay.
- **Playwright** harness (top-level `e2e/`, `playwright.config.js`, the e2e job in `ci.yml`, devDependencies) belongs to line G (`12-08-tw-plan-chat`) and lands first as its own PR `feat/tw-e2e`. E adds e2e specs for the pages it touched after that lands.
- Counterexample tests from C/D are committed as `node:test` `{ todo }` tests so CI stays green; Claude assigns the fix, and the fix PR turns them into normal tests.
- **D paused** (user, 2026-12-08: four pi only, chat feature first). `feat/tw-invariants` stays at `e7cec16` (CI green). p5 now runs line G. D resumes on the first pi that frees up; its dispatch text is kept in the handoff script.
- **E scope added** (Claude, 2026-12-08, on E's request): `test/migration.test.js` (rewrite to the SQL init/seed/restart contract, no compat code back), the old upgrade table in `README.md`, the gateway/404 compatibility text in `.trellis/spec/backend/` and `.trellis/spec/frontend/`, new `test/web-slim.test.js`, and `e2e/slim.spec.js` once the harness lands. Admin badges that are the only way to see whether a setting is on move that state into the form control itself.
