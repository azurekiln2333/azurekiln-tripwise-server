# Time-zone conversion and civil-date research

Planning evidence checked 2026-12-09 CST against main `77d532ab02ad9cf96a22f34748c8313c2dc96f6e`. No runtime change, dependency, migration or passing test is claimed. Complete the accepted ordinary-trip date repair before binding T03 implementation to an integrated baseline.

## Repository boundaries

`src/routes/trips.js:69` parses dates into Date values. Creation serializes `YYYY-MM-DD`; ordinary update currently assigns parsed values directly. Admin update separately normalizes and checks the combined range. Complete this known baseline repair once; T03 must not create an incompatible second parser. Activities retain civil `dayIndex`/optional `time`, while bookings have separate start/end values. None is interchangeable with another temporal kind.

Explicit demo behavior lives in `web/assets/api.js`. `src/store/rows.js` persists the trip document; additive zone/occurrence fields require serialization/restart tests rather than a new table by default. T04 calendar, T05 timeline, T06 forecast and T07 reminders need one reviewed temporal boundary.

## Checked primary sources

- ECMA-402, 13th edition, sections 6.5 and 11.1.2: `https://402.ecma-international.org/13.0/`. DateTimeFormat accepts named and numeric-offset identifiers; omission selects the host zone. Constructor success alone does not establish this product's named-IANA-zone requirement, and omission cannot implement an intentionally unzoned trip.
- TC39 Temporal, sections 11.1.11–11.1.13: `https://tc39.es/proposal-temporal/`. Civil date/time resolution can have zero or multiple candidates; explicit earlier/later/reject disambiguation distinguishes them. This semantic reference does not prove Temporal exists in the pinned application runtimes.
- IANA theory, scope/accuracy/interface: `https://data.iana.org/time-zones/theory.html`. Rules can have more than two changes per year; government changes can invalidate future predictions, and pre-1970 accuracy is not guaranteed everywhere. Two-offset and one-hour-transition assumptions are insufficient for a general resolver.
- Node 24 internationalization: `https://nodejs.org/download/release/v24.22.0/docs/api/intl.html`. Intl depends on ICU and its build/data options. Verify capabilities in the real image/browser CI, not on the developer machine.

## Proposed application contracts

These are design inputs, not existing APIs. Bind exact fields and behavior in `design.md` before implementation.

- Add optional named `timeZone` to a trip: missing means legacy/unzoned, null clears, omission in a partial write preserves. Validate type, length and supported named identifier. Do not infer it from destination text, locale or numeric offset; do not store a localized display name.
- Civil dates/day indexes/activity wall times remain authoritative. Changing or clearing a zone does not move those values or booking instants. Current local time is display-only. Preserve unrelated list filters and existing date behavior.
- Provide a pure `resolveLocal({ date, time, timeZone, choice })` boundary returning `floating`, `unique`, `ambiguous`, `nonexistent`, `unsupported` or `invalid`. Unique results include UTC instant/offset; ambiguous results include ordered candidates and require an explicit occurrence. Final field spelling remains a design gate.
- Unzoned times stay floating. Nonexistent times require correction, never automatic forward movement. Repeated times show candidate offsets and persist the selected occurrence with the date/time/zone it applies to. Unrelated title/note edits retain the choice; date/time/zone changes invalidate stale metadata.
- Legacy ambiguous times remain readable/editable. Only an operation needing an instant, such as export, asks for a choice. Do not block unrelated legacy writes or silently select the first offset.
- Re-resolve future dates under current rule data while retaining original wall-time intent. If stored candidate metadata no longer matches, show the changed mapping and require a new choice before instant-dependent work.
- Validate the prospective trip and 4 MiB limit before live mutation. Authorization, effective dates and choice metadata must still match after any async step. Server and demo expose the same explicit outcomes.

## Resolver selection gate

No dependency or runtime upgrade is authorized by this research. Choose a resolver supported by the pinned Node, actual Chromium projects and offline demo, and document its supported date/zone range before task activation.

Native Temporal requires CI evidence of availability without flags in every supported context and a defined supported fallback. An Intl resolver requires a complete candidate-offset enumeration argument for its declared domain, exact candidate round-tripping with explicit zone/calendar/numbering options, and a bound for the largest trip. Sampling midnight, fixed-point iteration or assuming one-hour transitions is not a completeness proof. Unsupported capability must not masquerade as UTC or a nonexistent local time. Do not copy an unreviewed polyfill into the repository to avoid dependency authorization.

## Independent CI evidence required

- Date-normalization/effective-range baseline regressions remain passing; unrelated legacy request acceptance stays unchanged.
- Leap-day/month/year arithmetic, opposite UTC offsets, unzoned records, aliases, rejected numeric offsets and invalid-zone rollback.
- Gap/fold, non-hour transition and a skipped civil day with independently sourced expected instants; the resolver cannot generate its own sole oracle.
- Browser and trip zones differ: edit/reload preserves dates and selected occurrence in all 390/1280 light/dark projects, server and explicit demo.
- Supported contexts agree on candidate ordering; capability/rule mismatch invalidates stale occurrence metadata predictably.
- Current-time display, hidden-page timer cleanup, logout/base switch, SQL restart, owner isolation, existing booking/manual editing/share/AI and calendar-consumer agreement.

The resolver and exact mutation contract remain planning gates. No local capability probe/test/build ran. Delivery requires genuine CI red/green evidence and fresh Pi full-repository/final-diff review.
