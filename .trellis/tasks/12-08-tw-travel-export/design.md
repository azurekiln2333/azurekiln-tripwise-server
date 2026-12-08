# Design: calendar and print export

Planning only, 2026-12-08. Source audit: main `52d11b85ac47513b28cbe43013b9ecf04b67fae5`. Implement after T03 and the current integration/repair queue; recheck source anchors against that approved baseline.

## Boundary and existing behavior

`web/assets/app.js:953` exposes trip share/edit actions and `:1900` delegates public sharing to `TripShare.open`. `web/assets/share.js:69` builds an explicit public snapshot; it deliberately excludes bookings, confirmations, expenses, journals, members and account data. Keep that contract intact. Calendar download and private print preview are separate local outputs, never a new public share payload.

Use the existing trip page and native dialog. Add one named export action, a compact selection dialog, downloadable `.ics`, and a private printable preview. Retain every existing trip tab/action and the share dialog. No frontend dependency, PDF library, build step, external fetch or server-side export storage is needed.

Expected ownership: new `web/assets/trip-export.js` and `trip-export.css`, script/style references in `web/index.html`, minimal export-action wiring in `app.js`, focused node/VM tests and `e2e/travel-export.spec.js`. T03 owns temporal conversion; this child consumes its reviewed contract and must not invent a second zone resolver. T07 adds reminder records through the same export model when that feature lands.

## Selection and immutable input

`TripExport.open(trip, returnTo)` copies only the allowlisted fields below into a private, versioned in-memory model. Never pass the entire trip to JSON/URL/download serialization. No API write occurs; opening, downloading, printing or cancelling leaves the trip unchanged.

Selections:

- Inclusive first/last trip day; default the full valid trip range. Reject nonintegers, reversed bounds and indexes outside the trip.
- Activities included by default. Notes, bookings and reminders are separate unchecked opt-ins. The reminder option appears only when the installed T07 contract supplies reminder records.
- Explicit exclusion of an individual invalid/undated item is permitted in the preview; never silently drop it. Display selected/exportable counts before download.
- Trip title/destination, selected civil dates and the named time zone accompany the preview. No budgets, expense details, members, journal text, tokens, user IDs, provider settings, document numbers or booking confirmation numbers enter either output.

Allowlist: trip identity/title/destination/start/end/zone/revision time; activity identity/day index/title/time/type plus note only when selected; booking identity/title/provider/start/end plus note only when selected. The printable preview may show provider text, but no provider URL is navigated or fetched. Future reminder input is label/deadline/completion only.

Snapshot generation is invalidated on dialog close, account/base change or auth loss. Print DOM and object URLs are cleared on close/replacement; a delayed async result cannot repopulate another account's preview. A pending browser print operation must not require keeping the application session or source trip in a URL.

## Event and time contract

Export uses a pure event intermediate representation: `{uid, title, description?, start, end?, revisedAt}`. Date values are discriminated as civil DATE, floating local DATE-TIME, or UTC instant; do not infer their kind from the browser locale.

| Source | Calendar representation |
|---|---|
| Untimed activity on a valid trip day | `DTSTART;VALUE=DATE:YYYYMMDD`, exclusive `DTEND` on the next civil date |
| Timed activity with no selected trip zone | Floating local DATE-TIME, no `Z` or `TZID`; preview labels the missing zone |
| Timed activity with a trip zone | T03 resolves the civil date/time; serialize the resulting UTC instant with `Z` |
| Activity with no duration/end | Omit `DTEND` and `DURATION`; do not invent an hour-long booking |
| Booking with a valid stored instant | Preserve its instant; UTC output, destination-local display in the preview |
| Booking lacking a start or with malformed/end-before-start values | Identify the item as unexportable; require correction or explicit exclusion |
| Nonexistent local time or unresolved repeated local time | Use T03's explicit error/choice result; never use an automatic one-hour shift |

Day arithmetic advances Gregorian civil dates, not the browser's local midnight or elapsed 24-hour instants across DST. Trip day zero is `startDate`. A legacy activity outside the trip day range is identified in the preview and requires correction/exclusion. Invalid legacy text remains stored untouched.

T03 must expose one reviewed conversion contract that returns zero/one/multiple matching instants and an explicit choice for a fold. The exact JS signature is recorded in T03 before T04 implementation. Until that dependency exists, this document is not a claim that zone conversion has been implemented or verified.

