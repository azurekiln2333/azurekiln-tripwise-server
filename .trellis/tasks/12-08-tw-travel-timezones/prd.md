# PRD: Civil dates and time zones

## Goal

Civil dates and time zones for the existing Tripwise application. This is T03 of the user-authorized travel tools parent.

## Scope and acceptance

- Add an optional validated IANA zone; no guessing a zone from a free-text destination. Existing date-only `startDate`/`endDate` and activity day indexes remain civil dates. Untimed activities remain untimed.
- Display destination local time and zone. Timed activity editing uses its trip zone, independent of browser zone. DST gaps/folds require a documented deterministic user-visible choice; no silent one-hour move.
- Tests: invalid zones, same-day dates in opposite UTC offsets, DST change, leap day, no zone, old records and explicit demo. Playwright edits and reloads a trip under different browser time zones without shifting its dates.

## Dependency and compatibility

Dependency: Integrated baseline. Use the latest green integrated main. Preserve all existing trip/admin/share/AI functions and old client fields. Server and explicit demo behavior must match; never silently fall back to demo.

## Delivery gate

Tests-only genuine CI red followed by the smallest scoped fix/feature green; PostgreSQL and MySQL, four Playwright projects at 390/1280 light/dark, real fixture cleanup and docker-smoke. A different fresh Pi session reads the whole repository and final diff before bugs-only review. Coordinator merges only after that gate and exact-head CI, then verifies main and recycles the worktree. No local tests/build/install/browser.

## Planning status

This child has requirements and acceptance, not an implementation approval receipt or completed design. Before task start, finalize precise wire/data contracts and child design/implementation checklist against the then-current main. Parent design/roadmap/research apply.
