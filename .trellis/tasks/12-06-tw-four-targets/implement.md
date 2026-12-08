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
- [x] Formal #16 gate is now satisfied (2026-12-08): Codex independently reviewed
  `539ba825`, merged it as main `6ab756e`, and verified CI `47985770666`.
  Main's later docs/journal head `3f8bb7c` also passed `47987778976` before E
  merged it as `5eab8f7`. This supersedes the original #16-open checkpoint;
  older `4c3cfb4`/`ba83397` history is retained, not cherry-picked or rewritten.
  The shared cleanup/tests/publication-gate files are identical to main; E does
  not author changes to G harness/config/workflow/package behavior or merge main.
- [x] Resolve the mobile click issue and get all browser cases green;
  `00ae738` keeps the ordinary click and stricter configured-width assertions.
- [x] Re-measure `slim-inventory.md` and PR description at `00ae738` against
  `origin/main@9a8044c`: src 5207->5080, Web JS 6036->5997, CSS 1124->1084,
  HTML 136 unchanged, tests 6530->6667, scripts 1106 unchanged, docs 682->643.
  Source total 20821->20713 (-108); runtime 12503->12297 (-206).
  README 308->270 separately. Browser E spec +157 and shared G harness +135
  are transparently separate: all source+README+browser 21129->21275 (+146),
  excluding only G shared +135 and prop-test +30 gives E net -19. No -50% claim.
- [x] Recount after the explicit integration redispatch: `3f8bb7c` -> `5eab8f7`
  source areas **20840 -> 20732 (-108)**; runtime **12503 -> 12297 (-206)**;
  source+README+all browsers **21319 -> 21330 (+11)**. Shared property test +30
  is not E work; subtracting only that leaves E **-19 net**. Formal #16 adds
  +19 test and +36 browser lines to the old E tree; no -50% claim.
- [x] Old untracked analysis scripts are already absent at session handoff;
  status/diff/grep and file listing show no data/logs/test artifacts or drafts.
- [x] Update the authorized frontend spec with the proven guards. Open **PR #20**:
  https://github.com/azurekiln2333/azurekiln-tripwise-server/pull/20 . The body
  contains the complete red/green/cancelled evidence table, grep commands with
  zero results, retained actionable feedback and final inventory. Shared harness
  additions are attributed to G, not claimed as E-owned work.
- [x] Original delivery-record head `6a3a5115e6adf8fc11c84677e75bf8f2f4237d9f`
  finished success: push **47980322125**, PR **47980330092**, checked with `gh`.
  These close the former rotation-record gate; they do not validate integration
  `5eab8f7` or a later record head. Current CI evidence is listed below.
- [x] Explicit redispatch after #16/main green: merge approved main, read the full
  incoming diff, recount and rerun CI on `5eab8f7`. Push **47989209982** and PR
  **47989217027** are completed success; databases **39/39 files + 120/120 smoke**
  each, Chromium **24/24**, cleanup verifier success, docker-smoke success.
- [ ] Independent fresh Pi whole-repository + final PR diff bugs-only review is
  still required and scheduled by Codex. This implementation session gives no
  review approval. Parent task/other branches/worktrees stay untouched.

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

## E formal-base integration — 2026-12-08

Session `01a253e1-e54a-72df-94f6-073f7e94d7a0`, coordinator `wA8:p9`.
Only write worktree: `E:/MyNewProjects/Temp/azurekiln-tripwise-server-wt-tw-slim-20261206`;
branch `feat/tw-slim`, existing PR #20. No new task and no other assignment.

### Boundary and preparation

- [x] Verify environment `PI_PROVIDER=newapi`, `PI_MODEL=gpt-6.1-sol`,
  `PI_REASONING_LEVEL=max`; retain ultra-long context.
- [x] Read every backend/frontend source file, inline interface/record types,
  both SQL adapters/schema, all current tests/helpers/E2E, CI/deployment scripts,
  public docs, task requirements/design/execute artifacts and applicable specs.
  Long Web files were continued to EOF after each read-tool truncation; no
  dependencies, lockfile contents, generated code or images were read.
