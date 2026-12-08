# PRD: Map activities by day

## Goal

Map activities by day for the existing Tripwise application. This is T10 of the user-authorized travel tools parent.

## Scope and acceptance

- Use explicit validated activity coordinates and retain day/list selection. No silent geocoding of private notes or automatic disclosure of trip contents to a provider.
- Admin selects supported map data source; keys are server-side, attribution remains visible, and provider usage/license/cache policies are recorded. Review tile proxy limits and CSP without opening arbitrary third-party connections. No new package dependency without the required explicit user decision; design against the existing dependency constraint.
- Tests: invalid/wrapped coordinates, missing location, selected day, duplicate coordinates, provider errors/cache bounds and no credentials in public payload. Playwright verifies day filtering, accessible list fallback and all existing actions with an isolated local tile/data fixture.

## Dependency and compatibility

Dependency: T05 arrangement and provider policy review. Use the latest green integrated main. Preserve all existing trip/admin/share/AI functions and old client fields. Server and explicit demo behavior must match; never silently fall back to demo.

## Delivery gate

Tests-only genuine CI red followed by the smallest scoped fix/feature green; PostgreSQL and MySQL, four Playwright projects at 390/1280 light/dark, real fixture cleanup and docker-smoke. A different fresh Pi session reads the whole repository and final diff before bugs-only review. Coordinator merges only after that gate and exact-head CI, then verifies main and recycles the worktree. No local tests/build/install/browser.

## Planning status

This child has requirements and acceptance, not an implementation approval receipt or completed design. Before task start, finalize precise wire/data contracts and child design/implementation checklist against the then-current main. Parent design/roadmap/research apply.
