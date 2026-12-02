# Static hosting contract

## 1. Scope

`src/static.js` serves the zero-build web client on the API listener. Validate paths before WHATWG URL normalization, which otherwise erases dot segments.

## 2. Signatures

`serveStatic(req, res, rawPathname) -> boolean` completes non-API requests. `startServer(extraEnv)` in `test/helpers/server.js` returns `{ base, child, dataDir, stop }` and uses an OS-assigned port.

## 3. Contracts

- `HOST` defaults to `0.0.0.0`; `WEB_DIR` defaults to `<repo>/web`; `APP_VERSION` defaults to package version.
- `CORS_ORIGINS` is a comma-separated allowlist; empty preserves `*`. Allowlist responses vary by Origin.
- GET/HEAD `/`, `/admin`, `/share` map to HTML. `/admin/` and `/share/` redirect with query preserved.
- HTML: `no-cache` and CSP. Assets: five-minute public cache, weak mtime/size ETag, conditional 304.
- All responses include nosniff, same-origin referrer policy and frame denial.

## 4. Validation and errors

Malformed percent encoding returns plain 400. Hidden segments, dot segments, backslashes, NUL, NTFS stream separators, escaped roots and symlinks outside the root return plain 404. Unknown API routes retain JSON 404. Unsupported static methods return plain 404.

## 5. Cases

Good: GET `/assets/style.css` returns CSS with ETag. Base: HEAD `/` returns the same content length without a body. Bad: raw `/%2e%2e/package.json` returns 404 before URL normalization.

## 6. Tests

`test/static.test.js` covers aliases, headers, ETag, HEAD, redirect queries, raw traversal and WEB_DIR. `test/health.test.js` covers version and CORS/preflight. `npm test` also runs the 120-assertion smoke suite. Windows test data belongs under `E:/MyNewProjects/Temp/azurekiln-tripwise-server-validation-YYYYMMDD`; helper cleanup moves it to `ARecyclerBin`.

## 7. Wrong vs correct

Wrong: pass only `new URL(req.url, base).pathname` into the static guard and test traversal with fetch (both normalize dot segments). Correct: guard the raw request pathname and use `http.get({ path })` for traversal tests.
