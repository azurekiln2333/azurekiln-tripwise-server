# Travel tools evidence

Checked 2026-12-08 against main `2805d37102a88dacd86491a52b2e68528095eac2`. External retrieved source copies are under the existing Temp handoff; downloaded pages are not committed.

## Repository facts

- Trip tabs: `web/assets/app.js:58`; daily timeline: `:1085`; existing CNY/category expense view and per-person average: `:1184`; members: `:1273`.
- Expense storage currently has id/title/amount/category: `src/routes/trips.js:348`. Members accept names: `:451`. Existing route registration: `:469`.
- Explicit public snapshot fields and selection: `web/assets/share.js:69`. New export/offline features must not broaden that sharing payload.
- Admin settings groups, encrypted secret handling and sanitizers: `src/app-settings.js`; governing contract `.trellis/spec/backend/platform-auth-admin.md`.
- No existing ICS, service worker, multicurrency, forecast or drag-order implementation was found in the inspected application source. The existing timeline and share functions are present and must not be reimplemented as missing features.

## Primary sources retrieved successfully

The web search tool returned no usable result text. These official documents were then fetched directly read-only with HTTP 200, and relevant sections were inspected. No empty search response is treated as evidence.

| Topic | Source | Verified fact and design consequence |
|---|---|---|
| iCalendar | `https://www.rfc-editor.org/rfc/rfc5545.txt` | Content-line folding guidance is 75 octets, not JS character count; UTF-8 export must handle multi-byte text. Calendar escaping and event date/identity rules must be verified in the owning child. |
| Exchange rates | `https://frankfurter.dev/` | Current docs expose v2 rates with base/quotes/date filters and reference-rate metadata. These are reference rates, not live card/cash conversion quotes. Do not copy obsolete v1 assumptions. |
| Forecasts | `https://open-meteo.com/en/docs` | Current docs describe default 7-day and up-to-16-day forecast coverage, explicit timezone behavior and separate commercial usage configuration. UI must show actual returned date coverage. Do not assume a trip's full date range has forecasts. |
| Offline | `https://www.w3.org/TR/service-workers/` | Service workers and clients require secure contexts. Plain remote HTTP/file demo cannot be promised the same service-worker behavior as HTTPS. |

Provider selection is not an entitlement to a paid service. No subscription, account creation, credential, license acceptance or visibility change was performed. Recheck the relevant provider's actual terms and response contract during its child design; keys and business endpoints belong in admin settings, not `.env`.

## Required child research

- Currency minor-unit data and exact decimal bounds; immutable historical-rate semantics.
- Exact settlement search bounds and honest result labels; large participant sets must not produce an unproven optimality claim.
- IANA/DST temporal representation and ICS interoperability without changing existing civil dates.
- Official emergency-contact sources and checked date for each published jurisdiction; no inferred numbers or medical/legal advice.
- Map provider tile/proxy/cache/license/attribution requirements and no-new-dependency implementation feasibility.
- Offline account/base invalidation and service-worker update behavior under the existing static-hosting/CSP contract.
