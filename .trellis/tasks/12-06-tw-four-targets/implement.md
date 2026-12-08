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
