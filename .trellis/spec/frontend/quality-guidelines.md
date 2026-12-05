# Quality Guidelines (frontend)

> See `index.md` for stack, patterns and the visual rules. This file lists forbidden patterns and review checks.

## Forbidden patterns

- Adding a framework, bundler, transpiler or npm dependency to `web/`.
- `innerHTML` with any un-escaped user/server value (always `esc()`).
- `box-shadow` other than `none`; `border-radius` above `12px` on rectangles; gradients; backdrop blur; emoji used as decoration.
- Literal colours in component rules (use tokens).
- Silent fallback to the in-browser demo backend when the same-origin server is unreachable.
- Storing tokens anywhere other than the `TW` session store; putting tokens in URLs (SSO uses a one-time `#sso_code` exchanged via POST).
- Rendering login buttons for methods the server reports as disabled in `/api/auth/config`.
- `alert()` / `confirm()` / `prompt()` — use the in-page `<dialog>`.

## Review checklist

- [ ] `node --check` passes for every changed JS file.
- [ ] Every API call matches [backend management/auth contracts](../backend/platform-auth-admin.md) and [browser connection/auth contracts](./connection-auth-admin.md).
- [ ] Empty, loading and error states exist for each new view.
- [ ] Keyboard: tab order sane, dialogs trap and return focus, Enter submits forms.
- [ ] 390px width: no horizontal scroll; 1280px: content width bounded.
- [ ] Light + dark checked.
