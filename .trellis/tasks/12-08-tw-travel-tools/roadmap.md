# Travel tools roadmap

## Audited baseline and delivery rules

Audit: main `2805d37102a88dacd86491a52b2e68528095eac2`, 2026-12-08. This is a plan, not implemented functionality. Finish the active four-target/plan-chat integrations and accepted defect repairs first; every child then uses the latest green main.

Existing features to preserve: home/list filtering, trip CRUD, daily activities and timeline, todo, packing/templates, CNY budget and expenses, bookings, journal, members, catalogue/favorites, AI generation/chat, explicit public snapshot sharing, export entries, admin and connection modes. Evidence: `web/assets/app.js:58`, `:1085`, `:1184`, `:1273`; `src/routes/trips.js:348`, `:451`, `:469`; `web/assets/share.js:69`. Existing timeline/share are extended only by the child that owns the requested addition.

Each row becomes one child task, branch/worktree and PR. Each has a fresh full-repository Pi implementation read, genuine CI red then green evidence, four-project Playwright coverage when UI changes, and a different fresh full-repository bugs-only review. All Pi prompts explicitly require **超长上下文 / newapi/gpt-6.1-sol / thinking max**. Main integration, exact-main CI, recycler cleanup and branch deletion remain coordinator work.

All UI uses existing tokens, compact radii, borders, accessible native controls and Chinese copy. Preserve the existing layout and actions; add the specific requested controls where they belong. Real server and explicit offline demo must expose the same tool contract. Never silently substitute demo values in server mode.

## Ordered children

| ID / child slug | Priority and type | User outcome | Depends on |
|---|---|---|---|
| T01 `tw-travel-currency` | P1, extend budget | Record original currency and a dated conversion into a trip base currency | Integrated baseline |
| T02 `tw-travel-settlement` | P1, extend members/expenses | Record payer and shares, see exact balances and suggested transfers | T01 |
| T03 `tw-travel-timezones` | P1, extend trip/activity | Show a chosen destination time zone and current local time without moving existing civil dates | Integrated baseline |
| T04 `tw-travel-export` | P1, add export | Download calendar events and print a readable trip sheet | T03 |
| T05 `tw-travel-arrangement` | P2, extend existing timeline | Reorder within/across days with touch and keyboard alternatives; see overlapping timed activities | T03 |
| T06 `tw-travel-weather` | P2, new destination tool | See dated forecast coverage for selected coordinates and trip dates | T03 |
| T07 `tw-travel-reminders` | P2, extend checklist | Track document validity/check-in deadlines and export selected reminders | T03, T04 |
| T08 `tw-travel-utilities` | P2, new utilities view | Use unit/tip conversion, reviewed travel phrases and source-dated emergency contacts | Integrated baseline |
| T09 `tw-travel-offline` | P2, extend explicit offline support | Read previously opened trips offline with clear saved time and account separation | Core tool contracts stable |
| T10 `tw-travel-maps` | P3, new map view | View explicitly located activities by day while preserving the usable list | T05; provider/CSP design checked |

T01/T03/T08 can start independently after active integrations. T02 follows T01; T04/T05/T06 follow T03; T07 follows T04. T09 includes all shipped trip fields. T10 lands last because provider licensing, attribution, proxy and CSP need explicit evidence. Do not have parallel children edit the same `app.js`, `api.js` or shared trip routes without coordinator serialization.

## Independent acceptance contracts

### T01 — currency and dated conversion

- Existing expenses and budgets remain CNY when no new fields exist; existing amount fields and old client requests keep their meaning. Existing records are not repriced when a rate refreshes.
- User chooses supported original currency; show original amount, base amount, conversion rate and source date. Store the applied rate with the expense. Decimal conversion/rounding is deterministic and currencies with 0/2/3 minor digits have boundary tests.
- Currency/rate providers are configured in admin, fetched by the backend with bounded timeout/response/cache; no browser third-party fetch, secret or arbitrary user URL. A failed refresh uses a prior valid rate with its date; no-cache failure is explicit and saving an invented conversion is rejected. Same-currency expense needs no provider.
- Tests: unchanged legacy CNY requests; two currencies and rounding boundaries; invalid amount/currency/rate; provider bad JSON/timeout; stale cache; restart; user isolation; original/base totals and delete recalculate correctly. Playwright adds an expense, refreshes the page and sees preserved conversion in all four projects and demo.

### T02 — payer, shares and settlement

- Keep current member name list and existing expense CRUD. Add stable participant references for allocations so rename/removal cannot silently move historical debt. A removed participant remains named in historical allocations and can be settled.
- Payer and participants are explicit on new allocations; support equal and explicit amount splits in the trip base currency. Validate sum of shares equals expense amount in integer minor units, with deterministic remainder assignment. Legacy expenses remain visibly unallocated until assigned.
- Net balances sum to zero. Suggested transfers preserve balances and never create or record an actual payment automatically. State whether a transfer plan is proven minimum or only reduced; never label a greedy result as a proven global minimum. Exact-search limits and behavior must be designed/tested before implementation.
- Tests: 0/1/many people, duplicate names, payer excluded from recipients, rounding, add/delete expense, member rename/removal, invalid allocation rollback, restart and cross-user access. Playwright records a payer/split and verifies who owes whom without removing the current budget/category views.

### T03 — civil dates and time zones

