# Implement: four targets

## Rejected trip deletion repair — 2026-12-09, PR #27

- [x] Start `fix/tw-owner-delete` from approved E-containing main
  `d2abc45ba05882d8d27ef216718e02aaae37cffb`; exact main CI `48195608856`
  completed success. Keep this repair in its own Temp worktree.
- [x] Confirm CE-DELETE-OWNER at the mutation boundary: the old helper returned
  `false` for a wrong owner but still queued SQL deletion and discarded any
  pending upsert. The route guard did not make the storage helper correct.
- [x] Commit tests only as `e12e2557dd18f2fecf9a193d03388d28a6f53300`.
  Push `48199420253` and PR `48199430083` failed on both databases only in
  `test/store-owner-delete.test.js`: committed-row loss with verification off,
  verifier mismatch with verification on, and pending insert/update loss.
  The valid/missing/repeated/transferred-owner control passed; Chromium 28
  and actual cleanup passed, while Docker was skipped behind database failure.
- [x] Commit the minimal production guard as
  `257c60db0698d8efcaa09879cc8897d6808fadd7`: return `false` before `markDelete`
  if no owned trip was removed, otherwise enqueue and return `true`. Only
  `src/db.js` changed; all five test registrations remain unchanged.
- [x] Exact push `48199930266` and PR `48199941713` completed success. Each
  database passed 45 test files and smoke 120/120, including the real SQL
  flush/restart cases. Chromium passed 28/28 with independent fixture cleanup.
  Docker passed Compose 8/8, both SQL runtimes, restart persistence and lock.
  Feature image/release jobs were conditionally skipped.
- [x] Record the helper contract in the backend index and this owner's journal.
  Raw red/green evidence remains in the external `owner-delete/` handoff.
- [ ] Verify this documentation commit's exact push and PR CI. Report its SHA
  and runs externally without another self-referential evidence commit.
- [ ] Integrate approved D, turn CE-DELETE-OWNER into a normal passing invariant,
  verify final dual CI and obtain a fresh full-repository independent Pi review
  before main merge. This implementation record does not approve the PR.

Scope remains storage rejection semantics, its regressions and relevant records.
No route, shared fixture, CI, frontend or dependency changes. No local application
tests/builds/installations or benchmark runs; no PR text/comments changed.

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

## SSO token-exchange diagnostics — 2026-12-08

专项授权覆盖本文件中的旧本机测试指令：只在 GitHub Actions 验证；本 owner 不接续 D、不向 main 合并或推送、不修改任务 pointer。分支 `fix/tw-sso-diagnostics`；唯一可写 worktree `E:/MyNewProjects/Temp/azurekiln-tripwise-server-wt-tw-sso-diagnostics-20261208`，基线 `3f8bb7c68bd558d72f5e1ec867bae755d417c111`。2026-12-09 CST 协调者补充授权：精确修复 push 全绿后，只能普通 merge 精确 main `ef199466720b06330c765e146b32615ee67c3ab0` 入本 fix，保留两侧历史；不合更晚 main，不手改共享产品/测试。

