# PR #17 coverage CLI repair: current-session reading evidence

- Session: `01a25437-0b4f-72df-94f6-0743ce0ce5e6` (fresh implementation owner, not independent reviewer).
- Model self-check: `PI_PROVIDER=newapi`, `PI_MODEL=gpt-6.1-sol`, `PI_REASONING_LEVEL=max`.
- Sole writable worktree: `E:/MyNewProjects/Temp/azurekiln-tripwise-server-wt-tw-speed-20261206`, branch `feat/tw-speed`.
- Read checkpoint HEAD: `ed722690fc1f218a8d93cb018c042086de95139e`.
- All reads below completed in this session before its first write. Prior-session reading was not reused as evidence. The timeout session added no changes; the three inherited pending deltas remained intact throughout reading.
- Inventory: **207 files / 29,270 physical lines**, including four empty context manifests. Counts use newline counts plus a final unterminated line when present. Counts describe the pre-edit working files, including inherited pending changes.
- Completed requirement scope: all application backend/frontend sources, inline API/data types, SQL schema/adapters, scripts, all tests/helpers and e2e, configuration, README/docs, all backend/frontend/guides specs, three active task directories, and every archived PRD/design/implementation contract.
- Long-file continuations: `web/assets/app.js` 1–520, 521–1000, 1001–1500, 1501–2000, 2001–2516; `admin.js` 1–410, 411–820, 821–1230, 1231–1708; `api.js` 1–440, 441–900, 901–1403; `style.css` 1–460, 461–878. All other listed files were read to EOF without truncation.
- Complete PR diff: immutable range `3f8bb7c68bd558d72f5e1ec867bae755d417c111...ed722690fc1f218a8d93cb018c042086de95139e`, **30 files, 1,612 insertions / 31 deletions**. Read in three untruncated git-diff groups: workflow/package/src/consumer/e2e/task changes; all `scripts/bench/`; all newly added tests. GitHub PR #17 base/head and its 30-file list matched this range.
- Also read the inherited working diff for all three dirty paths in full.
- External handoffs read: `review17-ec4dfa9-report.txt` and `checkpoint-wA8-p3-0555.md` under `E:/MyNewProjects/Temp/azurekiln-tripwise-server-handoff-20261208/`.
- Workflow skills: read `trellis-start` before repository reading; loaded `trellis-before-dev` after finishing the inventory, then `trellis-check`, `trellis-update-spec`, `trellis-finish-work` for scoped quality/wrap-up. The applicable index/manifest references had already been read in full.
- Exclusions: node_modules, dist/build, lock-file bodies, generated platform/harness scaffolding and generated artifacts, images. Historical screenshot/research outputs and old journal/session traces are not application source or current contracts; no old reading report substitutes for the files listed here.
- Required-reading gaps at this checkpoint: **none**. No local tests, builds, benchmarks, installs or packaging ran. No main/other-branch writes, merge, reset, checkout overwrite or PR comments.

## Scoped repair and verification evidence

