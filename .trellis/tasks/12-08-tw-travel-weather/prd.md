# PRD: Forecast coverage

## Goal

Forecast coverage for the existing Tripwise application. This is T06 of the user-authorized travel tools parent.

## Scope and acceptance

- Coordinates and zone are explicit/validated; no silent wrong-city lookup. Backend provider configuration and encrypted keys live in admin settings. No extra deployment environment variables.
- Show data provider, update time and actual forecast dates. Dates beyond provider coverage display that range directly; past dates are not presented as forecasts. Cached responses preserve observation/forecast time and stale state.
- Tests: boundary coordinates, trip partly outside coverage, DST/daily dates, timeout/429/bad shape/oversized response, cache expiration and cross-mode behavior. Playwright chooses a destination and sees exact dated daily values using a local deterministic provider stub.

## Dependency and compatibility

Dependency: T03 time zones. Use the latest green integrated main. Preserve all existing trip/admin/share/AI functions and old client fields. Server and explicit demo behavior must match; never silently fall back to demo.

## Delivery gate

Tests-only genuine CI red followed by the smallest scoped fix/feature green; PostgreSQL and MySQL, four Playwright projects at 390/1280 light/dark, real fixture cleanup and docker-smoke. A different fresh Pi session reads the whole repository and final diff before bugs-only review. Coordinator merges only after that gate and exact-head CI, then verifies main and recycles the worktree. No local tests/build/install/browser.

## Planning status

This child has requirements and acceptance, not an implementation approval receipt or completed design. Before task start, finalize precise wire/data contracts and child design/implementation checklist against the then-current main. Parent design/roadmap/research apply.