- [x] 新会话 `01a2562d-4298-7054-aa05-18fffdb056f3` 独立健康审计零模型错误；确认 `newapi/gpt-6.1-sol` / thinking `max`，不继承旧读信用，保留已有两处测试 WIP、从未 reset。
- [x] 完整读取本分支前后端、API/JS 类型契约、SQL schema、scripts/tests/e2e、前后端规范、父任务与相关归档。外部 manifest/coverage 记录 191 文件、27372 行，长文件分段续读；未读依赖、生成代码、lock 正文或图片。证据目录限定 `E:/MyNewProjects/Temp/azurekiln-tripwise-server-handoff-20261208/sso-diagnostics/`。
- [x] 静态 `trellis-check`：仅改 OIDC 客户端/路由测试与 opt-in mock token 错误响应夹具；原成功流程和 TTL gate 默认路径不变。补齐继承 WIP 中被替换掉的原测试声明，保留其余内容。红阶段不导入未实现的新导出，所有新断言通过现有 `exchangeCode` 或真实 callback 执行。
- [x] 推送 tests-only `6794dc87eb7199bd00dc0d0d8543e988641c04b5` 并独立核实红 CI `48095524843`：本会话通过 `gh run view --log-failed` 读取两库原始日志，`oidc-client.test.js:167` 为实际 `undefined` / 期望 `401`；`oidc.test.js:186` 实际日志 `provider_error`，期望分别为 `http_status=401 oauth_error=invalid_client`、`http_status=400 oauth_error=invalid_grant`。其余 36 个测试文件通过，无缺函数/import/语法假红；Chromium 成功、Docker 因测试依赖跳过。不重建红提交。
- [x] 最小实现：`src/oidc.js` 只保留经整数范围校验的 HTTP 状态与六项 OAuth token 错误 allowlist；未知/非字符串/嵌套/换行/超长为 `unknown_error`，坏 JSON/超限为 `invalid_response`。`src/routes/oidc.js` token catch 只输出这两个安全字段，不输出 reason/message/cause 或任意提供方内容；回调仍 302 `auth_error=token_exchange_failed`。
- [x] 补充元数据投影边界测试（状态类型/上下界、六项标准码与两项本地分类、伪造 message/cause 及禁止读取的 getter）；`platform-auth-admin.md` 捕获签名/有限分类/日志/不变回调合同。静态 `trellis-check` 和 `git diff --check` 通过，未跑本机测试/构建/安装/打包。
- [x] 最小修复已提交推送为 `ffc1f73b4c937eeda86d85c0bd9a2633e789b9c0`；本会话独立通过 `gh` 核实精确 push `48123975925` completed success，PostgreSQL、MySQL、Chromium 与 Docker 全绿，image/release 按分支条件 skip。
- [x] 新 owner `01a256d2-6b40-7054-aa05-191ef53aaa31` 完成本轮完整当前树读取：215 个去重 manifest 文本文件、全部 `src/web/test/scripts/e2e`、SQL schema、API/类型/部署契约、所有前后端规范及 10 组相关归档；长文件分段续读，无读取缺口。再完整读取授权 incoming `3f8bb7c→ef19946` 的 92 文件 / 4198 行 patch。实际路径/范围和独立健康审计保存在外部 `reading-manifest-*`、`reading-coverage-*`、`health-*`；不继承旧读信用、不读依赖/lock 正文/生成代码/图片/无关 journal。
- [x] 核实授权 main CI `48117255452` 的精确 SHA 为 `ef19946` 且 completed success（两库、Chromium、Docker、image 绿；release 条件 skip）。普通 no-ff 合入本 fix，仅父 `implement.md` 文本冲突，完整保留本 SSO 与 incoming B 记录；产品/共用测试保持自动合并结果，B async auth、harness cleanup、image gate 全部保留。
- [ ] 开 PR 并核实集成后精确最终 push + PR 的两库/Chromium/Docker；外部最终 receipt 记录准确 head/run，工作树须干净已推。交 Codex 派另一个新 Pi 会话全仓 bugs-only 独立审查，审查与修复全绿后才由 Codex 合 main；实现 owner 不作独立审查批准。

本次 owner `01a256b5-89f3-7054-aa05-191d21fc3418` 独立读取 174 个 manifest 文件 / 27300 行，以及图片 credits 元数据与专项证据；完整范围包括 AGENTS、两份 JSONL 的全部引用、父 PRD/design/implement/rebase、前后端/SQL schema/全部 test/scripts/e2e/部署契约与 10 组相关归档 PRD/design/implement。没有继承旧读信用，没有重读完整源码，没有读取依赖、生成代码、lock 正文、图片或无关 journal。外部 `reading-manifest-*` / `reading-coverage-*` 记录路径与实际调用范围；修改后健康审计继续单独执行，任何模型错误立即 ROTATE。

回滚点：最小修复为单独 commit，可在分支上 revert；本 owner 不回滚继承 WIP 或其它 agent 改动。所有证据使用准确 SHA/run，不把未执行的本机测试或中断会话计为通过。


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
## B speed progress (2026-12-08, `feat/tw-speed`)

Worktree: `E:/MyNewProjects/Temp/azurekiln-tripwise-server-wt-tw-speed-20261206`.

