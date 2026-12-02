# C4 tw-web-frontend journal

## 2026-12-02 · Session 01a234c0

- Verified cwd is the exclusive tw-web-frontend worktree, branch feat/tw-web-frontend, clean baseline 9aa190f; PI_PROVIDER=newapi, PI_MODEL=gpt-6.1-sol, PI_REASONING_LEVEL=max.
- Activated the existing C4 task. The first start used degraded identity; repeated with TRELLIS_CONTEXT_ID=PI_SESSION_ID successfully persisted session context.
- Read parent/child PRD, design, implementation, both context manifests, AGENTS.md, frontend specs and shared thinking guides. No parent contract changes.
- Boundary: user API/view/share only, new browser client tests/docs; preserve legacy TW.sso for C5 and do not touch admin or server files.
- Step 1: added a zero-dependency vm browser sandbox and client-load smoke test. Validation uses TEST_TMP_DIR=E:/MyNewProjects/Temp/azurekiln-tripwise-server-tw-web-frontend-20261202; helper recycles generated directories. Committed/pushed 9f9cabd; npm test: 10 tests + 120 smoke assertions passed.
- Step 2: default same-origin selection ignores stale tw.base; offline never reads demo session/data; query/file/tab opt-in demo paths and leaveDemo covered by 6 vm tests. Health timeout is 4 seconds with cleanup on failure. Legacy admin exports retained. Committed/pushed 78e3c08; npm test: 15 tests + 120 smoke assertions passed; draft PR #3 opened.
- Step 3: added auth config cache/404-only fallback, synchronous callback capture/cleanup, one-time exchange without bearer, whitelisted next navigation, safe Chinese error map, and account_disabled auth loss including refresh. 13 vm tests pass. Committed/pushed 7344d13; npm test: 22 tests + 120 smoke assertions passed.
- Step 4: login renders only configured methods, SSO-only primary action, no local SSO dialog, explicit offline demo/reconnect, same-origin compact status and callback-first boot. Added 4 view tests including escaped provider names and no demo credentials in offline mode. Browser tooling paths are available. Committed/pushed 8534ce7; npm test: 26 tests + 120 smoke assertions passed.
- Step 5: user menu only shows /admin for role=admin; account details show SSO source and user/admin role. Auth-loss listener preserves the disabled-account message. Added role-gated menu regression. Committed/pushed 9be6d1a; npm test: 27 tests + 120 smoke assertions passed.
- Step 6: deployed share defaults to location.origin + / rather than stale saved hosting base; share-page home links use /. Kept file/local address warning. Added share snapshot round-trip, escaping, private-data omission, malformed-link tests.
