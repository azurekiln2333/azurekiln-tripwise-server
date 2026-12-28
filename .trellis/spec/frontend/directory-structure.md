# Directory Structure

> How the `web/` frontend is organized. Read together with `index.md` (patterns and visual rules) and `quality-guidelines.md`.

---

## Overview

- All browser code lives in `web/`. `npm run build` writes `web/dist`, and `src/static.js` serves that directory on the API port (`/` → `index.html`, `/admin` → `admin.html`, `/share` → `share.html`, everything else by relative path).
- `web/assets/` is copied into the build unchanged. `web/src/` is bundled into one script per page: `assets/app.js`, `assets/admin.js`, `assets/share.js`. They are plain deferred scripts, not ES modules, so the built pages also open from `file://`.
- Three pages share one API client (`assets/api.js`, global `window.TW`). Page-specific logic lives in its own `src/` directory and stylesheet.
- API scripts are tested in a Node `vm` sandbox. Views are tested as real components in jsdom (`test/helpers/web-views.js`). Real browser behaviour is tested with Playwright under `e2e/`.

---

## Directory Layout

```
web/
├── index.html              User app page: loads api.js → src/app/main.js
├── admin.html              Admin page: loads api.js → admin-api.js → src/admin/main.js
├── share.html              Read-only shared trip page (snapshot in URL fragment, noindex)
├── build.mjs, vite.config.mjs  Build into dist/ (git-ignored)
├── src/
│   ├── app/                store.js, nav.js (hash routes), session.js, trip.js, ai.js, views/, trip/ (tab panels), ai/, dialogs/, components/
│   ├── admin/              store.js, nav.js, session.js, views/, dialogs/, settings/, components/
│   ├── share/              snapshot.js (encoding), ShareDialog.vue (user app), SharePage.vue (share.html)
│   └── shared/             Used by more than one page
└── assets/
    ├── destinations.js     Sole catalog data copy: CommonJS for src/catalog.js, TW_CORE for browser demo
    ├── api.js              window.TW: connection state, session, fetch wrapper, auth (password / Huawei / SSO), demo backend
    ├── planning.js         Activity types and plan validation, shared with the server
    ├── admin-api.js        window.TW.admin: /api/admin/* client + demo adapter over TW.demoAdmin
    ├── style.css           Design tokens, OD layout primitives, shared components
    ├── admin.css           Admin-only styles
    ├── share.css           Share-page-only styles
    └── stock/              Destination photos + credits.json

test/
├── helpers/web-sandbox.js  loadApi({ href, fetchImpl, storage, sessionStorage }): runs api.js in a vm context
├── helpers/web-views.js    openViews(page, entry, { href, fetchImpl, storage, changes }): real components in jsdom
├── web-api.test.js         api.js: base selection, offline vs demo, SSO return capture, error mapping
└── web-admin-api.test.js   admin-api.js: request shapes, encoding, demo adapter

docs/
├── web.md                  Connection modes, SSO return flow, demo mode
└── admin-panel.md          Admin panel usage and SSO-only setup
```

---

## Module Organization

- **API client vs views.** Network and session logic go in `api.js` (user-facing endpoints) or `admin-api.js` (`/api/admin/*`). Code under `src/` calls `TW.*` only and never calls `fetch` directly.
- **One owner per file.** `api.js`, `src/app/`, `src/share/`, `index.html`, `share.*` and `style.css` belong to the user app. `src/admin/`, `admin.*` and `admin-api.js` belong to the admin panel. A change that needs both sides touches the API client first, then the views.
- **New page-level feature:** add a component under the page's `views/` and a route entry in its `nav.js`; add styles to that page's stylesheet; promote a style to `style.css` only when both apps use it.
- **New admin endpoint:** add the method to both the `remote` and `demo` objects in `admin-api.js`. If demo can't support it, reject with `demo_unsupported`. Then cover the request shape in `test/web-admin-api.test.js`.
- **Exports:** attach only surfaces used by other files to `window.TW` / `window.TW.admin`. A test exports what it needs from its own bundle entry in `openViews`, never through a global shipped to the page.
- **Assets:** images go in `assets/stock/` with an entry in `credits.json`. Don't hotlink remote images; the CSP allows `img-src 'self' data: blob:` only. URL paths in CSS `url(...)` are resolved relative to the stylesheet (e.g. `url("stock/login.jpg")` in `assets/style.css`); avoid repeating the `assets/` prefix.

---

## Naming Conventions

- Files: lowercase, hyphenated (`admin-api.js`); Vue components in PascalCase (`TripView.vue`). Stylesheet names match their page (`admin.css` ↔ `admin.html`).
- Globals: `window.TW` (user API), `window.TW.admin` (admin API), `window.TW_CORE.kDestinations` (shared seed catalog), `window.TW_PLANNING` (activity types). Vue code adds no globals; do not ship test-only globals.
- Storage keys: `tw.` prefix plus a dotted name (`tw.session.remote@<base>`, `tw.theme`). Demo-only keys contain `demo`.
- DOM hooks: `data-act` (user app), `data-action` (admin), `data-nav` (navigation). IDs only for landmarks (`#app`, `#admin-main`) and form controls.
- CSS: design tokens are `--kebab-case` on `:root`. Layout primitives use the `od-` prefix. Page-scoped classes use the page prefix (`.admin-*`, `.share-*`).
- Error codes shown to users map through one table per file (`SSO_ERRORS`, `TW.ApiError` → `error_description`). Don't hard-code server messages in views.

---

## Examples

- `web/assets/api.js`: connection state machine, `captureSsoReturn()` and `authConfig()` (pattern for any new server-driven UI switch).
- `web/assets/admin-api.js`: the remote/demo split with `qs()` query building (pattern for new admin resources).
- `test/web-api.test.js` + `test/helpers/web-sandbox.js`: how to test browser scripts without a browser.
- `loadApi()` returns `{ TW, context, location, requests, replacements, assignments, localStorage, sessionStorage }`. Use the recorded requests/navigation/storage for assertions; full state and concurrency contracts are in [connection-auth-admin.md](./connection-auth-admin.md).