- [x] Read all `src/`, `web/` source (excluding images), `test/`, `docs/`, `.trellis/spec/`, and every file in this task before editing. Read schema/migration and the fix history. No local test/build/benchmark was run; no runtime data or scratch output remains in the worktree.
- [x] Inspect previous session state: clean at `48ef06c`; retain the correct async hash call sites, SQL fixture migration, SQL benchmark scripts, and F's recursive test runner merge.
- [x] Merge `origin/main` through `a9cc593` (`2ca0a75`). SQL seeding uses independent databases; `test/helpers/seed.js` is absent.
- [x] Async scrypt preserves N=16384, 16-byte salt, 32-byte key, and `scrypt$<saltHex>$<hashHex>`. Every production caller awaits; `src/` contains no `scryptSync`.
- [x] Deterministic gates cover login account/password/session/disabled/deletion/method changes; registration method/duplicate changes; Huawei switch/disabled changes; admin actor/target/uniqueness/lockout changes; concurrent bootstrap. API response shapes are unchanged.
- [x] Additional actual bug: logout revokes only a bearer jti, not `tokensValidAfter`. Admin create/update must synchronously recheck bearer expiry/revocation after hashing, along with actor identity/admin/session. Re-awaiting `authenticate` would reopen the final check/write window. Tests-only `2927e7f` fails on both databases in **47909311191** (four unit cases and two HTTP cases: 201/200 instead of 403). Fix `630d3ce`; expiry fixture correction `96d0bb8`; green **47911278937** (41 files, smoke 120/120 on both databases, docker-smoke success).
- [x] Benchmark report validation: tests-only `1c1d6a3` fails on both databases in **47912325366**; fix `e94fd2c` rejects missing metrics, mismatched workload dimensions, mixed revisions/repetitions, and non-positive measurements. Green **47913391547** on postgres/mysql/docker-smoke.
- [x] SQL measurement tooling: `scripts/bench/run.js` runs 16-worker login/health probes, 100k-trip owner reads and commit-inclusive write latency; `summary.js` compares identical scripts on SQL baseline `36c7a69` and candidate, median across repeats. `bench.yml` has only `workflow_dispatch`; it is not part of push CI or `npm test`.
- [ ] Run the manual Bench workflow and record actual per-dialect before/after numbers. **Blocked by GitHub workflow registration**: `gh workflow run bench.yml --ref feat/tw-speed -f baseline_ref=36c7a69 -f repeats=3` and the dispatch REST endpoint return 404 because the workflow does not exist on the default branch. `gh workflow list --all` lists only CI. Main/bootstrap integration belongs to the main agent; do not edit `ci.yml`, default-branch settings, or main from this worktree to bypass it.
- [x] Open PR **#17** (`feat/tw-speed` → `main`); latest implementation green **47913391547**. Push/PR CI for the evidence commit: **47914785360** / **47914805234**.
- [ ] Fresh Pi review by the main agent (whole repository + PR diff, bugs only); fix findings and watch PR CI. Do not merge main here.

### Evidence / integration notes

