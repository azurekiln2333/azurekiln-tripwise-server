# PRD: Currency and dated conversion

## Goal

Currency and dated conversion for the existing Tripwise application. This is T01 of the user-authorized travel tools parent.

## Scope and acceptance

- Existing expenses and budgets remain CNY when no new fields exist; existing amount fields and old client requests keep their meaning. Existing records are not repriced when a rate refreshes.
- User chooses supported original currency; show original amount, base amount, conversion rate and source date. Store the applied rate with the expense. Decimal conversion/rounding is deterministic and currencies with 0/2/3 minor digits have boundary tests.
- Currency/rate providers are configured in admin, fetched by the backend with bounded timeout/response/cache; no browser third-party fetch, secret or arbitrary user URL. A failed refresh uses a prior valid rate with its date; no-cache failure is explicit and saving an invented conversion is rejected. Same-currency expense needs no provider.
- Tests: unchanged legacy CNY requests; two currencies and rounding boundaries; invalid amount/currency/rate; provider bad JSON/timeout; stale cache; restart; user isolation; original/base totals and delete recalculate correctly. Playwright adds an expense, refreshes the page and sees preserved conversion in all four projects and demo.

## Dependency and compatibility

Dependency: Integrated baseline. Use the latest green integrated main. Preserve all existing trip/admin/share/AI functions and old client fields. Server and explicit demo behavior must match; never silently fall back to demo.

## Delivery gate

Tests-only genuine CI red followed by the smallest scoped fix/feature green; PostgreSQL and MySQL, four Playwright projects at 390/1280 light/dark, real fixture cleanup and docker-smoke. A different fresh Pi session reads the whole repository and final diff before bugs-only review. Coordinator merges only after that gate and exact-head CI, then verifies main and recycles the worktree. No local tests/build/install/browser.

## Planning status

This child has requirements and acceptance, not an implementation approval receipt or completed design. Before task start, finalize precise wire/data contracts and child design/implementation checklist against the then-current main. Parent design/roadmap/research apply.
