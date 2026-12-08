# Fresh Pi review — 2026-12-08

Reviewed read-only detached worktree `E:/MyNewProjects/Temp/azurekiln-tripwise-server-wt-tw-plan-chat-review-20261208`, HEAD f5fe448; model newapi/gpt-6.1-sol/max. Reviewer read all web/src/test/docs/spec/task files and both PR diffs. No local tests/builds or edits. Original verdict: 6 findings.

| Finding | Evidence / owner | Resolution |
|---|---|---|
| P2 image publishing does not depend on e2e | .github/workflows/ci.yml image.needs; originally outside G ownership; 2026-12-08 handoff explicitly authorizes G to fix it in #16 | Test-only006f178, red47970495513 /47970504196: both SQL jobs fail only test/ci-workflow.test.js:18 (missing e2e), browser/cleanup pass. Fixed539ba82 with image.needs [docker-smoke, e2e], preserving image conditions and release dependency. Green47971174151 /47971180966: both SQL, browser/cleanup and docker-smoke succeed. READY emitted for #16 head539ba82526e5f48c7c22c8457b2052d1630765b6; latest fresh reviews are arranged by Claude. |
| P2 Playwright default hard stop bypasses resource cleanup | playwright.config.js webServer without gracefulShutdown | Red e2b1a36 / run47936787576 (4 config failures, baseline smoke4 pass); fixed7271dce, follow-up7c53cac adds actual CI verification that isolated DB/temp data/listeners disappear. Green47938476659/47938487917. |
| P2 same-account logout/relogin keeps editing/request state | app.js owner only scope+uid, logout clears partial fields | Red71cd1db /47936796448 (input disabled after same-user relogin); fixed d900559: replace AI object before logout/reset-demo and onAuthLost/reconnect, invalidate old request. |
| P2 Enter sending loses composer focus | app.js renderChat disables active textarea | Red71cd1db /47936796448 (toBeFocused failed four projects); fixed d900559: pending composer readonly, controls disabled, no focus theft. |
| P2 demo Chinese days 11–14 silently edits day1 | api.js single Chinese digit regex | Red71cd1db /47936796448 (both SQL jobs ai-web mismatch on day0); fixed d900559: parse explicit numeral, refuse unrecognized/out-of-range days, preserve original plan. |
| P3 old message animation replays after mobile pane switch | chat-fresh marker never removed | Fixed d900559: remove after animationend and before pane switches. Keyboard+animation Playwright regression included in71cd1db. |

Feature green after fixes and cleanup foundation merge: HEAD6dc8e8b, push47938492916 and PR47938505746, both completed success (PostgreSQL/MySQL/Chromium/docker-smoke). CI browser fixture cleanup assertion passed on both PRs. No schema/storage/auth API change.

Latest gate integration: feature26d4407 merges foundation539ba82 after both merged origin/main@9a8044c. Push47972600739 / PR47972603509 completed success:40 files and120 smoke checks per SQL dialect,36 Chromium cases at390/1280 light/dark, actual fixture cleanup anddocker-smoke. Full-scope diff/ownership/escaping/schema/error/bounds/style review found no additional confirmed bug this session; no application source changed. This self-check does not replace Claude's newly arranged independent sessions. At handoff no new #16/#18 review feedback has arrived; keep both PRs open and prioritize incoming findings before main merge.

Additional outside-G observation: shared create-menu can close during page scroll before smart-trip click (one desktop-dark pre-AI failure in47914741791). Reported in PR#16 comment7495729509; G acceptance enters /#/ai after real password login, without modifying shared chrome.