- `47911278937` test-job wall times: postgres **99 s** (test+smoke step 75 s; per-file sum 73.0 s), mysql **121 s** (test+smoke step 81 s; per-file sum 79.0 s). This is a single CI observation, **not** a controlled speedup claim; regular-run queue/container differences are not product latency factors.
- Previous session already changed three test fixture awaits (`test/admin.test.js`, `test/app-settings.test.js`, `test/auth-legacy-data.test.js`) and `package.json`'s bench command. They are necessary consumers of the async password API and were retained, not reverted into broken Promise-valued fixture hashes. F's `scripts/ci-test-files.js` / property helper commits are inherited branch dependencies, not new ownership expansion in this session.
- Spec-update judgment: the auth spec needs the post-hash bearer/session/actor check documented; `.trellis/spec/` belongs to E under current ownership, so the main agent should integrate that addition instead of B editing it independently. The executable contract lives in the gated tests and the code comment.
- No frontend files changed by B; existing page/API contracts remain unchanged. Browser acceptance still needs the G Playwright harness (PR #16), which has not landed on main at this checkpoint.
- Do not claim completion or 100x improvement without the manual measurement run. Do not treat the old fixture failure run `47902969203` (missing DATABASE_URL) as fail-before evidence for auth correctness.

## PR #17 coverage CLI repair checkpoint (2026-12-08, ROTATE)

- [x] Read the supplied `review17-ec4dfa9-report.txt`, the worktree `AGENTS.md`, task PRD/design/implement/rebase notes, workflow, before-dev/start skills, backend index/static contract, shared guide index, the affected CLI/helper/runner/workflow files. Model checked through `PI_*`: `newapi/gpt-6.1-sol`, reasoning `max`.
- [ ] **Required fresh-session full-repository read was NOT completed before edits.** This session prematurely added and pushed tests, contrary to the explicit rotation prompt and `AGENTS.md`. Stop implementation and ask coordinator `wA8:p9` to run `/new` and reassign with a complete read. Do not claim the previous review session's reading as this session's reading.
- [x] Merge latest confirmed-green main `3f8bb7c68bd558d72f5e1ec867bae755d417c111` (main CI **47987778976**, success) into `feat/tw-speed` with no conflicts: merge commit `191429b8be0e066cdbe24a04cb576d3663dbdb6a`. Production files, fixture cleanup and image `needs: [docker-smoke, e2e]` are unchanged by the merge.
- [x] Push real CLI tests `5be5b293047f1a5e0b900cc7717c61f5bc1f31f1` in new top-level `test/bench-coverage.test.js`. Both use actual spawned Node CLI, file-URL coverage and source files; default usage sets cwd to a temp fixture repo; explicit repo runs outside it; cleanup uses `makeTempDir/recycleTempDir`.
- [x] Initial push/PR CI **47989250526 / 47989257167** failed on both databases. Default usage throws `ERR_INVALID_ARG_TYPE` from `cov-merge.js:14 path.resolve(undefined)`. The initial fixture also started the unused function at offset 0, which the script excludes as top-level: explicit usage consequently failed its statistics assertion. This is test-authoring noise, not additional product scope.
- [x] Correct that fixture offset in tests-only `ed722690fc1f218a8d93cb018c042086de95139e` and push. Definitive red push/PR CI **47989601149 / 47989607164** completed failure: both database logs show only `coverage merge defaults repo to the CLI working directory` failing with the expected undefined path error; the explicit-repo case no longer fails. E2E/cleanup succeeds; Docker is skipped behind the failed database jobs. No local tests/builds/installs ran.
- [ ] **Uncommitted next-owner delta preserved:** `scripts/bench/slim/cov-merge.js` has only the requested `const [covDir, repo = '.'] = process.argv.slice(2);`; the test has pending `scriptId`, `isBlockCoverage`, `timestamp` metadata additions to make the fixture conform to the V8 report shape. Neither pending change has been validated green, committed or pushed. Do not silently reset them.
- [ ] After a fresh full read, inspect/correct the pending fixture (including real function range endpoints), keep product fix limited to the default value, commit/push, and wait for **both database / Chromium / docker-smoke** checks to succeed at the exact final head.
- [ ] Final implementation evidence + exact head/run goes to `herdr agent prompt wA8:p9`; coordinator schedules another fresh independent review. This stopped session is not that independent review and is not DONE.

Boundary: no main checkout/push, no PR comments, no baseline trips-date fix, no other product files edited. Current pushed HEAD is `ed722690fc1f218a8d93cb018c042086de95139e`; branch already contains formal main `3f8bb7c`. Preserve other agents' work. Documentation checkpoint is the only further write allowed in this stopped session.

## PR #17 scoped repair resume (2026-12-08, session `01a25437`)

- [x] Confirm `newapi/gpt-6.1-sol`, thinking `max`; retain all three inherited pending deltas. Read both supplied handoffs and the ROTATE checkpoint before other work.
- [x] Complete this session's required repository read **before its first write**: 207 files / 29,270 physical lines; all application sources, API/data contracts, SQL schema/adapters, scripts, tests/helpers/e2e, configuration, docs, all specs and three active/archived task contracts. Read the complete 30-file PR diff for `3f8bb7c...ed722690` (1,612 insertions / 31 deletions). Per-file inventory and continuation ranges: `coverage-cli-read-01a25437.md`. Required gaps: none. Old-session reading is not credited to this session.
- [x] Load `trellis-before-dev` after the full read and search all coverage CLI/range references. Boundary: only `scripts/bench/slim/cov-merge.js`, `test/bench-coverage.test.js`, this implementation log and this owner's evidence. No E/product/CI/harness edits or independent-review approval.
- [x] Reverify red evidence through `gh`: push **47989601149** and PR **47989607164**, both at `ed722690fc1f218a8d93cb018c042086de95139e`, are completed failure. PostgreSQL/MySQL fail only the default-repo CLI test with `ERR_INVALID_ARG_TYPE` at line 14; Chromium succeeds; Docker is skipped behind database failure.
- [x] Inspect pending fixture: keep `scriptId`, `isBlockCoverage`, `timestamp`; correct each function's exclusive end offset to immediately after its closing brace, excluding newlines/next functions. Existing default/explicit CLI cases now assert `unused@2`, one never-run line, two functions, four measured lines and zero truncated reports. No unrelated test added.
- [x] Commit/push only the fixture correction while the one-line production default remains unstaged: `9829f60ff711962c5f2e30b558e3c2e67858c048`. Push **48002479115** / PR **48002486813** both completed failure: PostgreSQL/MySQL logs name only the default-repo test and `ERR_INVALID_ARG_TYPE` at `cov-merge.js:14`; the explicit-repo test does not fail. Chromium **12 passed** and fixture cleanup success in each run; Docker skipped behind the expected database red. One read-only `gh` log fetch returned EOF; waited 60 seconds, then obtained the log without changing code or rerunning CI.
- [x] Commit/push only `repo = '.'`: `3803afb083b54452ee6660367a34958b7a01fd05` (`fix(bench): default coverage repo to the working directory`), one insertion / one deletion in the CLI only.
- [x] Verify code head `3803afb083b54452ee6660367a34958b7a01fd05`: push **48003459954** / PR **48003468173** completed success. PostgreSQL/MySQL each pass **44 test files + smoke 120/120**, including both real CLI cases; Chromium **12 passed** with fixture cleanup success; Docker smoke passes **8/8 Compose scenarios**, image allowlist/non-root entrypoint, PostgreSQL/MySQL runtime and restart persistence, and the instance lock. Image/release correctly skip on the feature branch.
- [x] Prepare the final documentation-only commit (this implementation log plus `coverage-cli-read-01a25437.md`); the coordinator handoff will attach its exact full SHA and push/PR runs after GitHub confirms all four jobs again. No further code edits are planned.
- [x] Send progress and red/green implementation evidence to coordinator `wA8:p9`; send the final documentary head/runs when verified. **A different fresh Pi session must independently review before integration; this implementation session does not approve review.**

Quality/spec judgment: the CLI already documents `[repo=.]`; this repair implements that existing contract rather than designing a new interface. Keep the executable signature/default and real-CLI regression together; no spec or cross-layer/product changes are needed or authorized. All test/build/install/benchmark/package execution remains CI-only. No reset, checkout overwrite, main merge/push or PR comment.

## PR #26 authentication counterexample repairs (2026-12-09)

Coordinator preparation uses `fix/tw-auth-invariants` from exact green main `ef199466720b06330c765e146b32615ee67c3ab0` (CI **48117255452**). Main integration still waits for E/C/D and a fresh independent review. This implementation record is not review approval.

- [x] Issuer lockout tests-only `d50dd0fcd11128d6605db0d370701064a1932afc`: ten real HTTP/SQL/restart tests, with eight intended unsafe-transition failures in push **48190533740** / PR **48190605617** on both databases. Existing fixture assertions retained; required issuer metadata added.
- [x] Minimal shared issuer predicate and proposed-configuration guard `99646b18dad01bb41daed47fc69e56974753a71e`. Its first CI (**48191557682 / 48191564918**) exposed a missing issuer in the existing login-race fixture; the ten new tests passed. Fixture-only `c7d0f87068f04885760403475736ddcf8b6be696` corrected that setup, with exact push **48192277087** / PR **48192288542** fully green. The intermediate fixture failure is not product red evidence.
- [x] OIDC tests-only `2847cbac844896a8683d11b8b3e094c1be7a4eec`: 35 registrations covering four real awaited primitives, trust and policy changes, harmless edits, grant/account state and success controls. Push **48193206294** / PR **48193222023** fail only the new file on both databases, listing 26 intended failures. The runner truncates detailed failure stdout; all failing names and the emitted assertion trace were inspected, without claiming unprinted stacks.
- [x] Minimal route fix `45079bd71b3ab5e968187c55064ec78972404a21` binds transactions/grants to issuer/client/secret/callback and applies current callback policy. Exact push **48193990152** / PR **48193998820** completed success for PostgreSQL/MySQL/Chromium/docker-smoke; smoke **120/120** per database, Chromium **12/12** with actual fixture cleanup, Compose **8/8** and both Docker dialect runtime/restart/lock checks. Feature image/release skipped.
- [x] Record the executable issuer/current-policy contracts in the backend authentication spec and own journal. Evidence and raw CI logs are external under `auth-invariants/`. No local application tests/build/install/browser/benchmark run.
- [ ] Integrate approved prerequisites, activate the corresponding C/D issuer and callback counterexamples as ordinary tests, and verify exact final push plus PR CI.
- [ ] Obtain a different fresh Pi whole-repository/final-diff review, then coordinator merge/main CI and worktree recycling.

## Demo account rename and request cache repair — PR #24 (2026-12-09)

- [x] Reproduce the accepted baseline rename defect with the real management adapter: existing/user alias the same object, so comparing their accounts after Object.assign cannot detect rename.
- [x] Tests-only 3d0c156870651d1c58490b725139c226dad4b595: push48146106461 / PR48146292120 both fail the new access/refresh assertions and all four new browser scenarios. Twelve baseline browser scenarios and actual cleanup pass.
- [x] Minimal f7ffc1cb65fca4c98986b1f92b58be73feb49675 captures accountChanged before mutation. Push48147550420 succeeds, but PR48147565784 fails desktop-dark member expiry; this is not dual-green evidence. Safe diagnostics da3acb6 show a visible/focused old page restoring the old account and both credentials. Its runs48150222654/48150235792 were cancelled and are not acceptance evidence.
- [x] Additional tests-only fe32303e025907e98c33fcc816f5dffa905c255d uses two real VM adapters with shared localStorage and separate module caches. Push48150739459 / PR48150752066 both fail only the two new open-client assertions in both databases; browser15/16 and cleanup success. This independently exposes stale cache writeback after administrator revocation.
- [x] User explicitly authorized only demo request cache refresh. Minimal 888ccf6882dc7c8515943588c430bc1e836253e5 changes demoHandle from loadDb() to reloadDemo() after simulated latency and before the synchronous auth/handler/save sequence. Existing assertions remain unchanged.
- [x] Exact cache-fix push48154688086 / PR48154700938 both completed success: PostgreSQL/MySQL each44 test files and smoke120/0; Chromium16/16 at390/1280 light/dark; independent fixture cleanup; Compose8/8 and both SQL Docker runtime/restart/lock checks. Feature image/release skipped.
- [x] Controls retain nickname-only/unchanged-account sessions, rejected duplicate data/tokens, unrelated administrator credentials, password/disabled revocation and login using the renamed account. Existing open clients and saved-data reload both observe revocation.
- [ ] Verify exact final documentary-head push and PR CI externally; no self-referential extra documentation commit.
- [ ] Obtain a separate fresh Pi full-repository/final-diff bugs-only review before main integration.

Boundary: demoAdmin.saveUser plus the explicitly authorized demoHandle cache refresh, existing web-admin API tests, focused demo-session browser spec, matching client contract and own task/journal records. No local tests/build/install/browser execution. Existing PR body/comments unchanged.

### PR #24 cache fallback and stale-read follow-up (2026-12-09)

This checkpoint supersedes the initial cache-fix delivery above; initial documentation `1762411` passed push48156802835/PR48156813036, but subsequent findings required the following repair before final review.

- [x] Quota regressions `1f0d71f178e58da789e07e94cf1c89bd21d790dc` fail in push48165154374/PR48165175154: real create/update/login/refresh memory changes disappear when reads still return the old persisted snapshot. The external-rename control passes. Browser failures also included interaction problems, which are not counted as product evidence for the quota defect.
- [x] `492a35f78e9e83fa4ca42ba1bd125307ead4e3d4` retains memory while persistence stays unchanged/unreadable and confirms persisted writes by readback. Push48166497193/PR48166509530 pass both SQL jobs and Docker but fail browser scenarios; these are not final green runs. A mobile pointer event was intercepted by the existing note textarea; the cause of other menu closure was not established. No UI/layout repair is claimed.
- [x] Real independent-client read gates in tests-only `3d18f073c3d4528c2498623e81eaa0a69b530a81` expose warm-request and cold-load stale writeback. Push48167978047/PR48167989966 both fail the two expected account assertions after a real administrator rename and revocation.
- [x] Tests-only `15fb06447463c0bd50d05ac8c5953da55d821cf8` adds explicit reset and pending-memory recovery controls. The quota browser case uses the existing keyboard create menu and title-input Enter submit, retaining all data, persistence, error and overflow assertions. Exact push48169337649/PR48169358409 both fail only three intended stale-writeback assertions in each SQL job; reset passes, Chromium20/20 and actual cleanup succeed in both, Docker is skipped behind SQL failure. No forced clicks, sleeps, retry extensions or substituted handlers.
- [x] Minimal production `9d0859f08deaff98139453e68705b5f6e80992ca` adds six lines only in api.js: avoid writing unchanged snapshots, reject pending writes over a visible external snapshot change, and refresh before intentional reset. Existing tests remain unchanged. This is not a cross-tab atomic write protocol.
- [x] Exact code-head push48170778474 and PR48170791596 completed success. Each event passes PostgreSQL/MySQL44 test files and smoke120/0, Chromium20/20 at390/1280 light/dark, independent database/temp/listener cleanup, Compose8/8, image allowlist/non-root entrypoint and both SQL runtime/restart/instance-lock checks. Feature image/release are skipped. Full metadata and raw logs are retained externally under demo-rename/.
- [ ] Verify final documentary-head push and PR CI, then supply its immutable SHA/runs externally without a self-referential extra documentation commit.
- [ ] Obtain another fresh Pi full-repository/final-diff independent review before merge. Native scoped checks are implementation assistance only.

Scope remains the authorized demo cache repair and its regressions/contracts. Remote requests, shared session store, UI/layout and unrelated product behavior are unchanged. No local tests/build/install/package/browser were run; no PR body/comment edits.

### PR #24 final integrated browser repair (2026-12-09)

- [x] Diagnose the integrated mobile rename failure with real form events and persisted data. `8f0618d` push `48243788015` fails 2/36 browser cases: Save executes and writes, but the account stays unchanged and account input text is inserted into the nickname. This is not evidence of a cache regression.
- [x] `cb42551` push `48245343338` records the existing deferred `showDialog` nickname focus arriving after account fill. Its instrumentation changes timing and passes 36/36; that diagnostic run alone is not repair acceptance.
- [x] Tests-only `19ff5e349780dc1a4a6ec84ad5c6b583899eca83` waits for the existing nickname focus before filling the account, checks both field values, uses normal Save, and independently checks persisted account/nickname and removal of both old tokens before the retained expiry/relogin assertions. Temporary focus instrumentation is removed; production and shared harness are unchanged.
- [x] Push `48246359733` succeeds with Chromium 36/36, both SQL/smoke jobs, cleanup and Docker. PR `48246367013` passes all four rename scenarios but fails eight inherited slim tests using the retired selector; it is not dual-green evidence.
- [x] Integrate exact independently reviewed main `ae5f8cdbe2e8edbcd85005e15d0e9a48bb6b268b`, whose push `48253374110` passes both SQL, Chromium 68/68, cleanup, Docker and image. Merge `83c6422a41c2ebc8185b9c20bc9b7f78cfdd2659` retains both task histories; product code auto-merges without manual resolution and includes the separate selector repair.
- [ ] Verify the immutable final documentation head's push/PR CI and fresh independent Pi whole-repository/final-diff review. Exact final SHA and runs are attached externally after completion without another documentation commit.

All original behavior assertions remain. This record adds no product, browser interaction or CI change.

## PR #22 persisted trip validation repair (2026-12-09 CST)

Owner: coordinator; branch `fix/tw-trip-validation`, based on approved main
`ef199466720b06330c765e146b32615ee67c3ab0` (CI `48117255452`).
Scope: `src/routes/trips.js`, `test/trip-validation.test.js`, this record and an
owner journal. These are baseline repairs, not new findings against PR #17.

- [x] Add real HTTP/isolated SQL date regressions in `7e52324a988da15929d3420c9a878dea17cf9d95`.
  Push `48132589297` / PR `48132603226` fail on both SQL dialects: Date objects
  reach storage verification and produce 503. Normalization `e168997f4b1fb2681cff0283eb00610963df3a7d`
  fixes those cases; push `48134536938` / PR `48134552085` then fail only the two
  partial-range assertions (200 instead of 400). Fix `7b0c2f88cfc3e451ddab3e197a5d33e42c980318`
  compares the proposed date with the stored opposite date before mutation;
  push `48136456829` / PR `48136471000` are green.
- [x] Add six packing boundary regressions in `5e155723a50472561c97b8520a72c5f245e32b75`.
  Push `48138722037` / PR `48138738264` fail on both databases: overflow returns
  200 instead of 413 and repeated filling at/near the cap returns 413 instead of
  200. Fix `67b453622842a20446529f1fdbf2ab9c09135aab` checks the complete expanded
  UTF-8 record before mutation; push `48139689481` / PR `48139709286` are green.
  ASCII and multibyte fixtures cover cap minus one, cap and cap plus one; existing
  item IDs, done flags, custom items and repeated-call behavior are preserved.
- [x] Add booking regressions in `0941c4d81465c9cdabcbc648ea2920ad51a42cda`.
  Push `48140704524` / PR `48140725492` fail on both databases for invalid start,
  end, both and non-string date values (500 instead of 400). Fix
  `48c416f1f84feaf2aaf68918145561c989e5a3ba` checks parsed dates before ISO
  serialization or mutation. Omitted/null/empty/falsy dates, valid dates,
  field trimming, sorting and existing reversed-range acceptance are retained.
- [x] Independently inspect exact code-head `48c416f` push `48141604739` / PR
  `48141621524`: both completed success; PostgreSQL/MySQL each pass 45 test
  files and smoke 120/120, Chromium 12/12 with actual database/temp/listener
  cleanup, Compose 8/8 and Docker both dialects/restart/lock. Feature image and
  release are skipped. The new file registers 15 cases (four date, six packing,
  four invalid-booking and one valid-booking matrix); SQL/restart and rejected
  state preservation are checked through real helpers, not a replacement store.
- [x] Keep all raw red/green logs and metadata outside the repository in
  `azurekiln-tripwise-server-handoff-20261208/trip-validation/`.
- [ ] Verify this documentary head's exact push and PR CI before freezing it.
- [x] Integrate C and exact main `ae5f8cdbe2e8edbcd85005e15d0e9a48bb6b268b`
  after CI `48253374110` passed SQL/Chromium/Docker/image. Merge `d82165c`
  retains both task histories. Push `48254604608` / PR `48254612254` then fail
  only `sql-limits.test.js` with `invalid mutation setup: afff836` on both SQL
  dialects: its target still uses the old signature. Chromium 68/cleanup pass.
- [x] Tests-only `4fbcd40006e3289dd549373c0f794edea491928b` changes only the
  mutant target/replacement signature, retaining `includeBody = true` and every
  behavior assertion. Push `48260071601` / PR `48260078904` pass SQL/smoke,
  Chromium 68/cleanup and Docker. An invalid anchor is never a mutant kill.
- [x] Activate only the existing packing/booking TODO declarations; all original
  bodies/assertions remain unchanged. Issuer stays TODO, Huawei stays ordinary.
  Final activation-head dual CI is recorded externally without a SHA-chasing commit.
- [ ] Obtain a different fresh Pi whole-repository/final-diff bugs-only review,
  then integrate through main CI and cleanup. This implementation record grants
  no independent review or merge approval.

No local tests/builds/install/browser/benchmark were run. Shared helpers,
workflow, frontend and existing PR body/comments are unchanged. Final head/run
IDs belong in the external coordinator receipt after CI, avoiding a commit just
to record its own SHA.

## C / PR #19 review repair — 2026-12-08

Scope: only the two independent-review P2 test/oracle findings at frozen `f1b46e2`. Runtime `newapi/gpt-6.1-sol`, thinking `max`; owned worktree `E:/MyNewProjects/Temp/azurekiln-tripwise-server-wt-tw-bug-props-20261206`, branch `feat/tw-bug-props`. No local tests, builds, installation or browser runs; CI-only instructions above supersede historical local validation commands.

- [x] Read AGENTS first, manifests/references, task PRD/design/implement/rebase-sql/bug-map, all backend/frontend/guides specs, three active tasks and related archived contracts, all src/web/interfaces/schema/scripts/config/tests and complete PR diff in this new session. Per-file ledger: external `fix19/read-ledger.md`; no inherited-read claim.
- [x] Verify approved main `3f8bb7c68bd558d72f5e1ec867bae755d417c111` / CI 47987778976 completed success; merge only that main as `46721ae`, no conflicts. Preserve formal #16/F behavior, SIGTERM10000, always cleanup and image e2e dependency.
- [x] P2(1) tests-only commit `c1c3c73` → push47999957637 / PR47999965782 real red on both databases; inspected exact extraction-assertion failures, not syntax/import failures.
- [x] P2(1) minimal fix `a881e35` → push48001785456 / PR48001796901 all required jobs green. Stable enclosing blocks execute the same5/16 matrices, independent of mutated predicate/assertion; invalid anchors cannot count kills. Delegating interpreter probes prove actual unsafe outcomes.
- [x] P2(2) tests-only commit `20ee2b0` → push48002642603 / PR48002653091 real red on both databases. Exactly **five** new lifecycle registrations, all target failures confirmed in PR log.
- [x] P2(2) minimal fix `e910454` → push48004267194 / PR48004274156 all required jobs green. Cache same close Promise, attempt all cleanup stages, retain original/error chain, restore managed env independently, bypass kill matcher for fixture cleanup failures (even alongside mutant flush mismatch).
- [x] Static trellis-check: repair paths remain test/props plus task records/own journal; no product/web/workflow/package/shared-harness edits. `git diff --check` clean, existing16props and4TODO retained, no runtime outputs or attribution trailers. Baseline demo rename left unchanged.
- [x] Update bug-map evidence; supersede original invalid `b3872db`/`bd82e60` red claims with R4. Preserve concrete oracle/cleanup contracts for spec owner (spec files outside repair ownership).
- [ ] Push documentation checkpoint and verify exact final SHA's push+PR PostgreSQL/MySQL/Chromium/docker-smoke all success; image/release explicitly skipped. Final freeze SHA/run IDs go to external handoff and coordinator to avoid self-referential documentation commits.
- [ ] Fresh Pi independent review of repaired frozen head — coordinator gate, not this implementation session. Do not self-approve, merge main, archive parent or clean unrelated branches/worktrees.

Code-head evidence at `e910454`:55files per database, all16property files, smoke120/0 each, Chromium8passed + cleanup verifier, Compose8/8 and both Docker database runtime/restart/instance-lock checks. External handoff: `E:/MyNewProjects/Temp/azurekiln-tripwise-server-handoff-20261208/fix19/implementation-handoff.md`.

## E approved B/main integration delivery — 2026-12-08

- [x] Preserve E `5b11f1f` and merge only approved B/main `2805d371` after exact
  prerequisite CI `48032754605` succeeded. Pi's fresh read ledger recorded
  260 files / 33,110 lines before committing `5cc50cb`; no reading credit is
  inherited by the independent reviewer. Keep both implementation histories,
  B's admin guards and E's authorized legacy-test deletion/exact-ID cleanup.
- [x] `5cc50cb` push `48042178588` succeeded; GitHub reported a conflicting PR,
  so no corresponding PR run existed. That push was not called dual-CI success.
- [x] Coordinator resumed the documentation conflict after retiring the Pi's
  integration role. Verify approved `52d11b85` / `48041679779` success, then merge
  that exact commit as `7445d646d3a4a0bb2d0c4a12dda082b07643bb57`. Resolve only
  backend index prose: retain “初始管理员” plus the async-auth reference. All
  51 incoming paths are Trellis records; counted product/test blobs unchanged.
- [x] Push `48065998380` and PR `48066010731` at `7445d646` both succeeded:
  PostgreSQL/MySQL 44 files + smoke 120/120 each; Chromium 28/28 and actual
  fixture cleanup; Docker Compose 8/8 and both SQL runtime/restart/lock checks.
  Image/release skipped by feature conditions. PR #20 is now mergeable.
- [x] Recount `2805d371` → `7445d646`: source 22,247→22,109 (−138), runtime
  12,586→12,380 (−206), source+README+all browsers 22,786→22,767 (−19).
  The shared property test is baseline; do not subtract its 30 lines again.
  `slim-inventory.md` section 8 supersedes earlier baseline totals.
- [x] Record this integration in only E inventory, this section and its own
  journal. No product/test/CI changes, local execution or PR comments.
- [ ] Verify the documentation commit's exact push + PR CI and freeze its head;
  attach final SHA/run IDs in the coordinator handoff without another doc commit.
- [ ] Dispatch another fresh Pi for whole-repository + final PR diff bugs-only
  review. This integration record is not independent review approval.