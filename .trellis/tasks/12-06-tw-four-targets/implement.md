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
  spec. Cleanup/docs commit **`00ae738`**, push CI **47979301333 completed
  success** (PostgreSQL, MySQL, Playwright and docker-smoke).
- [ ] PR #16 is STILL OPEN at `539ba825` (green **47971174151/47971180966**), not
  merged. This branch currently carries only its older `4c3cfb4` foundation via
  `ba83397`. Codex in `wA8:p9` now owns coordination/review/main merge;
  after #16/main CI is green the coordinator will explicitly redispatch E to
  fetch/merge main and read the incoming fixture cleanup/tests/publication-gate
  fixes. Do not edit G-owned harness/config/workflow/package files, cherry-pick
  them as E work, or merge/push main. `a3bf99d` is handoff docs only: no merge or
  CI cycle just for that commit. Do not message the closed Claude pane.
- [x] Resolve the mobile click issue and get all browser cases green;
  `00ae738` keeps the ordinary click and stricter configured-width assertions.
- [x] Re-measure `slim-inventory.md` and PR description at `00ae738` against
  `origin/main@9a8044c`: src 5207->5080, Web JS 6036->5997, CSS 1124->1084,
  HTML 136 unchanged, tests 6530->6667, scripts 1106 unchanged, docs 682->643.
  Source total 20821->20713 (-108); runtime 12503->12297 (-206).
  README 308->270 separately. Browser E spec +157 and shared G harness +135
  are transparently separate: all source+README+browser 21129->21275 (+146),
  excluding only G shared +135 and prop-test +30 gives E net -19. No -50% claim.
- [ ] Recount after the coordinator later redispatches E to merge approved main.
- [x] Old untracked analysis scripts are already absent at session handoff;
  status/diff/grep and file listing show no data/logs/test artifacts or drafts.
- [x] Update the authorized frontend spec with the proven guards. Open **PR #20**:
  https://github.com/azurekiln2333/azurekiln-tripwise-server/pull/20 . The body
  contains the complete red/green/cancelled evidence table, grep commands with
  zero results, retained actionable feedback and final inventory. Shared harness
  additions are attributed to G, not claimed as E-owned work.
- [ ] Final PR CI on the delivery-record commit must finish success before the
  `READY-ROTATE tw-slim` reply; use `gh run list` / `gh run view` / `gh run watch`
  and report the actual head/run. PR run **47979995573** belongs to `00ae738`;
  the checkpoint push creates a newer run/head, so do not misattribute it.
- [ ] After #16/main green: coordinator explicitly redispatches E to merge main,
  recount inventory, rerun CI and undergo an independent fresh Pi whole-repository
  + diff bugs-only review. PR #20 is **not integration-complete** yet. Do not
  archive the multi-line parent task or clean up other branches/worktrees.

### Rotation handoff to `wA8:p9`

- E implementation is delivered to PR #20, with push CI **47979301333 success**
  at `00ae738`, following full product green **47978030165** at `9a636a5`.
- Known unresolved product failures in E: **none at this checkpoint**. Integration
  gates still open: #16 reviewed/main green -> explicit main merge/recount/rerun
  -> E independent review. Preserve the mobile fixes and all red evidence above.
- Only this line's worktree/branch were changed; no local tests/builds, no data/logs/
  drafts remain, no AI/chat blocks changed. No #19 or main edits are authorized.
- User requests a `/new` only after the final PR CI check. Do not invoke `/new`
  proactively. Next assignment will be independent **read-only review of #19**;
  wait for its full dispatch rather than reading or modifying that PR now.
- Before yielding: commit/push this delivery record, verify clean worktree and
  success on the final PR head, send `READY-ROTATE tw-slim: <head> <run> <clean>`.
  Codex will redispatch E integration later; do not forget the open gates.

Key contracts: settings live in SQL and all mutations mark dirty; response after
transaction, fail-stop on exhausted writes; exact-id ownership; createUser sets
all live user fields; startup seeds settings/catalog once. Browser auth/refresh
uses session+connection+login generations; never restore 404 default methods,
old gateway aliases or migration backfills. G owns AI renderer/action/demo blocks;
compared these blocks before/after `caea9bf`: unchanged. Their remaining AI-specific
model status/dot has been reported to G rather than edited by E.