- Add an optional validated IANA zone; no guessing a zone from a free-text destination. Existing date-only `startDate`/`endDate` and activity day indexes remain civil dates. Untimed activities remain untimed.
- Display destination local time and zone. Timed activity editing uses its trip zone, independent of browser zone. DST gaps/folds require a documented deterministic user-visible choice; no silent one-hour move.
- Tests: invalid zones, same-day dates in opposite UTC offsets, DST change, leap day, no zone, old records and explicit demo. Playwright edits and reloads a trip under different browser time zones without shifting its dates.

### T04 — calendar and print export

- Preserve existing snapshot share flow and all export controls. Add downloadable UTF-8 ICS and print styles for the selected trip/day range. User chooses whether notes/bookings/reminders are included; private details are not injected into public sharing.
- Calendar events have stable identities, valid escaping/folding, appropriate civil/all-day versus timed semantics, and a valid time-zone representation. Re-exporting the same item does not create an unrelated identity. Export does not change the stored trip.
- Tests: Chinese and multi-byte line folding, CR/LF/backslash/comma/semicolon, no dates/no times, end boundary, selected range, DST, large allowed trip and exclusion of private/credential fields. Playwright downloads/reads ICS and verifies print-mode content at 390/1280 light/dark.

### T05 — arrangement and overlap

- Extend the current per-day timeline; keep add/edit/delete, catalogue suggestions and list access. Explicit drag/drop plus keyboard/touch move controls reorder within a day and across valid days without changing activity identity or dropping fields.
- Define stable persisted order and its interaction with existing chronological display before editing. Add optional duration/end time only where needed for overlap; no invented duration for untimed activities. Warnings describe actual overlap and do not prevent intentional overlapping plans.
- Tests: first/last item, cross-day move, equal times, untimed items, failed save restores view, repeated moves/restart, request validation, existing sorting contract. Playwright must use real controls without forced clicks and verify all activities remain available.

### T06 — forecast coverage

- Coordinates and zone are explicit/validated; no silent wrong-city lookup. Backend provider configuration and encrypted keys live in admin settings. No extra deployment environment variables.
- Show data provider, update time and actual forecast dates. Dates beyond provider coverage display that range directly; past dates are not presented as forecasts. Cached responses preserve observation/forecast time and stale state.
- Tests: boundary coordinates, trip partly outside coverage, DST/daily dates, timeout/429/bad shape/oversized response, cache expiration and cross-mode behavior. Playwright chooses a destination and sees exact dated daily values using a local deterministic provider stub.

### T07 — documents and departure reminders

- Store only user-entered document label/expiry and reminder title/due time/completion; document number/upload/OCR is outside this child. Existing todos and bookings remain available.
- Show approaching/expired dates without claiming legal entry eligibility. Check-in/reminder times use explicit zones. Export selected reminders through T04. No promise of background push or email delivery; this child is an in-app list plus calendar export.
- Tests: date-only expiration, timezone boundary, complete/reopen, delete, restart, non-owner access and privacy exclusions. Playwright creates a reminder, marks it complete and exports the selected item in server and demo modes.

### T08 — utilities

- New light tools view with unit conversion and tip calculation using validated finite decimal input; keyboard and mobile input supported. Unit definitions and rounding are explicit.
- Phrase/contact data is a finite curated catalogue with locale/country coverage and source/check date. Official government/service sources must be checked before publishing emergency numbers; do not generate or infer them. No claim of global completeness.
- Tests: inverse conversions, negative/large/invalid values, percent and split rounding, escaping/search, unknown country and data-source presence. Playwright performs representative conversions, selects a country and finds a reviewed phrase/contact in demo with no network.

### T09 — offline reading

- Explicitly cache application assets and last-opened trip snapshots; show last-saved timestamp and offline read status. Offline editing/sync/queued mutations are outside this child.
- Do not cache authentication responses or bearer tokens in CacheStorage. Partition snapshots by connection identity and user; clear on logout/account/API-base changes and never expose the prior user's trip. Do not cache admin/private provider responses generically.
- Respect service-worker secure-context/scope rules and preserve existing explicit demo behavior. Unsupported contexts remain usable online/demo without a fake offline guarantee. Versioned asset update cannot strand older open pages.
- Playwright: open trip online, go offline/reload/read, return online refresh, logout and switch account/server without leakage. Test service-worker update plus old-cache cleanup, unavailable snapshot, storage failure, and both themes/widths.

### T10 — map by day

- Use explicit validated activity coordinates and retain day/list selection. No silent geocoding of private notes or automatic disclosure of trip contents to a provider.
- Admin selects supported map data source; keys are server-side, attribution remains visible, and provider usage/license/cache policies are recorded. Review tile proxy limits and CSP without opening arbitrary third-party connections. No new package dependency without the required explicit user decision; design against the existing dependency constraint.
- Tests: invalid/wrapped coordinates, missing location, selected day, duplicate coordinates, provider errors/cache bounds and no credentials in public payload. Playwright verifies day filtering, accessible list fallback and all existing actions with an isolated local tile/data fixture.

## Completion evidence

Each child report names exact final SHA, PR, genuine red/green runs, final push/PR jobs, four browser projects, fixture cleanup, fresh review report and main integration run. Parent closes only when all ten accepted contracts and retained-feature checks pass; planning artifacts are not delivery evidence.
