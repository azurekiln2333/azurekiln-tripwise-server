# Implement: four targets

> 2026-12-08: main moved to SQL storage. `rebase-sql.md` overrides the steps below where they conflict (line A dropped, line F added, no local tests, new owners). The checkboxes here track the original plan only.

## Steps

- [ ] 1. Claude: commit `test/helpers/prop.js` + `test/prop.test.js` on `feat/tw-invariants`; create the 5 branches/worktrees; dispatch p2–p5.
- [ ] 2. A (p2): corruption-safe load + tests; Windows rename retry; append log + compaction + replay + tests; indexes; equivalence property; before/after numbers.
- [ ] 3. B (p3): async scrypt + call sites; `scripts/bench/` + `npm run bench`; suite and CI timing; root cause of the intermittent failure if A has not found it; before/after numbers.
- [ ] 4. C (p4): `bug-map.md` for all 29 fix commits; properties under `test/props/`; fail-on-parent evidence per row.
- [ ] 5. E (p5): `slim-inventory.md`; evidence-backed deletions; catalog dedupe; feature-removal options with sizes.
- [ ] 6. D (Claude): `invariants.md`; bounded exhaustive checks; interleaving tests; TLA+ model + TLC run.
- [ ] 7. Claude: integrate on `feat/tw-four-targets`, npm test ×3, PR, CI, merge, cleanup, report numbers.

## Rules

- Each line: small verified commits, Conventional Commits, no attribution trailers, `npm test` green before each commit.
- Only edit owned files (design §1). Report cross-line issues instead of fixing them.
- Every claim in a report needs a number or a test name.
- No new npm dependencies.
- Do not change password-hash parameters, token formats or the `db.json` schema in a way the current code cannot read back.
- Report format: `DONE <line>: <commits>` / `tests: <pass>/<total>, smoke <x>/120` / `numbers: …` / `notes: …`, or `BLOCKED <line>: <reason>`.

## Validation

- `npm test` (unit + smoke) three consecutive passes.
- `node scripts/bench/bench-scale.js . 5000 100000 300` and `node scripts/bench/probe.js .` before/after.
- PR CI and main CI green (`test`, `docker-smoke`, `image`).

## E continuation checkpoint — 2026-12-08

Authoritative scope is `rebase-sql.md`, including Claude's added migration-test,
README/spec and UI-test ownership. Work only in
`E:/MyNewProjects/Temp/azurekiln-tripwise-server-wt-tw-slim-20261206`, branch
`feat/tw-slim`; do not merge/push main or edit G's AI/chat functions or demo routes.
No local tests/builds. Whole-file reading before changes is mandatory; when the
read tool hits its 50 KB cap, continue with >=2000-line requests to the end.

- [x] Read all `web/` JS/CSS/HTML and stock credit metadata, all `src/` (including
  SQL schema and both adapters), every `test/` file/helper, `docs/`, `.trellis/spec/`,
  all files in this task, shared/SQL designs and CI/test scripts. No images,
  dependencies, lockfiles or generated code were read.
- [x] Inspect worktree status/diff/history. No tracked WIP; preserve earlier valid
  catalog/CSS/compatibility deletions. Untracked `.bench-scratch/` contains only
  old analysis scripts; remove from the worktree before final delivery.
- [x] Merge main through `d4b90ac` (`e445da9`, `34724f8`). Existing SQL-user
  compatibility deletion is `184b49a`; all aliases/old test remain deleted.
- [x] `1a9778a` **test-only**: current SQL init/seed/restart/cascade contract in
  `test/migration.test.js`, plus `test/web-slim.test.js`. CI **47910537792 failed**
  on both dialects solely on the new status tests; migration test passes both.
- [x] `caea9bf`: remove passive connection/login/menu/header states, token display
  and introspection-only request, success/switch toasts; admin healthy auth rows,
  configuration/effect/progress badges removed. Form checks, missing-credential
  guidance, active test results, operation feedback, filters and errors kept.
  CI **47911734572 success** (PostgreSQL/MySQL/docker-smoke).
- [x] `77ac36e`: README upgrade table deleted, authorized backend/frontend specs
  and docs aligned. CI **47913196883 success**.
- [x] Required grep: `git grep -n -E 'gatewaySub|ownerIds|findUserByOwnerId|auth-legacy-data'
  -- src web test docs README.md .trellis/spec/backend .trellis/spec/frontend`
  has zero hits (exit 1). `git grep -n -E '已连接服务|本地 JWT|运行正常' -- web`
  also has zero hits. `git ls-files test/auth-legacy-data.test.js` is empty.
  `migrate()` contains no `data.users`; live settings defaults/seeding stay.
- [x] Prepare **uncommitted** `e2e/slim.spec.js` against
  `origin/feat/tw-e2e@4c3cfb4`: 3 cases x 4 projects (390/1280, light/dark), remote
  and demo login/home/create/list/detail/AI/admin/settings + offline retry/demo.
  Wait for PR #16 to merge main before committing/pushing it. Claude explicitly
  approved preparing this file while the harness reviews run.
- [ ] Merge main after F #15 and Playwright #16 land; read all incoming source,
  tests, docs/contracts before changing any dependent code.
- [ ] Push Playwright spec and use CI, not a local browser. Preserve the shared
  harness (`e2e/account.js`, `ai-stub.js`, `server.js`, `smoke.spec.js`,
  `playwright.config.js`), CI and package files. Fix only E-owned issues.
- [ ] Re-measure `slim-inventory.md` with final git blobs; compare against current
  main to exclude F/B/G additions from deletion claims. Current pre-harness
  `d4b90ac` -> `77ac36e`: src 5207->5080, web JS 6036->5997, CSS 1124->1084,
  HTML 136->136, tests 6530->6667, scripts 1085 unchanged, docs 682->643.
  Source-area total 20800->20692 (-108); runtime 12503->12297 (-206).
  README separately 308->270 (-38). Tests grew +137, including shared +30.
- [ ] Remove old untracked analysis scripts without deleting unrelated files;
  no data/logs/test artifacts or drafts left. Recheck whitespace and ownership.
- [ ] Open PR to main once all acceptance gates pass; fresh Pi session review
  (whole repository + diff, bugs only file:line) is coordinated by Claude.
  Do not archive the parent multi-line task or clean up other branches/worktrees.

Key contracts: settings live in SQL and all mutations mark dirty; response after
transaction, fail-stop on exhausted writes; exact-id ownership; createUser sets
all live user fields; startup seeds settings/catalog once. Browser auth/refresh
uses session+connection+login generations; never restore 404 default methods,
old gateway aliases or migration backfills. G owns AI renderer/action/demo blocks;
compared these blocks before/after `caea9bf`: unchanged. Their remaining AI-specific
model status/dot has been reported to G rather than edited by E.

