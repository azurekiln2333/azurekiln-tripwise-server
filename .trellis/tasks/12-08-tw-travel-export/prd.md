# PRD: Calendar and print export

## Goal

Calendar and print export for the existing Tripwise application. This is T04 of the user-authorized travel tools parent.

## Scope and acceptance

- Preserve existing snapshot share flow and all export controls. Add downloadable UTF-8 ICS and print styles for the selected trip/day range. User chooses whether notes/bookings/reminders are included; private details are not injected into public sharing.
- Calendar events have stable identities, valid escaping/folding, appropriate civil/all-day versus timed semantics, and a valid time-zone representation. Re-exporting the same item does not create an unrelated identity. Export does not change the stored trip.
- Tests: Chinese and multi-byte line folding, CR/LF/backslash/comma/semicolon, no dates/no times, end boundary, selected range, DST, large allowed trip and exclusion of private/credential fields. Playwright downloads/reads ICS and verifies print-mode content at 390/1280 light/dark.

## Dependency and compatibility

Dependency: T03 time zones. Use the latest green integrated main. Preserve all existing trip/admin/share/AI functions and old client fields. Server and explicit demo behavior must match; never silently fall back to demo.

## Delivery gate

Tests-only genuine CI red followed by the smallest scoped fix/feature green; PostgreSQL and MySQL, four Playwright projects at 390/1280 light/dark, real fixture cleanup and docker-smoke. A different fresh Pi session reads the whole repository and final diff before bugs-only review. Coordinator merges only after that gate and exact-head CI, then verifies main and recycles the worktree. No local tests/build/install/browser.

## Planning status

The calendar/print contracts and execution checklist are recorded in `design.md` and `implement.md`. Implementation remains pending the integrated baseline and T03's reviewed civil-time resolver signature. Bind that dependency and recheck source ownership before dispatch; no product delivery or CI approval is claimed. Parent design/roadmap/research apply.