## RFC 5545 serialization

Primary source: `https://www.rfc-editor.org/rfc/rfc5545.txt`, sections 3.1, 3.3.5, 3.3.11, 3.6.1, 3.8.4.7 and 3.8.7.2. The retrieved source is preserved externally as `travel-source-ical.txt`; content-line, text, UID and DTSTAMP sections were inspected on 2026-12-08.

- Emit `BEGIN:VCALENDAR`, fixed `PRODID`, `VERSION:2.0`, `CALSCALE:GREGORIAN`, selected `VEVENT` components and `END:VCALENDAR`, each separated by CRLF and with final CRLF. This is a downloaded snapshot; no scheduling `METHOD`, attendee, organizer, alarm or external attachment is added.
- Stable UID derives from the existing trip ID, item kind and item ID, using an injective escaped encoding with a fixed namespace. Never use a fresh random ID or export time. Scope the explicit demo namespace separately; test same item IDs in different trips and record kinds.
- Use the valid stored trip revision time for UTC `DTSTAMP`; unchanged source yields unchanged revision stamps. If a legacy revision is absent/invalid, use the captured export time and show the snapshot date. Do not promise that arbitrary calendar applications will update imported events identically.
- Escape TEXT backslash, semicolon, comma and normalized newlines. Remove disallowed control characters from exported text while preserving the original stored value. User text must never create a new property/component.
- Fold content lines to at most 75 UTF-8 octets excluding CRLF; continuation lines begin with one space that counts toward that line's limit. Split on Unicode code-point boundaries, never inside a UTF-8 sequence. Unfolding must reproduce the escaped logical line exactly.
- Format all-day ends exclusively. UTC values never carry a `TZID` parameter. Floating values never get a fake UTC suffix. UTC conversion avoids an incomplete generated `VTIMEZONE`.
- Download a UTF-8 Blob with `text/calendar;charset=utf-8`, a sanitized title-based filename ending in `.ics`, and no path separators/control characters. Revoke the object URL after the download action has consumed it and on replacement/close.

## Print behavior

Render the same allowlisted selection into a dedicated escaped DOM article in the current origin; do not modify the ordinary trip panels or copy private source objects into a public window. The preview names selected dates, time zone and selected categories. Empty days have an explicit empty row; selected activities are neither truncated nor omitted.

`@media print` shows only the private export article, hides navigation/dialog controls, uses readable high-contrast text and sensible page breaks, and supports multi-page output. `afterprint` and cancel/close restore normal state; subsequent normal-page interaction remains usable. In CI inspect print-media DOM/layout; the automated browser need not drive the OS print dialog.

## Validation and tests

| Case | Required assertion |
|---|---|
| Same export twice | Same UID set and source-derived revisions; original trip deeply unchanged |
| Chinese, supplementary code points, punctuation and CR/LF injection | Valid UTF-8, every physical line within limit, round-trip unfold/escape, no injected property |
| Last day / leap day / month and year rollover | Correct next civil date for exclusive all-day end |
| Browser zones differ from destination | Identical export instants/civil dates for the same chosen source zone |
| DST gap/fold | No silent shift; choice/error is visible and deterministic |
| Unchecked notes/bookings/reminders | No excluded text or identifiers anywhere in ICS or print DOM |
| Invalid/undated/outside-range item | Named validation state, no silent omission; exclusion is explicit |
| Largest allowed trip and long allowed text | No loss or truncated print output; actual byte counts remain bounded by the existing trip limit and serialization expansion |
| Account/base changes during async work | Old preview discarded; stale callback cannot restore it |

Tests-only regressions must fail for missing behavior through real reachable controls or real serializer output, rather than a missing import. Where a new pure module is required, use a test-first existing entry point or a minimal module seam without implementing the asserted behavior. Node tests use independent calendar fixtures/expected byte structure rather than only reparsing with the implementation under test. Playwright downloads/reads ICS and checks print-media output at 390/1280 light/dark, real server and explicit demo; preserve normal share/edit/navigation flows and fixture cleanup.

Rollback is a normal revert of this child after checking T07 consumers. It removes its new controls/modules without changing saved trip data or the public share snapshot contract.
