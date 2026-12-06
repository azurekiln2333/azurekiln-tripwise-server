# Design: four targets

## 1. Lines and ownership

Five branches off the same base, one owner each. A line edits only its own files; anything else goes into its report.

| Line | Owner | Branch | Files it owns |
|---|---|---|---|
| A store | p2 | `feat/tw-store` | `src/db.js`, new `src/store.js`, `test/db-*.test.js`, `test/store*.test.js` |
| B login + bench | p3 | `feat/tw-speed` | `src/passwords.js`, await call sites in `src/routes/auth.js`, `src/routes/admin.js`, `test/helpers/seed.js`; new `scripts/bench/*`; `.github/workflows/*` only for measured CI wins |
| C bug properties | p4 | `feat/tw-bug-props` | new `test/props/*.test.js`, `.trellis/tasks/12-06-tw-four-targets/bug-map.md` |
| E slim | p5 | `feat/tw-slim` | `web/assets/*`, `web/*.html`, `src/catalog.js`, `scripts/smoke.js` (dedupe only), docs; inventory file `slim-inventory.md` in this task |
| D invariants | Claude | `feat/tw-invariants` | `test/helpers/prop.js`, new `test/invariants/*.test.js`, `specs/tla/*`, `invariants.md` in this task |

`test/helpers/prop.js` lands first on `feat/tw-invariants`; C branches from that commit so both share it.

## 2. A: store

- Load: parse `db.json`. On parse failure do **not** fall back to empty state: if `db.json.bak` (last good snapshot) parses, load it and log; otherwise exit non-zero with a message naming the file. Never write while the original is unreadable.
- Write path: keep the in-memory `state` object model (callers mutate objects and call `scheduleSave`/`saveUser`/`saveTrip`). Replace the full rewrite per debounce with:
  - `db.log` append-only JSONL of changed records (`{c: collection, id, v}` / `{c, id, del: true}` / `{c: 'settings', v}`), written on debounce; fsync on `saveNow`.
  - Compaction: when the log exceeds max(1 MiB, 25% of snapshot) or on clean shutdown, write snapshot to `db.json.tmp`, fsync, rotate `db.json` → `db.json.bak`, rename tmp → `db.json`, truncate log.
  - Startup: load snapshot, replay log (ignore a torn last line), then compact.
  - Windows: rename can fail with EPERM/EBUSY while another process reads the file; retry with backoff (bounded), and if it still fails keep the log (no data loss) and retry at the next save. This is the suspected cause of the intermittent test failure (db.json.tmp written, rename not completed).
- Dirty tracking: `saveUser`/`saveTrip`/`insertTrip`/`deleteX`/`setFavorites`/`addEvent`/`revokeToken` mark records dirty. Code that mutates `db.load().settings` directly calls `scheduleSave()`, which marks `settings` dirty. A full-state fallback (`markAllDirty`) keeps correctness for any caller that mutates without a specific helper.
- Indexes: `Map` by user id, account, ssoIssuer+subject, huawei ids; trips by id and by userId. Rebuilt on load; maintained in the helpers. Direct array mutation outside db.js (`routes/admin.js:189` owner change) must go through a helper.
- Tests: corrupt file kept; torn log line; crash between append and compaction; rename failure retry; equivalence property (random op sequence applied to new store == naive full-JSON model after reload).

## 3. B: login + bench

- `passwords.hashPassword/verifyPassword` become async (`crypto.scrypt` promisified), same N=16384, keylen, salt and `scrypt$salt$hash` format. Keep sync variants only if a caller cannot await (the bootstrap/seed helpers can).
- `scripts/bench/`: commit bench-scale.js, ceilings.js, probe.js as `npm run bench` (not part of `npm test`).
- Test suite speed: measure `--test-concurrency`, server reuse across tests in the slowest files, and whether `--test-isolation=none` works (it hung >10 min once; find out why). CI: measure job timings; only change workflows for a measured win, and docker-smoke must still verify compose with and without `.env`.

## 4. C: bug properties

- One property per bug rule; 29 fix commits mapped in `bug-map.md` (commit, rule, property test, fail-on-parent evidence).
- Fail-on-parent: run the property against `git worktree add <tmp> <fix>^` with the new test file copied in. If the code under test was deleted later (gateway), write the property against the surviving equivalent (local tokens) and show it fails on a mutant that reintroduces the bug.
- Frontend fixes use the existing `test/web-*.test.js` harness style (load `web/assets/*.js` into a fake browser context).

## 5. E: slim

- Inventory first: lines per feature (auth, SSO, Huawei, demo mode, share, admin views, catalog, AI, styles) with coverage and reference evidence.
- Delete only provably unused or duplicated code. The destination catalog exists twice (`src/catalog.js` 96 lines, `web/assets/api.js` 96 lines): the web copy is the demo-mode seed, so dedupe by generating one from the other or serving it, without breaking offline demo.
- Feature removals are listed with sizes for the user; not executed.

## 6. D: invariants

- `invariants.md`: each invariant with source (spec line or code), method, bound, status.
- Bounded exhaustive checks (`exhaust` in prop.js) run in-process against real modules with a temp `DATA_DIR`: bootstrap (one admin max via code, single use, attempts cap), lockout guard (never zero usable login paths for an admin), session invalidation (old tokens never revive after reset/disable/delete), settings validation (save→get round trip, secrets never in sanitize output), db shape (migrate idempotent, additive).
- Async races: deterministic interleaving tests for each `await` in `routes/auth.js`, `routes/oidc.js`, `routes/bootstrap.js` (pause the awaited promise, apply a conflicting op, resume). TLA+ spec of the OIDC callback recheck in `specs/tla/`, checked with TLC (Java present; download `tla2tools.jar` into `E:/MyNewProjects/Temp`, not the repo).

## 7. Integration

Claude merges A → B → D → C → E into `feat/tw-four-targets`, resolves conflicts, runs `npm test` 3 times, opens one PR, then merges to main after CI. Rollback: each line is one merge commit; revert the merge commit.
