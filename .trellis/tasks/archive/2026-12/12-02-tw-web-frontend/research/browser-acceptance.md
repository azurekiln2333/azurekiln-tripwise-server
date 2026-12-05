# C4 Browser Acceptance Evidence

Verified with the locally installed Microsoft Edge via the preinstalled Playwright module; no project dependency was added. Temporary server data used `E:/MyNewProjects/Temp/azurekiln-tripwise-web-frontend-20261202` through `test/helpers/server.js`.

## Screenshots

- `login-390-light.png`, `login-390-dark.png`, `login-1280-light.png`, `login-1280-dark.png`: configured login view.
- `home-390-light.png`, `home-390-dark.png`, `home-1280-light.png`, `home-1280-dark.png`: registered user's home view.
- `sso-only-390-light.png`, `sso-only-390-dark.png`, `sso-only-1280-light.png`, `sso-only-1280-dark.png`: mocked server config with password/register/Huawei disabled and SSO enabled.

All viewport/theme combinations had no horizontal overflow or page/console errors. Stock images and Google Fonts loaded successfully.

## Browser exercise

- Registered against the real temporary local-auth API, created a trip, and exercised activity create/update/delete, todo and packing create/toggle/delete, budget and expense create/delete, booking create/delete, journal create/delete, and member create/delete.
- Added and removed a favorite; loaded dashboard statistics; checked the unconfigured-AI message and disabled generation action.
- Generated a same-origin share URL and opened it in a second page to verify the shared snapshot.
- SSO-only login and `auth_error=state_mismatch` were checked with a locally mocked `/api/auth/config` response. Callback cleanup retained unrelated query parameters. No real IdP or credentials were used.

C2/C3 have not yet been merged into `main`; real server SSO endpoint/IdP integration remains for C7.
