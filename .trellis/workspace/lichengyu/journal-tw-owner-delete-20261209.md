# Rejected trip deletion — 2026-12-09

PR #27, `fix/tw-owner-delete`, starts from approved main `d2abc45`.
The coordinator traced CE-DELETE-OWNER to `deleteTrip`: a rejected request
left memory intact while `markDelete` removed the SQL row or pending upsert.

Tests-only `e12e2557dd18f2fecf9a193d03388d28a6f53300` introduced five real SQL
registrations covering wrong-owner committed rows with verify on/off, pending
inserts/updates, and valid/missing/repeated/transferred-owner controls. Exact
push `48199420253` / PR `48199430083` failed in the four intended cases on both
databases. Chromium 28 and actual cleanup passed; Docker was skipped.

`257c60db0698d8efcaa09879cc8897d6808fadd7` adds only the owner-match early return
before queuing deletion. Exact push `48199930266` / PR `48199941713` passed:
45 files and smoke 120/120 per database, Chromium 28/28 and cleanup, Compose
8/8 plus both Docker SQL runtimes, restart and instance-lock checks.
The branch image/release jobs were skipped by their existing conditions.

The fixture independently attempts db/reader/drop cleanup and restores the
environment in `finally`. Assertions inspect SQL and restart state; they do
not suppress verifier failures. No tests changed after the genuine red.

This record and backend contract are a separate documentation step. Final
documentation CI is recorded externally against the resulting SHA. Approved
D integration, CE-DELETE-OWNER activation and a fresh independent whole-repo
review remain required. No local tests/build/install/browser/benchmark runs
or existing PR body/comment changes occurred.

## Final D integration and regression activation

The coordinator verified approved main
`5ac8e79069df829a0a6d14e25a8b7fe53d0ab635` at run `48285197749`: PostgreSQL,
MySQL, Chromium, Docker and image all passed; release was conditionally skipped.
Ordinary merge `41634d7f67f18448de62203ffef1efd88ede7bd4` integrated that exact
main without conflicts or manual product changes. It retains the approved trip
validation, SSO diagnostics, C properties and D fixture cleanup contracts.

`a2f102d8f0661cb42ae10eec287e22b70bd20a02` removes only the existing
CE-DELETE-OWNER TODO declaration and updates its explanatory comment. The original
flush and memory/SQL equality assertions remain byte-for-byte unchanged. They
now fail the suite if rejected owner-scoped deletion ever damages persistence.
The inherited diagnostic name `TODO outcome` remains unchanged; for this ordinary
regression, `passed:true` means the assertion passed, not an unexpected TODO pass.
The separate issuer and OIDC repair declarations remain outside this change.

Static diff/scope checks passed. Exact final push/PR CI and the separate fresh
Pi review are recorded externally against the resulting documentation head;
this implementation record is not an independent approval. No local tests,
builds, installs, browser runs or benchmark execution occurred.
