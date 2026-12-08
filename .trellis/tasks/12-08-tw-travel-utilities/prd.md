# PRD: Travel utilities

## Goal

Travel utilities for the existing Tripwise application. This is T08 of the user-authorized travel tools parent.

## Scope and acceptance

- New light tools view with unit conversion and tip calculation using validated finite decimal input; keyboard and mobile input supported. Unit definitions and rounding are explicit.
- Phrase/contact data is a finite curated catalogue with locale/country coverage and source/check date. Official government/service sources must be checked before publishing emergency numbers; do not generate or infer them. No claim of global completeness.
- Tests: inverse conversions, negative/large/invalid values, percent and split rounding, escaping/search, unknown country and data-source presence. Playwright performs representative conversions, selects a country and finds a reviewed phrase/contact in demo with no network.

## Dependency and compatibility

Dependency: Integrated baseline. Use the latest green integrated main. Preserve all existing trip/admin/share/AI functions and old client fields. Server and explicit demo behavior must match; never silently fall back to demo.

## Delivery gate

Tests-only genuine CI red followed by the smallest scoped fix/feature green; PostgreSQL and MySQL, four Playwright projects at 390/1280 light/dark, real fixture cleanup and docker-smoke. A different fresh Pi session reads the whole repository and final diff before bugs-only review. Coordinator merges only after that gate and exact-head CI, then verifies main and recycles the worktree. No local tests/build/install/browser.

## Planning status

This child has requirements and acceptance, not an implementation approval receipt or completed design. Before task start, finalize precise wire/data contracts and child design/implementation checklist against the then-current main. Parent design/roadmap/research apply.
