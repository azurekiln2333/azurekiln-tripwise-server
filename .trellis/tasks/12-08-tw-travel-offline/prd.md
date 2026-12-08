# PRD: Offline trip reading

## Goal

Offline trip reading for the existing Tripwise application. This is T09 of the user-authorized travel tools parent.

## Scope and acceptance

- Explicitly cache application assets and last-opened trip snapshots; show last-saved timestamp and offline read status. Offline editing/sync/queued mutations are outside this child.
- Do not cache authentication responses or bearer tokens in CacheStorage. Partition snapshots by connection identity and user; clear on logout/account/API-base changes and never expose the prior user's trip. Do not cache admin/private provider responses generically.
- Respect service-worker secure-context/scope rules and preserve existing explicit demo behavior. Unsupported contexts remain usable online/demo without a fake offline guarantee. Versioned asset update cannot strand older open pages.
- Playwright: open trip online, go offline/reload/read, return online refresh, logout and switch account/server without leakage. Test service-worker update plus old-cache cleanup, unavailable snapshot, storage failure, and both themes/widths.

## Dependency and compatibility

Dependency: Core tool contracts stable. Use the latest green integrated main. Preserve all existing trip/admin/share/AI functions and old client fields. Server and explicit demo behavior must match; never silently fall back to demo.

## Delivery gate

Tests-only genuine CI red followed by the smallest scoped fix/feature green; PostgreSQL and MySQL, four Playwright projects at 390/1280 light/dark, real fixture cleanup and docker-smoke. A different fresh Pi session reads the whole repository and final diff before bugs-only review. Coordinator merges only after that gate and exact-head CI, then verifies main and recycles the worktree. No local tests/build/install/browser.

## Planning status

`design.md` and `implement.md` now define account isolation, cache ownership, saved-copy transitions, updates and rollback. Final snapshot projection/schema and byte/count budgets remain to be bound after earlier trip tools integrate. This is planning, not implementation or approval evidence. Parent design/roadmap/research apply.
