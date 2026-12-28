# Quality Guidelines (frontend)

> See `index.md` for stack, patterns and the visual rules. This file lists forbidden patterns and review checks.

## Forbidden patterns

- Adding another framework, router, store, UI kit or npm dependency to `web/` without an explicit user decision.
- `v-html` or `innerHTML` with any user or server value.
- Editing or committing `web/dist`.
- `box-shadow` other than `none`; `border-radius` above `12px` on rectangles; gradients; backdrop blur; emoji used as decoration.
- Literal colours in component rules (use tokens).
- Silent fallback to the in-browser demo backend when the same-origin server is unreachable.
- Storing tokens anywhere other than the `TW` session store; putting tokens in URLs (SSO uses a one-time `#sso_code` exchanged via POST).
- Rendering login buttons for methods the server reports as disabled in `/api/auth/config`.
- `alert()` / `confirm()` / `prompt()` — use the in-page `<dialog>`.

## Review checklist

- [ ] `npm run build` succeeds without warnings.
- [ ] Every API call matches [backend management/auth contracts](../backend/platform-auth-admin.md) and [browser connection/auth contracts](./connection-auth-admin.md).
- [ ] Empty, loading and error states exist for each new view.
- [ ] Keyboard: tab order sane, dialogs trap and return focus, Enter submits forms.
- [ ] 390px width: no horizontal scroll; 1280px: content width bounded.
- [ ] Light + dark checked.

## Browser CI contract

### 1. Scope / trigger

Frontend behavior changes require a real Playwright regression under `e2e/`. Run it in GitHub Actions only. The shared harness landed in PR #16; subsequent branches must retain its fixture cleanup and publication gates.

### 2. Signatures

- `npx --no-install playwright test` reads `playwright.config.js` and `e2e/**/*.spec.js`.
- `node e2e/server.js` starts the isolated application and local AI stub.
- `node e2e/verify-cleanup.js` verifies teardown after success or failure.

### 3. Contracts

- CI supplies `TEST_DATABASE_URL` for the job's PostgreSQL service. The helper creates an isolated test database; external AI requests use the local stub.
- Projects cover 1280×900 and 390×844, each in light and dark mode; one worker, no retries, `forbidOnly: true`.
- Application origin is `http://127.0.0.1:17652`. Readiness waits on the stub's `http://127.0.0.1:17653/ready`, which becomes ready only after application startup and AI settings initialization.
- `reuseExistingServer: false`; graceful shutdown sends `SIGTERM` with a 10-second deadline. Browser artifacts live in the system temporary directory.

### 4. Validation & error matrix

| Condition | Expected result |
|---|---|
| Setup or readiness fails | Browser job fails; no tests use a partly initialized fixture |
| Browser assertion fails | Job fails; teardown verification still runs |
| Database, data directory or listener remains | Cleanup assertion fails and blocks image publication |
| All assertions and cleanup pass | `e2e` succeeds; image publication still waits for Docker smoke and both database tests |

### 5. Good / base / bad cases

- Base: smoke and runtime-contract specs exercise the real application in all four projects.
- Good: a feature regression checks its user-visible result through normal browser actions and demonstrates failure before the fix in CI.
- Bad: accepting a layout because a click succeeds with `force: true`, or allowing retries to conceal an intermittent failure.

### 6. Tests required

- Assert behavior at the configured viewport dimensions and both themes; inspect page width against the configured width when checking horizontal overflow.
- Preserve the `if: always()` cleanup step and `image.needs: [docker-smoke, e2e]`; `test/ci-workflow.test.js` checks workflow wiring.
- Attach exact commit and CI run IDs to red/green evidence. CI success does not replace a fresh-session, full-repository bug review.

### 7. Wrong vs correct

Wrong: rely on runner/container destruction to clean up fixture resources.

Correct: `app.stop()` drops the isolated database, the stub stops, the fixture data directory is removed, and the independent cleanup verifier confirms all three after Playwright exits.
