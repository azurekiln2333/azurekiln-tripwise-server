# Design: offline trip reading

Planning only, 2026-12-08. Recheck against the integrated baseline after the other trip tool contracts settle. This design extends remote-trip reading; the existing explicit demo remains a separate data source.

## Existing boundaries

`web/assets/api.js:87` owns connection state; `:107` partitions sessions by mode/base; `:115` probes the service; `:199` clears credentials. Its session, auth and connection generations reject stale results after logout, re-login or server change. `src/static.js` serves the unbuilt web shell with same-origin CSP and explicit HTML/asset cache policy. Do not introduce a second authentication store or generic API response cache.

Own new `web/sw.js`, manifest/icon references using existing assets, `web/assets/offline.js`, a small dedicated offline read view and focused tests. Minimal hooks in `api.js`/`app.js` report confirmed identity, invalidation and successful owned-trip reads. Static-serving changes are limited to the service-worker/manifest contract and tests; no weakening of CSP or arbitrary external caching. Coordinator serializes shared-file edits.

## Two stores with distinct purposes

1. CacheStorage holds an explicit versioned allowlist of public application shell assets only. It never contains an API response, request with Authorization, authentication callback, token, admin page/data, provider response, arbitrary cross-origin resource or private trip JSON.
2. IndexedDB holds versioned, explicitly projected read-only trip snapshots and a nonsecret account/server scope record. It contains no access/refresh token, secretbox data, provider key, session envelope or arbitrary API response.

Snapshot record: `{schemaVersion, scopeId, tripId, savedAt, sourceUpdatedAt, trip}`. `trip` is an allowlist of shipped fields required by the read view, including the accepted currency/time/reminder contracts, with nested fields explicitly projected. Preserve booking details only in this private account-scoped store; none enter the public shell cache or public share URLs. Reject unknown schema versions and malformed records without rendering their text as HTML.

`scopeId` binds the canonical configured API base and authenticated stable user ID to a random local scope epoch. URL normalization must preserve meaningful path prefixes while rejecting embedded credentials/fragments; do not identify a service by hostname alone. Demo is separately namespaced and cannot be selected as a remote snapshot. Same-user token refresh does not rotate the scope. Logout, actual user/base change, explicit demo transition and authoritative auth rejection invalidate the old scope before another result can render.

## Session and cross-tab lifecycle

The API client exposes a narrow token-free notification for confirmed identity and invalidation. An ordinary page reload on the same connection may recover its prior offline scope when the existing session store still names the same user/base; it does not fabricate a live `TW` session or bypass online authorization. Initial `connect` clearing its in-memory session is not itself an account change. Explicitly changing the base or logging out invalidates the remembered scope synchronously before network work.

Every snapshot request/write captures the scope epoch and client generations. Recheck before writing and before rendering. Queue deletion after an invalidation, reject older writes even if their response arrived later, and broadcast invalidation to other tabs. Persist the epoch/revocation marker independently of a successful large snapshot write. On reload, a scope marked revoked is never eligible for reading. If persistent invalidation fails, disable offline reading for that scope and clear its in-memory access immediately; an error must not restore the logged-out preview.

Clearing an old scope purges its snapshots and metadata. Switching back later requires a new successful authenticated online read; an old cached account cannot reappear merely by choosing its base. Keep the existing session store's fallback behavior, but do not claim durable offline availability when IndexedDB or required scope persistence fails.

## Read/write transition contract

| State / event | Behavior |
|---|---|
| Successful authenticated trip GET | Project and save a snapshot only if the captured identity is still current; report saved time after transaction completion |
| Transport unavailable or service offline | Offer explicit saved-trip reading for the eligible scope, with exact saved time; never synthesize demo data |
| Server 401/403 or authoritative missing/deleted trip | Preserve the real error and invalidate the affected cached authorization/record; do not hide it behind a saved success |
| Server 5xx | Preserve the failure; user may explicitly choose the dated saved copy, which remains visibly a saved copy |
| Offline view | Read-only trip tabs and navigation; no mutating buttons, queued writes, fake successful save or background replay |
| Reconnect | Revalidate through the normal live client and replace the saved copy only after a successful authenticated result |
| Successful online delete | Remove the snapshot; a failed network delete does not pretend the server deleted the trip |
| Quota or transaction failure | Existing valid snapshots remain readable; state that this new copy was not saved; do not roll back a successful remote write |

