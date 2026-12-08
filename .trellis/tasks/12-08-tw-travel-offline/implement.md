# Implement: offline trip reading

Planning only; finish active integrations, baseline repairs and stable trip tool fields first.

## Readiness

- [x] Audit connection/session generations and the same-origin static server.
- [x] Separate public shell caches from private scoped snapshots in `design.md`.
- [x] Define explicit saved-copy viewing, invalidation races, service-worker updates and retirement.
- [ ] Bind the final allowlisted trip projection/schema version after prior children land.
- [ ] Measure projected snapshot size and choose exact local byte/count budgets; record deterministic eviction order and boundary tests.
- [ ] Review the final design against latest green main and reserve shared API/app/static wiring ownership.

## Delivery sequence

1. Fresh Pi sol/max with explicit ultra-long context reads the complete repository/contracts/tests before writes. One worktree/branch, no nested agent, no local tests/build/install/browser.
2. Write genuine tests for identity-scoped snapshots, late writes, denied/deleted trips and storage failure. Prove behavior red in CI before implementation; do not count missing imports or fixture errors.
3. Implement bounded IndexedDB projections and narrow client lifecycle hooks. Preserve existing authentication/refresh behavior; push small conventional commits and inspect both SQL jobs.
4. Add real Playwright tests for online-save/offline-reload/read/reconnect plus two-account/two-tab races, all four projects and demo separation. Verify actual red behavior.
5. Implement explicit read-only view and coherent versioned shell/worker update behavior. Add manifest/static-serving changes only within the recorded scope. Verify browser cases, cleanup and Docker.
6. Exercise update/retirement and storage budget boundaries. Record limits, schema, cache ownership and rollback in the relevant specs and own records.
7. Freeze exact final SHA with clean worktree and local=remote=PR. Verify final push/PR PostgreSQL/MySQL/Chromium/docker-smoke, actual cleanup and accurate skipped-job reporting.
8. Another fresh Pi reviews the complete repository and final diff for bugs; fix accepted issues and obtain valid final approval. Coordinator then merges no-ff, verifies exact-main workflows, recycles the worktree and removes merged refs.

## Final evidence

- [ ] Same-user/base offline reload works; all cross-account/base and stale-result cases deny old data.
- [ ] No credential or private trip in CacheStorage; exact private projection in IndexedDB.
- [ ] All online features remain available and failed remote writes are never shown as saved.
- [ ] Old/new shell update, failed installation and retiring worker verified.
- [ ] Quota/budget/schema failures and unsupported contexts are explicit and preserve online use.
- [ ] Exact red/green/final CI, fresh independent review and main integration recorded.

All evidence lives under Temp; model errors trigger preservation and a new session with a full new read. No old reading credit or implementation self-approval.
