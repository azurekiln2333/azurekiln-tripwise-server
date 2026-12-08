# Design: travel tools

## Boundaries

Use the existing CommonJS SQL-backed service and unbuilt vanilla web application. Preserve API envelopes, existing serialized trip fields and routes consumed by other clients. New fields are additive with explicit defaults for records missing them. Do not implement the roadmap as a new framework or replace the existing trip interface.

Each child owns its narrow backend module, route registration, frontend view/action, explicit demo equivalent, tests and spec updates. The coordinator serializes work on `src/routes/trips.js`, `web/assets/app.js`, `web/assets/api.js` and shared CSS. New pure validation/calculation modules are allowed when they remove duplication between real behavior and tests; do not put production logic only into a test helper.

The parent roadmap defines requirements, not final per-child wire signatures. Each child design must fix request/response fields, default/missing/null behavior, status codes, caps, decimal/date semantics and migration before its implementation starts. Reuse existing record helpers and commit-before-response; enforce the existing trip/payload caps prospectively, before mutating live state.

## Data contracts

- Currency: preserve legacy `expense.amount` and budget meaning; add explicit original/base metadata. Persist applied rate/date rather than recomputing history on read. Use bounded integer-minor-unit/decimal operations, with validated conversion across supported currency scales.
- Settlement: retain `members: string[]` for existing clients. Design additive stable allocation identities; store allocations separately from display names. Historic references survive member renaming/removal. Do not assign old expenses to arbitrary payers.
- Time: preserve civil date strings, day indexes and untimed items. Zone identifiers are validated; timestamps and local date/time pairs are not interchangeable. Calendar export and forecast use the same documented temporal model.
- Reminders: minimal label/date/time/completion metadata. Do not add document scans, numbers or claims about admission/visa rules.
- Offline: explicit account/base partition plus snapshot schema version; no general-purpose API cache. Read-only snapshot invalidation follows logout and connection changes.

Every data extension must survive SQL serialization, flush and restart on PostgreSQL and MySQL. Read/write compatibility with omitted new fields and explicit demo migration is part of each child's tests.

## Providers

Business settings stay in admin/database; encrypted secret values use existing secretbox/sanitization. The browser calls same-origin application APIs. A provider adapter has a bounded timeout, response size, accepted schema, cache key/expiry and finite error classification. User-controlled inputs cannot become arbitrary fetch URLs. Do not log keys, raw provider bodies or private itinerary content.

Provider-specific license, API shape and date coverage need current primary-source checks when that child is implemented. `research.md` records the initial verified sources. Provider failures cannot silently synthesize rates, forecasts or map positions. UI renders exact coverage/update dates from validated metadata.

## Frontend integration

Extend the existing budget, members, plan and todo areas only for their owned additions. Utilities/map/offline controls need named requirements and should remain small. Use current MD3 tokens and touch targets; no visual redesign, feature removal, framework or build pipeline. Every new path has loading, empty, validation and recoverable error states without disturbing the current dialog focus behavior.

Demo tools use deterministic local data marked as demo, including provider dates. Server mode never falls back to demo on error. Keep AI/chat editing, sharing selection, filters and list access unchanged unless the owning child requirement explicitly extends them.

## Validation and integration

CI-only tests: real SQL mutations and restart; local mock provider servers in CI; node tests for decimals/dates/calculation, plus Playwright at 390/1280 and light/dark. Regression commits must fail for the requested missing behavior, not imports or an invalid fixture. Preserve shared graceful shutdown, unconditional cleanup verification and image publication dependency.

Each PR must merge the approved latest green main, resolve documented ownership conflicts, rerun final exact-head push/PR CI and receive a fresh full-repository bug review. Coordinator merges no-ff, verifies exact-main workflows, then recycles the worktree and removes merged branches. Rollback uses revert commits; no main history rewriting.
