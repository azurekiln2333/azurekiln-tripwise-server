# Authentication invariant repair preparation

Coordinator: gpt-6-astra / xhigh. Branch `fix/tw-auth-invariants`, draft PR #26, base `ef199466720b06330c765e146b32615ee67c3ab0`.

Issuer-aware lockout now evaluates the proposed enabled/configured issuer and requires an active administrator bound to it when the persisted password switch is disabled. Real HTTP/SQL/restart rejection checks cover unchanged users/settings/events. Genuine red `d50dd0f` runs **48190533740 / 48190605617**; minimal fix plus fixture correction reaches green `c7d0f87`, runs **48192277087 / 48192288542**. Intermediate missing-issuer fixture failure remains recorded in parent implement.md.

OIDC transactions and grants bind concrete trust settings; resumed callbacks apply current policy without changing established role retention. Four actual provider awaits, current account state and unchanged/cosmetic controls yield 35 registrations. Genuine red `2847cba` runs **48193206294 / 48193222023**, 26 intended failures; route-only fix `45079bd71b3ab5e968187c55064ec78972404a21` is green in **48193990152 / 48193998820** for both SQL engines, Chromium and Docker.

Remaining: approved prerequisite integration, C/D counterexample activation, final exact-head dual CI and fresh Pi independent review. No review approval or main merge is claimed here. All application execution occurred in GitHub Actions. External evidence: `E:/MyNewProjects/Temp/azurekiln-tripwise-server-handoff-20261208/auth-invariants/`.
