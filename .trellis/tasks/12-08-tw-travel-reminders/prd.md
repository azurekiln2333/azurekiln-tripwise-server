# PRD: Documents and departure reminders

## Goal

Documents and departure reminders for the existing Tripwise application. This is T07 of the user-authorized travel tools parent.

## Scope and acceptance

- Store only user-entered document label/expiry and reminder title/due time/completion; document number/upload/OCR is outside this child. Existing todos and bookings remain available.
- Show approaching/expired dates without claiming legal entry eligibility. Check-in/reminder times use explicit zones. Export selected reminders through T04. No promise of background push or email delivery; this child is an in-app list plus calendar export.
- Tests: date-only expiration, timezone boundary, complete/reopen, delete, restart, non-owner access and privacy exclusions. Playwright creates a reminder, marks it complete and exports the selected item in server and demo modes.

## Dependency and compatibility

Dependency: T03 time zones and T04 export. Use the latest green integrated main. Preserve all existing trip/admin/share/AI functions and old client fields. Server and explicit demo behavior must match; never silently fall back to demo.

## Delivery gate

Tests-only genuine CI red followed by the smallest scoped fix/feature green; PostgreSQL and MySQL, four Playwright projects at 390/1280 light/dark, real fixture cleanup and docker-smoke. A different fresh Pi session reads the whole repository and final diff before bugs-only review. Coordinator merges only after that gate and exact-head CI, then verifies main and recycles the worktree. No local tests/build/install/browser.

## Planning status

This child has requirements and acceptance, not an implementation approval receipt or completed design. Before task start, finalize precise wire/data contracts and child design/implementation checklist against the then-current main. Parent design/roadmap/research apply.
