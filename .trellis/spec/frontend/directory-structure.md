# Directory Structure

> How the `web/` frontend is organized. Read together with `index.md` (patterns and visual rules) and `quality-guidelines.md`.

---

## Overview

- All browser code lives in `web/` and is served unchanged by `src/static.js` on the API port (`/` → `index.html`, `/admin` → `admin.html`, `/share` → `share.html`, everything else by relative path under `web/`).
- There is no build step, bundler or package manager. A file under `web/` is exactly what the browser receives.
- Three pages share one API client (`assets/api.js`, global `window.TW`). Page-specific logic lives in its own script and stylesheet.
- Browser-script tests run under Node in a `vm` sandbox from `test/`; there is no browser test runner in the repo.

---

## Directory Layout

```
web/
├── index.html              User app shell: topbar, tab bar, <dialog>, toast region
├── admin.html              Admin shell: sidebar, crumb, theme select; loads api.js → admin-api.js → admin.js
├── share.html              Read-only shared trip page (snapshot in URL fragment, noindex)
└── assets/
    ├── destinations.js     Sole catalog data copy: CommonJS for src/catalog.js, TW_CORE for browser demo
    ├── api.js              window.TW: connection state, session, fetch wrapper, auth (password / Huawei / SSO), demo backend
    ├── app.js              User app views and hash router
    ├── admin-api.js        window.TW.admin: /api/admin/* client + demo adapter over TW.demoAdmin
    ├── admin.js            Admin views: login gate, overview, users, trips, destinations, events, settings
    ├── share.js            Share dialog (user app) + share page renderer
    ├── style.css           Design tokens, OD layout primitives, shared components
    ├── admin.css           Admin-only styles
    ├── share.css           Share-page-only styles
    └── stock/              Destination photos + credits.json

test/
├── helpers/web-sandbox.js  loadApi({ href, fetchImpl, storage, sessionStorage }): runs api.js in a vm context
├── web-api.test.js         api.js: base selection, offline vs demo, SSO return capture, error mapping
└── web-admin-api.test.js   admin-api.js: request shapes, encoding, demo adapter

docs/
├── web.md                  Connection modes, SSO return flow, demo mode
└── admin-panel.md          Admin panel usage and SSO-only setup
```

---

## Module Organization

- **API client vs views.** Network and session logic go in `api.js` (user-facing endpoints) or `admin-api.js` (`/api/admin/*`). View files (`app.js`, `admin.js`, `share.js`) call `TW.*` only and never call `fetch` directly.
- **One owner per file.** `api.js`, `app.js`, `index.html`, `share.*` and `style.css` belong to the user app. `admin.*` and `admin-api.js` belong to the admin panel. A change that needs both sides touches the API client first, then the views.
- **New page-level feature:** add a view function and a route entry in the page's script; add styles to that page's stylesheet; promote a style to `style.css` only when both apps use it.
- **New admin endpoint:** add the method to both the `remote` and `demo` objects in `admin-api.js`. If demo can't support it, reject with `demo_unsupported`. Then cover the request shape in `test/web-admin-api.test.js`.
- **Exports:** attach only surfaces used by other files to `window.TW` / `window.TW.admin`. Expose test-only internals by source replacement inside the Node vm tests, never through a global shipped to the page.
- **Assets:** images go in `assets/stock/` with an entry in `credits.json`. Don't hotlink remote images; the CSP allows `img-src 'self' data: blob:` only. URL paths in CSS `url(...)` are resolved relative to the stylesheet (e.g. `url("stock/login.jpg")` in `assets/style.css`); avoid repeating the `assets/` prefix.

---

## Naming Conventions

- Files: lowercase, hyphenated (`admin-api.js`). Stylesheet names match their page (`admin.css` ↔ `admin.html`).
- Globals: `window.TW` (user API), `window.TW.admin` (admin API), `window.TW_CORE.kDestinations` (shared seed catalog), `window.TripShare` (share dialog). Tests may expose view functions only by rewriting the source inside their vm sandbox; do not ship test-only globals.
- Storage keys: `tw.` prefix plus a dotted name (`tw.session.remote@<base>`, `tw.theme`). Demo-only keys contain `demo`.
- DOM hooks: `data-act` (user app), `data-action` (admin), `data-nav` (navigation). IDs only for landmarks (`#app`, `#admin-main`).
- CSS: design tokens are `--kebab-case` on `:root`. Layout primitives use the `od-` prefix. Page-scoped classes use the page prefix (`.admin-*`, `.share-*`).
- Error codes shown to users map through one table per file (`SSO_ERRORS`, `TW.ApiError` → `error_description`). Don't hard-code server messages in views.

---

## Examples

- `web/assets/api.js`: connection state machine, `captureSsoReturn()` and `authConfig()` (pattern for any new server-driven UI switch).
- `web/assets/admin-api.js`: the remote/demo split with `qs()` query building (pattern for new admin resources).
- `test/web-api.test.js` + `test/helpers/web-sandbox.js`: how to test browser scripts without a browser.
- `loadApi()` returns `{ TW, context, location, requests, replacements, assignments, localStorage, sessionStorage }`. Use the recorded requests/navigation/storage for assertions; full state and concurrency contracts are in [connection-auth-admin.md](./connection-auth-admin.md).
