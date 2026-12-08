# PRD: Activity arrangement and overlaps

## Goal

Activity arrangement and overlaps for the existing Tripwise application. This is T05 of the user-authorized travel tools parent.

## Scope and acceptance

- Extend the current per-day timeline; keep add/edit/delete, catalogue suggestions and list access. Explicit drag/drop plus keyboard/touch move controls reorder within a day and across valid days without changing activity identity or dropping fields.
- Define stable persisted order and its interaction with existing chronological display before editing. Add optional duration/end time only where needed for overlap; no invented duration for untimed activities. Warnings describe actual overlap and do not prevent intentional overlapping plans.
- Tests: first/last item, cross-day move, equal times, untimed items, failed save restores view, repeated moves/restart, request validation, existing sorting contract. Playwright must use real controls without forced clicks and verify all activities remain available.

## Dependency and compatibility

Dependency: T03 time zones. Use the latest green integrated main. Preserve all existing trip/admin/share/AI functions and old client fields. Server and explicit demo behavior must match; never silently fall back to demo.

## Delivery gate

Tests-only genuine CI red followed by the smallest scoped fix/feature green; PostgreSQL and MySQL, four Playwright projects at 390/1280 light/dark, real fixture cleanup and docker-smoke. A different fresh Pi session reads the whole repository and final diff before bugs-only review. Coordinator merges only after that gate and exact-head CI, then verifies main and recycles the worktree. No local tests/build/install/browser.

## Planning status

This child has requirements and acceptance, not an implementation approval receipt or completed design. Before task start, finalize precise wire/data contracts and child design/implementation checklist against the then-current main. Parent design/roadmap/research apply.
