# PRD: Payer shares and settlement

## Goal

Payer shares and settlement for the existing Tripwise application. This is T02 of the user-authorized travel tools parent.

## Scope and acceptance

- Keep current member name list and existing expense CRUD. Add stable participant references for allocations so rename/removal cannot silently move historical debt. A removed participant remains named in historical allocations and can be settled.
- Payer and participants are explicit on new allocations; support equal and explicit amount splits in the trip base currency. Validate sum of shares equals expense amount in integer minor units, with deterministic remainder assignment. Legacy expenses remain visibly unallocated until assigned.
- Net balances sum to zero. Suggested transfers preserve balances and never create or record an actual payment automatically. State whether a transfer plan is proven minimum or only reduced; never label a greedy result as a proven global minimum. Exact-search limits and behavior must be designed/tested before implementation.
- Tests: 0/1/many people, duplicate names, payer excluded from recipients, rounding, add/delete expense, member rename/removal, invalid allocation rollback, restart and cross-user access. Playwright records a payer/split and verifies who owes whom without removing the current budget/category views.

## Dependency and compatibility

Dependency: T01 currency. Use the latest green integrated main. Preserve all existing trip/admin/share/AI functions and old client fields. Server and explicit demo behavior must match; never silently fall back to demo.

## Delivery gate

Tests-only genuine CI red followed by the smallest scoped fix/feature green; PostgreSQL and MySQL, four Playwright projects at 390/1280 light/dark, real fixture cleanup and docker-smoke. A different fresh Pi session reads the whole repository and final diff before bugs-only review. Coordinator merges only after that gate and exact-head CI, then verifies main and recycles the worktree. No local tests/build/install/browser.

## Planning status

This child has requirements and acceptance, not an implementation approval receipt or completed design. Before task start, finalize precise wire/data contracts and child design/implementation checklist against the then-current main. Parent design/roadmap/research apply.
