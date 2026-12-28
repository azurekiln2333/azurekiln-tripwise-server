# Frontend Development Guidelines

> Real conventions for `web/` (user app, admin panel, share page). The source of truth for look & behaviour is `web/` itself. It started from a reference design export imported in task C1; that export is no longer kept in the repo.

## Stack

- **Vue 3 (JavaScript, `<script setup>` single-file components), built by Vite into `web/dist`.** The Node server serves `web/dist` on the same port as the API. The user chose Vue on 2026-12-28; it replaces the earlier "no build step, no framework" rule.
- npm packages for the web are build-time only (`devDependencies`: `vue`, `vite`, `@vitejs/plugin-vue`, and `jsdom` for view tests). Runtime dependencies stay `pg` and `mysql2`. No router, store, UI kit or other web package without an explicit user decision.
- The API layer (`web/assets/*.js`) stays plain browser scripts that define `window.TW`. They are copied unchanged, are not bundled, and load before the page bundle.
- Only external resource allowed: Google Fonts (IBM Plex Mono, Noto Sans SC) with system font fallbacks. Everything else is local.
- The unfilled template files in this directory (`hook-guidelines.md`, `type-safety.md`, `state-management.md`, `component-guidelines.md`) do not apply; this index plus `quality-guidelines.md` and `directory-structure.md` are authoritative.

## Directory structure

Full layout, ownership and naming rules: [directory-structure.md](./directory-structure.md). Connection modes, session races, SSO and management client contracts: [connection-auth-admin.md](./connection-auth-admin.md).

```
web/index.html        User app shell (topbar, tab bar, <dialog>, toast)
web/admin.html        Admin shell (sidebar, crumb, theme select)
web/share.html        Read-only shared trip page (snapshot encoded in URL, robots noindex)
web/assets/destinations.js Shared seed catalog (browser TW_CORE and CommonJS); load before api.js
web/assets/api.js     window.TW API client (+ optional offline demo backend)
web/assets/admin-api.js  window.TW.admin (/api/admin/* client + demo adapter)
web/assets/style.css  Design tokens, OD layout primitives, components
web/assets/admin.css  Admin-only styles
web/assets/share.css  Share-only styles
web/assets/planning.js   Shared activity types and plan validation (browser and server)
web/assets/stock/     Destination photos + credits.json (keep credits in sync)
web/src/app/          User app (Vue)
web/src/admin/        Admin panel (Vue)
web/src/share/        Share dialog, share page and snapshot encoding (Vue)
web/src/shared/       Icon, brand and focus helpers used by more than one page
web/build.mjs         `npm run build`: one script per page into web/dist, then copies web/assets
web/dist/             Build output, not in git
```

## Patterns

- Views are Vue templates. Interpolation escapes every value; **`v-html` is allowed only for the constant icon paths** in `src/shared/BaseIcon.vue`.
- State shared by a page lives in its `store.js` (`reactive`). Drafts used by one form stay inside that component. Never put a second token store beside `TW`.
- Handlers are `@click` / `@submit` in the component. `data-act` / `data-action` / `data-nav` attributes stay on controls as stable hooks for tests; they carry no behaviour.
- Document-level click listeners that inspect `event.target` run in the capture phase. A component handler may redraw the page before the event bubbles, and `target.closest()` then sees a detached element.
- A request that finishes after the route, the account or the edited record changed must not write into the new screen. Compare the sequence number or owner taken before `await`.
- API access only via `window.TW` (`TW.get/post/put/del`, `TW.login`, `TW.authConfig`, `TW.admin.*`). Errors are `TW.ApiError` with `{ status, code, message }` mapped from `{ error, error_description }`.
- Session `{ access_token, refresh_token, expires_at, user }` lives in `localStorage` under `tw.session.*`; 401 triggers a single refresh then `onAuthLost`.
- API base: same origin when served over http(s); `?api=` override; offline demo only with `?demo=1` / `file://` / explicit user choice. **Never silently fall back to demo data in production.**
- Hash routing (`#/home`, `#/trip/<id>`, admin `#overview` etc.). SSO returns `#sso_code=…` which must be consumed and removed with `history.replaceState`.
- Accessibility: native `<dialog>` with focus return, `aria-live` toasts/status, labels on every input, 44px touch targets (`.od-touch`), `prefers-reduced-motion` respected.
- All UI copy in Simplified Chinese; use full-width punctuation in prose.
- 不展示纯连接成功文字/圆点/chip、认证模式/令牌状态及配置完成/实际生效/进度徽标。设置当前值用表单控件表达；主动测试结果、操作反馈、可行动错误和业务筛选状态保留。

## Visual rules (user's explicit preference — do not violate)

- **MD3-style small radii only**: tokens `--r-sm: 4px; --r-md: 8px; --r-lg: 8px; --r-xl: 12px`. Buttons/inputs ≤ 8px, cards/dialogs ≤ 12px. No pill-shaped cards, no 16px+ radii (circles for avatars/dots are fine).
- **No shadows**: every `box-shadow` is `none`; separate layers with 1px `--line` borders and `--surface-*` tints.
- **No "AI feel"**: no gradients, glow, glassmorphism/blur panels, emoji decoration, sparkle icons, purple-blue palettes, or marketing hero fluff. Restrained red accent (`--accent: #D33A26` light / `#FF6A52` dark) on neutral greys.
- Theming via tokens on `:root`, dark values under `@media (prefers-color-scheme: dark) :root:not([data-theme="light"])` and `:root[data-theme="dark"]`. Components use tokens only — no literal colours.
- Layout uses the `OD-LAYOUT-PRIMITIVES` layer (`.od-stack`, `.od-row`, `.od-grid`, `.od-rail`, …) and `gap`, not ad-hoc margins.

## Quality

- `npm run build` must succeed without warnings (CI runs it in `scripts/ci-backend.sh`, the browser job and the Docker build). `node --check web/assets/*.js` must pass.
- Manually verify at 390px and 1280px widths, light and dark, for every changed view (or with a headless browser if available).
- No console errors on load for `/`, `/admin`, `/share`.