- Tests-only correction: `9829f60ff711962c5f2e30b558e3c2e67858c048`, only `test/bench-coverage.test.js`. Keep inherited report metadata; use exclusive function endpoints immediately after `}`. Existing default/explicit cases assert the actual report (`unused@2`, 2 functions, 1 never-run line of 4 measured lines, 0 skipped reports).
- Red CI: push [48002479115](https://github.com/azurekiln2333/azurekiln-tripwise-server/actions/runs/48002479115), PR [48002486813](https://github.com/azurekiln2333/azurekiln-tripwise-server/actions/runs/48002486813), both at the tests-only SHA. Both database logs identify only the default-repo case failing with `ERR_INVALID_ARG_TYPE` from `cov-merge.js:14`; the explicit-repo case does not fail. Both Chromium jobs: 12 passed plus fixture-cleanup success. Docker is skipped behind the expected database red.
- Minimal fix: `3803afb083b54452ee6660367a34958b7a01fd05`, only `const [covDir, repo = '.'] = process.argv.slice(2);` in `scripts/bench/slim/cov-merge.js`.
- Green CI: push [48003459954](https://github.com/azurekiln2333/azurekiln-tripwise-server/actions/runs/48003459954), PR [48003468173](https://github.com/azurekiln2333/azurekiln-tripwise-server/actions/runs/48003468173), both at the fix SHA. PostgreSQL and MySQL each pass 44 test files + smoke 120/120, including both coverage CLI cases. Chromium 12 passed plus fixture cleanup. Docker smoke: 8/8 Compose scenarios, image allowlist/non-root entrypoint, both databases' runtime/restart persistence and instance locks pass. Feature image/release skip by design.
- Prior red evidence is retained, not relabeled: `ed722690fc1f218a8d93cb018c042086de95139e` push 47989601149 / PR 47989607164; see the preserved ROTATE checkpoint for the earlier offset-0 fixture noise.
- Final evidence commit is documentation-only. Coordinator `wA8:p9` receives its exact SHA and both final run IDs/status after those runs complete; no speculative success recorded here.
- Scope check: only the CLI/test above, this owner's reading evidence, and the task implementation log changed. Existing functionality/interfaces and all CI/browser fixtures remain intact. No baseline trips-date fix, E work, benchmark run or main integration. Independent fresh-session review remains required and is not performed or approved by this implementation owner.

## File inventory (physical lines, repository-relative paths)

```text
   12 .dockerignore
   90 .env.example
   13 .gitattributes
   94 .github/workflows/bench.yml
  258 .github/workflows/ci.yml
   11 .gitignore
    1 .node-version
   84 .trellis/spec/backend/container-deployment.md
   94 .trellis/spec/backend/index.md
  121 .trellis/spec/backend/platform-auth-admin.md
   92 .trellis/spec/backend/static-hosting.md
   59 .trellis/spec/frontend/component-guidelines.md
  163 .trellis/spec/frontend/connection-auth-admin.md
   73 .trellis/spec/frontend/directory-structure.md
   51 .trellis/spec/frontend/hook-guidelines.md
   53 .trellis/spec/frontend/index.md
   69 .trellis/spec/frontend/quality-guidelines.md
   51 .trellis/spec/frontend/state-management.md
   51 .trellis/spec/frontend/type-safety.md
  223 .trellis/spec/guides/code-reuse-thinking-guide.md
  327 .trellis/spec/guides/cross-layer-thinking-guide.md
   97 .trellis/spec/guides/index.md
    6 .trellis/tasks/12-06-tw-four-targets/check.jsonl
   55 .trellis/tasks/12-06-tw-four-targets/design.md
   67 .trellis/tasks/12-06-tw-four-targets/handoff-20261208.md
    6 .trellis/tasks/12-06-tw-four-targets/implement.jsonl
   67 .trellis/tasks/12-06-tw-four-targets/implement.md
   68 .trellis/tasks/12-06-tw-four-targets/prd.md
   78 .trellis/tasks/12-06-tw-four-targets/rebase-sql.md
   26 .trellis/tasks/12-06-tw-four-targets/task.json
    0 .trellis/tasks/12-08-tw-plan-chat/check.jsonl
    0 .trellis/tasks/12-08-tw-plan-chat/implement.jsonl
   38 .trellis/tasks/12-08-tw-plan-chat/prd.md
   26 .trellis/tasks/12-08-tw-plan-chat/task.json
    0 .trellis/tasks/12-08-tw-travel-tools/check.jsonl
    0 .trellis/tasks/12-08-tw-travel-tools/implement.jsonl
   35 .trellis/tasks/12-08-tw-travel-tools/prd.md
   26 .trellis/tasks/12-08-tw-travel-tools/task.json
  129 .trellis/tasks/archive/2026-12/00-bootstrap-guidelines/prd.md
  246 .trellis/tasks/archive/2026-12/12-02-tripwise-web-platform/design.md
  221 .trellis/tasks/archive/2026-12/12-02-tripwise-web-platform/implement.md
   79 .trellis/tasks/archive/2026-12/12-02-tripwise-web-platform/prd.md
   77 .trellis/tasks/archive/2026-12/12-02-tw-admin-panel/design.md
  107 .trellis/tasks/archive/2026-12/12-02-tw-admin-panel/implement.md
   54 .trellis/tasks/archive/2026-12/12-02-tw-admin-panel/prd.md
   82 .trellis/tasks/archive/2026-12/12-02-tw-backend-platform/design.md
   61 .trellis/tasks/archive/2026-12/12-02-tw-backend-platform/implement.md
   38 .trellis/tasks/archive/2026-12/12-02-tw-backend-platform/prd.md
  124 .trellis/tasks/archive/2026-12/12-02-tw-deploy-cicd/design.md
   81 .trellis/tasks/archive/2026-12/12-02-tw-deploy-cicd/implement.md
   44 .trellis/tasks/archive/2026-12/12-02-tw-deploy-cicd/prd.md
   87 .trellis/tasks/archive/2026-12/12-02-tw-final-integration/design.md
   82 .trellis/tasks/archive/2026-12/12-02-tw-final-integration/implement.md
   50 .trellis/tasks/archive/2026-12/12-02-tw-final-integration/prd.md
   94 .trellis/tasks/archive/2026-12/12-02-tw-repo-bootstrap/design.md
   46 .trellis/tasks/archive/2026-12/12-02-tw-repo-bootstrap/implement.md
   40 .trellis/tasks/archive/2026-12/12-02-tw-repo-bootstrap/prd.md
   66 .trellis/tasks/archive/2026-12/12-02-tw-sso-oidc/design.md
  213 .trellis/tasks/archive/2026-12/12-02-tw-sso-oidc/implement.md
   35 .trellis/tasks/archive/2026-12/12-02-tw-sso-oidc/prd.md
   98 .trellis/tasks/archive/2026-12/12-02-tw-web-frontend/design.md
   69 .trellis/tasks/archive/2026-12/12-02-tw-web-frontend/implement.md
   55 .trellis/tasks/archive/2026-12/12-02-tw-web-frontend/prd.md
  153 .trellis/tasks/archive/2026-12/12-06-env-deploy-only/design.md
   66 .trellis/tasks/archive/2026-12/12-06-env-deploy-only/implement.md
   85 .trellis/tasks/archive/2026-12/12-06-env-deploy-only/prd.md
   84 .trellis/tasks/archive/2026-12/12-07-sql-storage/design.md
   21 .trellis/tasks/archive/2026-12/12-07-sql-storage/implement.md
   42 .trellis/tasks/archive/2026-12/12-07-sql-storage/prd.md
  721 .trellis/workflow.md
   68 AGENTS.md
   19 docker-compose.build.yml
   43 docker-compose.mysql.yml
   93 docker-compose.yml
   13 docker-entrypoint.sh
   35 Dockerfile
  154 docs/admin-panel.md
   50 docs/admin.md
  266 docs/deploy.md
  138 docs/sso.md
   74 docs/web.md
    8 e2e/account.js
   54 e2e/ai-stub.js
   60 e2e/auth-speed.spec.js
    8 e2e/runtime-contract.spec.js
   51 e2e/server.js
   22 e2e/smoke.spec.js
   28 e2e/verify-cleanup.js
   27 nginx.conf
   26 package.json
   42 playwright.config.js
  308 README.md
   26 scripts/bench/bench-scale.js
   24 scripts/bench/bench.js
   39 scripts/bench/ceilings.js
  165 scripts/bench/lib.js
   45 scripts/bench/probe.js
   25 scripts/bench/run.js
   55 scripts/bench/slim/cov-merge.js
   15 scripts/bench/slim/cov-preload.js
   37 scripts/bench/slim/dup.js
   35 scripts/bench/slim/fnsizes.js
   58 scripts/bench/summary.js
    9 scripts/ci-backend.sh
  207 scripts/ci-compose-config.js
  208 scripts/ci-docker-smoke.sh
   64 scripts/ci-test-files.js
   60 scripts/grant-admin.js
  558 scripts/smoke.js
   33 src/accounts.js
   42 src/admin-shape.js
  168 src/app-settings.js
  109 src/auth.js
   46 src/bootstrap.js
  105 src/catalog.js
   67 src/config.js
  603 src/db.js
   64 src/huawei.js
   49 src/jwt.js
  335 src/oidc.js
   45 src/passwords.js
   43 src/router.js
   45 src/routes/admin-settings.js
   86 src/routes/admin-sso.js
  411 src/routes/admin.js
  220 src/routes/ai.js
  222 src/routes/auth.js
   95 src/routes/catalog.js
  293 src/routes/oidc.js
  495 src/routes/trips.js
  109 src/secretbox.js
  231 src/server.js
   71 src/settings.js
  353 src/sso-config.js
  158 src/sso-users.js
   88 src/static.js
   32 src/store/batches.js
   37 src/store/errors.js
   34 src/store/index.js
  181 src/store/mysql.js
  182 src/store/postgres.js
   43 src/store/rows.js
  137 src/store/schema.js
   58 src/validators.js
   42 test/accounts.test.js
  372 test/admin.test.js
  530 test/app-settings.test.js
  107 test/auth-async-bench.test.js
   26 test/auth-async-passwords.test.js
  291 test/auth-async-unit.test.js
  106 test/auth-legacy-data.test.js
  171 test/auth-platform.test.js
   69 test/bench-coverage.test.js
   34 test/catalog.test.js
   19 test/ci-workflow.test.js
   72 test/grant-admin.test.js
   38 test/health.test.js
  157 test/helpers/db.js
  213 test/helpers/mock-idp.js
   44 test/helpers/proc.js
  144 test/helpers/prop.js
  157 test/helpers/server.js
   42 test/helpers/tmp.js
   49 test/helpers/web-sandbox.js
  111 test/login-methods.test.js
  274 test/login-race.test.js
  116 test/migration.test.js
  299 test/oidc-client.test.js
  214 test/oidc-ttl.test.js
  741 test/oidc.test.js
   30 test/prop.test.js
  100 test/secretbox.test.js
  327 test/sso-config.test.js
  213 test/sso-users.test.js
  141 test/static.test.js
  102 test/store-batches.test.js
   64 test/store-collation.test.js
   38 test/store-commit-order.test.js
   63 test/store-concurrency.test.js
  147 test/store-failstop.test.js
   84 test/store-huawei-account.test.js
   53 test/store-init.test.js
  125 test/store-input-props.test.js
   56 test/store-order.test.js
   33 test/store-revoked.test.js
   60 test/store-trip-size.test.js
   42 test/store-url.test.js
   27 test/store-verify.test.js
   50 test/validators-input.test.js
   17 test/validators.test.js
  575 test/web-admin-api.test.js
   45 test/web-api-origins.test.js
  391 test/web-api.test.js
   83 test/web-app.test.js
   42 test/web-share.test.js
   49 web/admin.html
  277 web/assets/admin-api.js
  187 web/assets/admin.css
 1708 web/assets/admin.js
 1403 web/assets/api.js
 2516 web/assets/app.js
   59 web/assets/share.css
  132 web/assets/share.js
   86 web/assets/stock/credits.json
  878 web/assets/style.css
   57 web/index.html
   30 web/share.html
```
