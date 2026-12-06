# Four targets: speed, deletion, bug properties, invariants

## Source request (user, 2026-12-06)

> Treat the four targets as non-negotiable constraints: make this 100x faster / delete half the codebase without breaking anything / turn every bug we've ever fixed into a property test / find all implicit invariants, formally prove them or find counterexamples. Find the path that gets as close as possible. Be empirical: every claim needs measurement or a test.

Then: "光速下去做完" (do it all now, fast). The four pi agents run in parallel; Claude plans, integrates and merges.

## Baselines (measured on main f231b12 / df5f835, Windows, node 24.15)

| Metric | Value | Script |
|---|---|---|
| `GET /api/health` c=1 | p50 0.39 ms; bare node http floor 0.23 ms | scratchpad bench-scale.js, ceilings.js |
| `GET /api/trips` at 100k trips / 5k users | p50 3.14 ms (0.41 ms at 20 trips); filter 4.83 ms vs Map index 0.01 µs | bench-scale.js, ceilings.js |
| Persist one change at 36 MiB | full rewrite p50 113 ms; append 0.003 ms; append+fsync 0.82 ms | ceilings.js |
| Login | `scryptSync` 29 ms; health p50 0.22 → 492 ms while 16 logins run; 32 logins/s | probe.js |
| Corrupt `db.json` (one extra byte) | restart loads empty state and overwrites the file: users 1 → 0 | probe.js |
| Unit suite | 7.1 s wall, 167–191 tests; intermittent 1-test failure seen 3 times | node --test |
| CI | test ~20 s, docker-smoke ~30 s, image ~40–56 s, ~32 s queue | gh run view |
| Code size after env-deploy-only | src 3770, web/assets JS+CSS 7,229 lines, test 4579, scripts 723 | git ls-files |
| Executed-function coverage incl. spawned servers | 23 of 400 functions never run (~173 lines) | cov-preload.js + cov-merge.js |
| Fix commits | 29; 8 have no test (29472f1, e9d1d36, 0aad42c, 2a2b746, b3872db, bd82e60, 0f70b95, 811ed8b) | git log |

## Requirements

### T1 Speed (target 100x; report the achieved factor per path)

- R1.1 `db.json` corruption must never lose data: an unparseable file is kept, the server refuses to start with a clear error (or loads the last good snapshot), and never writes over it.
- R1.2 Writes must not rewrite the whole database per change. Persist with a snapshot plus an append-only log (or an equivalent that is O(change)), with crash-safe replay and periodic compaction. Existing `db.json` keeps loading.
- R1.3 Owner-scoped reads (`listTrips`, `findUserByAccount`, `findUserById`, favorites) use indexes, not full scans.
- R1.4 Password hashing must not block the event loop (async scrypt, same parameters and stored format; old hashes keep verifying).
- R1.5 Measure before/after with the scratchpad scripts committed under `scripts/bench/` and record the factors in the task.
- R1.6 Test-suite wall time and CI wall time are measured before/after; the intermittent failure is found and fixed.

### T2 Deletion (target −50% lines; behavior unchanged)

- R2.1 Produce a per-feature line inventory (src, web/assets, tests, scripts) so the user can see what 50% would cost in features.
- R2.2 Delete only what is provably unused or duplicated (coverage + reference + UI wiring evidence). Duplicate data such as the destination catalog in `src/catalog.js` and `web/assets/api.js` counts.
- R2.3 Removing a user-visible feature (e.g. Huawei login, demo mode) is not done without the user's explicit decision; list it with its line count instead.

### T3 Bug properties (target: every fixed bug)

- R3.1 Shared zero-dependency helper `test/helpers/prop.js` (seeded generators, shrinking, bounded exhaustive sequences).
- R3.2 Each of the 29 fix commits maps to a property (several commits may share one property when they fixed the same rule). The mapping table lives in this task.
- R3.3 Each property must fail on the parent of its fix commit (or on an equivalent mutant when the old code was deleted, e.g. gateway). Record the evidence.
- R3.4 CI/Docker fixes (b3872db, bd82e60, 0f70b95, 811ed8b) get script-level property checks where they can run without Docker; otherwise record why.

### T4 Invariants (target: all; prove within bounds or give counterexamples)

- R4.1 Extract invariants from specs (58 must/never statements) and code (db shape, auth/session rules, bootstrap, lockout guard, settings validation, SSO).
- R4.2 For each: bounded exhaustive check (all op sequences up to k) or randomized property, or a written counterexample with a failing test.
- R4.3 Async interleavings around `await` in auth/SSO routes get a TLA+ model checked by TLC if the user approves downloading `tla2tools.jar`; otherwise a deterministic interleaving test.
- R4.4 Every counterexample found is either fixed (with the test) or reported to the user before merge.

## Acceptance criteria

- [ ] Before/after numbers for every T1 path, with the factor achieved; 100x claimed only where measured.
- [ ] Corrupt-db probe keeps the original bytes; crash between log append and snapshot replays correctly (test).
- [ ] Line counts before/after per area; deleted code has evidence of non-use; feature-removal options listed with sizes.
- [ ] Bug→property table covers all 29 fix commits with fail-on-parent evidence.
- [ ] Invariant table with status proved-to-k / property / counterexample(+fix).
- [ ] `npm test` passes 3 consecutive runs locally; PR and main CI green.

## Out of scope / needs user decision

- Removing user-visible features (Huawei login, demo mode, share page).
- Downloading TLA+ tools.
- Changing password-hash parameters or token formats.
