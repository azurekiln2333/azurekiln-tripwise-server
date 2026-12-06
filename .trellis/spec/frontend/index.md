# Frontend Development Guidelines

> Real conventions for `web/` (user app, admin panel, share page). The source of truth for look & behaviour is `web/` itself. It started from a reference design export imported in task C1; that export is no longer kept in the repo.

## Stack

- **Vanilla HTML + CSS + JS, no build step, no framework, no npm packages.** Files are served as-is by the Node server on the same port as the API.
- Only external resource allowed: Google Fonts (IBM Plex Mono, Noto Sans SC) with system font fallbacks. Everything else is local.
- The React-oriented template files in this directory (`hook-guidelines.md`, `type-safety.md`, `state-management.md`, `component-guidelines.md`) do not apply; this index plus `quality-guidelines.md` and `directory-structure.md` are authoritative.

## Directory structure

Full layout, ownership and naming rules: [directory-structure.md](./directory-structure.md). Connection modes, session races, SSO and management client contracts: [connection-auth-admin.md](./connection-auth-admin.md).

```
web/index.html        User app shell (topbar, tab bar, <dialog>, toast)
web/admin.html        Admin shell (sidebar, crumb, theme select)
web/share.html        Read-only shared trip page (snapshot encoded in URL, robots noindex)
web/assets/api.js     window.TW API client (+ optional offline demo backend)
web/assets/app.js     User app views
web/assets/admin-api.js  window.TW.admin (/api/admin/* client + demo adapter)
web/assets/admin.js   Admin views
web/assets/share.js   Share dialog + share page renderer
web/assets/style.css  Design tokens, OD layout primitives, components
web/assets/admin.css  Admin-only styles
web/assets/share.css  Share-only styles
web/assets/stock/     Destination photos + credits.json (keep credits in sync)
```

## Patterns

- One IIFE per file, `'use strict'`. Views render HTML strings; **every interpolated value goes through `esc()`**.
- Event delegation via `data-act` / `data-action` / `data-nav` attributes on a single document listener; no inline `onclick`.
- API access only via `window.TW` (`TW.get/post/put/del`, `TW.login`, `TW.authConfig`, `TW.admin.*`). Errors are `TW.ApiError` with `{ status, code, message }` mapped from `{ error, error_description }`.
- Session `{ access_token, refresh_token, expires_at, user }` lives in `localStorage` under `tw.session.*`; 401 triggers a single refresh then `onAuthLost`.
- API base: same origin when served over http(s); `?api=` override; offline demo only with `?demo=1` / `file://` / explicit user choice. **Never silently fall back to demo data in production.**
- Hash routing (`#/home`, `#/trip/<id>`, admin `#overview` etc.). SSO returns `#sso_code=…` which must be consumed and removed with `history.replaceState`.
- Accessibility: native `<dialog>` with focus return, `aria-live` toasts/status, labels on every input, 44px touch targets (`.od-touch`), `prefers-reduced-motion` respected.
- All UI copy in Simplified Chinese; use full-width punctuation in prose.

## Visual rules (user's explicit preference — do not violate)

- **MD3-style small radii only**: tokens `--r-sm: 4px; --r-md: 8px; --r-lg: 8px; --r-xl: 12px`. Buttons/inputs ≤ 8px, cards/dialogs ≤ 12px. No pill-shaped cards, no 16px+ radii (circles for avatars/dots are fine).
- **No shadows**: every `box-shadow` is `none`; separate layers with 1px `--line` borders and `--surface-*` tints.
- **No "AI feel"**: no gradients, glow, glassmorphism/blur panels, emoji decoration, sparkle icons, purple-blue palettes, or marketing hero fluff. Restrained red accent (`--accent: #D33A26` light / `#FF6A52` dark) on neutral greys.
- Theming via tokens on `:root`, dark values under `@media (prefers-color-scheme: dark) :root:not([data-theme="light"])` and `:root[data-theme="dark"]`. Components use tokens only — no literal colours.
- Layout uses the `OD-LAYOUT-PRIMITIVES` layer (`.od-stack`, `.od-row`, `.od-grid`, `.od-rail`, …) and `gap`, not ad-hoc margins.

## Quality

- `node --check web/assets/*.js` must pass (CI runs it).
- Manually verify at 390px and 1280px widths, light and dark, for every changed view (or with a headless browser if available).
- No console errors on load for `/`, `/admin`, `/share`.