- [x] Read PR #20's full description and inherited red/green evidence; read
  incoming main diff excluding lock/generated metadata. `trellis-before-dev`
  and shared guides loaded. Restore only this session's existing task pointer.
- [x] Pre-merge `git status --porcelain` empty; fetch main; verify exact main
  `3f8bb7c68bd558d72f5e1ec867bae755d417c111` run **47987778976** completed success:
  PostgreSQL, MySQL, Chromium, docker-smoke, image; release conditionally skipped.

### Integration and static validation

- [x] `git merge --no-ff --no-commit origin/main` has **zero conflicts**. Commit
  **`5eab8f7e323be6fbbebd5efe95ca52748859f68c`**
  `chore(merge): merge origin/main into feat/tw-slim`, then push this branch only.
  Parents are original E `6a3a511` and approved main `3f8bb7c`.
- [x] Staged diff contains only incoming base code/spec/coordination records.
  `git diff 6a3a511 5eab8f7 -- src web docs README.md e2e/slim.spec.js` is empty.
  Official #16 `539ba825` and approved main `3f8bb7c` are both ancestors.
- [x] Shared workflow, Playwright config/package files, all six G harness/test/
  verifier files, workflow regression and F collector have identical Git blob
  ids to main. Keep SIGTERM/10000ms graceful teardown, real DB/temp/listener
  cleanup verification with `if: always()`, and `image.needs: [docker-smoke, e2e]`.
- [x] Re-run static Git/grep checks: no compatibility aliases/old test, no named
  passive UI clutter or old upgrade table; `migrate()` has **0** `data.users`
  references, **5** live constructor call sites retained. No conflict markers,
  whitespace errors, forced browser clicks or skipped/only/fixme/fail browser
  specs. Four G AI blocks' SHA-256 hashes match main; backend AI blob unchanged.
- [x] Recount tracked Git blobs with LF-safe physical lines and the shared-index
  repeated-window scan. Full current/historical denominators and per-feature
  sizes are in `slim-inventory.md`; runtime and E spec unchanged across merge.
- [x] Spec-sync judgment: this continuation changes no API/schema/product/infra
  contract. Incoming backend deployment/browser quality specs already document
  the exact retained cleanup and publication gates; E's earlier mobile guards
  stay intact. No additional spec or product edit is warranted.

### CI and delivery

- [x] Merge head `5eab8f7`: push **47989209982**, PR **47989217027**, both
  **completed success**, confirmed with `gh run watch` and commit-scoped listing.
  Each database: **39/39 test files + 120/120 smoke**. Chromium **24/24** across
  390/1280 light/dark, including **16 E** cases + **8 shared** cases; fixture
  cleanup passed. Docker smoke: **8/8 Compose scenarios**, both real database
  runtimes, restart persistence, instance lock, payload/non-root checks pass.
  Feature-branch image/release are skipped by design, not claimed as executed.
- [x] Update only E inventory and this execution record; append a session journal.
  Preserve the old PR description per dispatch, and do not post PR comments.
  The documents here supersede its old #16-open/inventory checkpoint.
- Record-head delivery protocol: commit/push these records as a separate small
  step; wait for **both push and PR runs of that exact head** with `gh`. Report
  full SHA/run IDs, measured counts and clean status to `wA8:p9` using
  `DONE tw-slim-integration`. Do not reuse merge-head CI for that newer head;
  its exact SHA/run are supplied in the final coordinator handoff to avoid a
  self-referential documentation-commit loop.
- [ ] Coordinator's independent fresh Pi review of final #20 is next. Do not
  archive the parent, merge/push main, delete files or clean other worktrees.

No local tests, builds, dependency installation, packaging or browser execution.
No new UI/behavior optimization, product fix or G AI/chat modification. Known
integration product failures: none observed in the CI acceptance above; baseline
counterexamples in the coordinator's queue are not silently fixed or claimed as
resolved. No deletion percentage beyond the measured inventory is asserted.