Offline controls exist only in the distinct saved-copy view. Online editing, export, filters, list and all current actions remain available. Distinguish the saved timestamp from the server's `updatedAt`; neither is claimed to be live data. The saved-trip index is scoped and contains only cached trip summaries, never all server trips.

## Service-worker lifecycle

Primary source: `https://www.w3.org/TR/service-workers/`, retrieved and recorded in the parent research. Registration requires a supported secure context; ordinary remote HTTP and `file:` keep their existing online/demo behavior. localhost CI follows browser secure-context rules. Unsupported storage/worker contexts get an explicit coverage statement, not an installed/offline success state.

- Register a same-origin root-level worker with the intended application scope; no extra broad `Service-Worker-Allowed` header is necessary for that location. Serve the worker with revalidation behavior and a JavaScript MIME type.
- Intercept only allowlisted GET shell requests and app navigation eligible for the ordinary user shell. Never intercept `/api`, `/admin`, SSO callback parameters or mutations for cache fallback. Return the original request/error for non-owned paths.
- Cache one coherent shell version. Installation fails if a required shell asset is missing or has the wrong content type/status. Never mark a partial cache ready; do not store HTML returned for a JS path.
- Online navigation uses the live shell when available, preserving response headers/CSP. Offline fallback uses a validated cached shell. Query parameters still reach the live application's connection logic; do not rewrite explicit API/demo selection into another scope.
- Do not force `skipWaiting` over active pages. Offer an update when a new worker is ready; apply it by a controlled reload after user confirmation, or let normal lifecycle activation occur when old clients close. Cache cleanup must not remove assets still needed by controlled old-version clients.
- Cache only local public assets needed to read the application. External fonts fall back to system fonts. No map tiles/provider data are silently made available offline; any future provider offline support needs its own contract and license check.

The new manifest supplies application name/start URL/scope/display and existing suitably sized local icons. It must not preserve `api`, `auth_error`, `sso_code`, tokens or a private trip ID as an installation start URL. Installation UI is optional browser capability; do not claim it exists on every device.

## Limits and failure handling

Snapshots retain the existing maximum per-trip byte contract. Add a documented local total budget and LRU count after measuring the real projected shape during implementation; evict only complete old snapshots within the current scope, never credentials or unrelated application storage. A failed replacement transaction keeps its prior snapshot. No automatic compression dependency or silent truncation is allowed.

This child must bind exact count/byte constants and its final projection version before implementation. The parent feature sequence supplies the final nested trip fields. Those two dependency facts are intentionally still open; this draft is not final readiness or delivered functionality.

## Required tests

- Real browser online open -> successful save -> offline reload -> read the same trip -> reconnect and refresh; verify exact saved time, read-only view and unchanged live controls in four viewport/theme projects.
- Two users on one base, one user on two bases including different path prefixes, same-account re-login, ordinary token refresh and two-tab logout. Pause network/IndexedDB work deterministically to prove late writes/results cannot resurrect a revoked scope.
- Auth rejection, deleted trip, transport failure and server 5xx produce their distinct outcomes. No saved result masks an authoritative denial.
- Inspect CacheStorage keys and bodies for token/secret/private-data sentinels. Inspect IndexedDB records for exact projection and no credentials. Untrusted titles/notes remain escaped.
- Quota/transaction failures preserve a valid earlier copy and leave live API success intact; missing/old/corrupt snapshot schemas render a clear unavailable state.
- Update from shell v1 to v2 with an old client open, failed new installation, offline reload and controlled adoption; verify no mixed-version app or premature cache deletion.
- Plain HTTP unsupported context and explicit file/demo mode retain their current behavior. No local browser/test/build runs: all real service-worker cases run in CI with the existing cleanup verification.

Rollback uses a versioned retiring worker that stops interception and removes only owned caches after clients can upgrade; merely deleting `sw.js` does not unregister an already installed worker. Account-scoped snapshots and owned database cleanup require the same migration plan. Record retirement behavior and test it before merge.
