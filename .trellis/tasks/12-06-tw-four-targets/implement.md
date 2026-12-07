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
