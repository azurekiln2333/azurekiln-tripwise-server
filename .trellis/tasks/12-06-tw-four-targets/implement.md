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
- [x] Commit `e2e/slim.spec.js` with an intentional reversal of `caea9bf` in
  `92aab0e`: CI **47917679139 red**, all 12 status-clutter cases reject the mutant.
  `e147042` restores the lean UI with the spec unchanged: **47919086482** passes
  both SQL dialects, docker-smoke and 12/16 browser cases; four mobile core flows
  fail because account-dialog content intercepts the footer click.
- [x] `32c5031` adds a short-viewport scroll/real-click regression first:
  **47972871111 red**, 14/20 browser cases pass and six mobile cases fail;
  both database jobs and docker-smoke pass. No force click or disabled test.
- [x] `a0a8409` makes dialog head/foot non-shrinking and body flexible with
  `min-height: 0`; CI **47973970347 still red** at the same mobile clicks.
  This is only a partial fix, NOT a green proof. Layout rectangles and scrolling
  assertions pass, but the actual mobile hit target is wrong. Investigate the
  viewport/scroll hit test before claiming the flex change solves the problem.
- [x] Merge F `origin/main@9a8044c` as `9183ee7`; its recursive test collector and
  timing table are read and retained unchanged. Run **47974845480** has green
  database/docker jobs but was cancelled by the next push; do not call it green.
- [x] `ee1e3f1`: CI **47975444725 red** confirms the rectangle-center DOM hit test
  succeeds but Playwright's real click still fails. Browser evidence shows a
  390px project with `innerWidth=461` and `visualViewport.offsetTop=66`.
- [x] `6af255e`: compare `scrollWidth` to `page.viewportSize().width`, not
  `innerWidth`. CI **47976617970 red** exposes homepage `.row-item/.row-link`
  overflow to 461px (demo) / 476px (remote); previous self-comparison hid it.
- [x] `fdb1732` adds the flex item's `min-width: 0` (insufficient alone,
  **47977250875 red**); `9a636a5` also bounds `.row-list` with
  `grid-template-columns: minmax(0, 1fr)`. CI **47978030165 green**: **20/20**
  browsers, **38/38** test files and **120/120** smoke assertions per SQL dialect,
  docker-smoke success. This proves the real mobile clicks and short dialog
  body scrolling without force clicks; no G AI/chat code changed.
- [x] Remove temporary DOM/viewport diagnostic dump, retain strict configured
  width, header/body/footer separation, scroll and normal click regressions.
  Record both flex-dialog and intrinsic-grid gotchas in the authorized frontend
  spec; final CI pending on this cleanup/documentation commit.
- [ ] PR #16 is STILL OPEN at `539ba825` (green **47971174151/47971180966**), not
  merged. This branch currently carries only its older `4c3cfb4` foundation via
  `ba83397`. Claude owns review/main merge; after #16 lands, fetch/merge main and
  read the incoming fixture cleanup/tests/publication-gate fixes. Do not edit
  G-owned harness/config/workflow/package files, cherry-pick them as E work, or
  merge main yourself. E progress was posted to #16 comment 7503887399.
- [x] Resolve the mobile click issue and get all browser cases green; final
  cleanup/PR CI still required.
- [ ] Re-measure `slim-inventory.md` after the final merge. At `9183ee7`, vs
  `origin/main@9a8044c`: src 5207->5080, Web JS 6036->5997, CSS 1124->1084,
  HTML 136 unchanged, tests 6530->6667, scripts 1106 unchanged, docs 682->643.
  Source total 20821->20713 (-108); runtime 12503->12297 (-206).
  README 308->270 separately. Shared prop test adds 30, not E-authored.
  Browser spec at `32c5031` is 151 lines, tracked separately from that denominator.
- [x] Old untracked analysis scripts are already absent at session handoff;
  status/diff/grep and file listing show no data/logs/test artifacts or drafts.
- [ ] Update spec with the proven root cause/guard, open E PR with complete
  red/green and grep/count evidence only after acceptance is green; Claude
  coordinates a fresh Pi whole-repository + diff review. Do not archive the
  multi-line parent task or clean up other branches/worktrees.

Key contracts: settings live in SQL and all mutations mark dirty; response after
transaction, fail-stop on exhausted writes; exact-id ownership; createUser sets
all live user fields; startup seeds settings/catalog once. Browser auth/refresh
uses session+connection+login generations; never restore 404 default methods,
old gateway aliases or migration backfills. G owns AI renderer/action/demo blocks;
compared these blocks before/after `caea9bf`: unchanged. Their remaining AI-specific
model status/dot has been reported to G rather than edited by E.
