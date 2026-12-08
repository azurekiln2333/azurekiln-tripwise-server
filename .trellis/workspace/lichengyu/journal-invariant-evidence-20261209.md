# D invariant evidence — 2026-12-09 CST

Coordinator owns evidence documentation and PR #23; p3 performs a read-only
current-auth coverage audit. Shared runner authorization is limited to the five
lines committed in `2da9a38`; subsequent diagnostics touch D's own files only.

Exact code head `9670174216e28934bad802b0f11b402b5803e0d1` is green in push
`48142554646` and PR `48142581814`: each SQL dialect passes 50 test files,
smoke 120/120; Chromium 12/12 and actual cleanup pass; Docker validates Compose
8/8, both SQL runtimes, restart persistence and lock. Image/release skip.

Each database emits 47 JSON diagnostics. Eight searches measure states/edges:
lockout 44/190, issuer 72/297, session 13/45, bootstrap 10/24, three secret
groups each 3/15, store 53/160. All bounded searches finish without state-cap
truncation; only the three projected secret models reach fixed points.

All fourteen retained TODOs actually fail: issuer and twelve OIDC configuration
assertions with ERR_ASSERTION, wrong-owner SQL deletion with storage_inconsistent.
Huawei now passes normal real-exchange boundary gates (method/owner disabled,
403, no tokens), crediting B's existing fix. The original fifteen-TODO history
is preserved in invariants.md. No unbounded proof or complete await enumeration
is claimed, and GitHub-masked issuer trace text remains masked.

Lifecycle repair retains the original callback/cleanup errors and independently
restores environment after db/fixture/drop failures. Its genuine red is
`48124573091`, minimal fix green `48126878405`; evidence logging and Huawei
updates are separately green. No local test/build/install/browser was run.
Documentary final CI, E/C integration, fresh independent review and main cleanup
remain. All raw logs and measured JSON remain in external Temp evidence.
