# Trip validation repair — 2026-12-09 CST

Coordinator implementation on `fix/tw-trip-validation`, PR #22.

Three baseline failures have genuine failing CI followed by passing fixes:

| Behavior | Tests-only red push / PR | Green fix push / PR |
|---|---|---|
| Persisted civil dates and partial range | `48132589297` / `48132603226`; remaining range red `48134536938` / `48134552085` | `48136456829` / `48136471000` |
| Expanded packing size and repeated fill | `48138722037` / `48138738264` | `48139689481` / `48139709286` |
| Booking validation before ISO serialization | `48140704524` / `48140725492` | `48141604739` / `48141621524` |

Code head `48c416f1f84feaf2aaf68918145561c989e5a3ba` passes both SQL suites
(45 files each, smoke 120/120), Chromium 12, actual fixture cleanup and Docker
(Compose 8/8, both SQL runtimes, restart persistence and lock). Image/release
skip on the feature branch. Tests use actual HTTP, independent SQL reads and
restart checks; no local execution occurred.

Product boundary is only `src/routes/trips.js`; tests are in the new existing-
helper consumer `test/trip-validation.test.js`. New tests are committed before
their fixes and the logs remain in external Temp evidence. No shared harness or
workflow changes. Documentary final CI, C TODO activation, a fresh independent
review, main integration and branch/worktree cleanup remain separate gates.

C integration from exact green main `ae5f8cd`/`48253374110` is `d82165c`.
Its push `48254604608` and PR `48254612254` fail only the old `afff836`
signature anchor on both SQL dialects; Chromium68 and cleanup pass.
Tests-only `4fbcd40006e3289dd549373c0f794edea491928b` updates that signature
without changing behavior assertions; push `48260071601` and PR `48260078904`
are green. Packing/booking TODO declarations now become ordinary tests with
unchanged bodies. Issuer/Huawei classifications stay intact. Final activation
dual CI and the fresh Pi review remain mandatory before main merge.
