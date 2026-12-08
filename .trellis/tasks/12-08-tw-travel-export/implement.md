# Implement: calendar and print export

Planning only. This checklist does not mark product code implemented or reviewed.

## Before dispatch

- [x] Audit existing share action/public allowlist and browser entry scripts on main `52d11b8`.
- [x] Inspect RFC 5545 content-line folding, TEXT, UID and DTSTAMP requirements.
- [x] Record selection/privacy, event/date, serialization, print and failure contracts in `design.md`.
- [ ] Finish current integrations and accepted baseline repairs.
- [ ] T03 merged and green; read its final civil-time resolver signature/ambiguity contract and bind this design to it.
- [ ] Recheck source paths and ownership against the then-current approved main; identify T07 state without introducing a fake reminder feature.

## Implementation sequence

1. Assign one fresh Pi sol/max session with explicit ultra-long context. Full repository/spec/task/test reading before any edit; own only export modules/wiring/tests and own records. No local execution.
2. Push tests-only coverage for export selection, stable identity, date representation, escaping/folding and unchanged source. Read actual PostgreSQL/MySQL red logs; reject missing-module/fixture failures as behavior evidence.
3. Implement the pure allowlist/event/ICS path with the reviewed T03 resolver. Commit/push the smallest scoped change and inspect exact-head CI.
4. Add genuine browser regressions for download, selection and print preview in all four existing projects, covering server and demo, existing share availability and account/base invalidation. Verify red before the owned UI change.
5. Add compact dialog/action/print styles with existing tokens and accessibility patterns. Inspect green browser/download/print-media and cleanup evidence. Do not use forced clicks, skips or retries.
6. Update the frontend export contract and own task/journal records. Each verifiable step gets its own lowercase Conventional Commit, at most 72 characters and no attribution. Stage only owned files.
7. Freeze final SHA; verify local=remote=PR and clean. Exact final push and PR must each pass PostgreSQL, MySQL, Chromium and docker-smoke; report image/release skips accurately.
8. A different new Pi reads the complete repository and final diff, reviews bugs only and verifies CI independently. Fix accepted findings with red/green evidence and obtain a fresh final review.
9. Coordinator merges no-ff, verifies exact-main CI including image, recycles the worktree and removes merged refs. Record outcome here; only then archive.

## Final evidence

- [ ] Source-preservation, selected-field privacy, stable UID and RFC byte-level assertions pass.
- [ ] Civil dates, floating times, UTC instants and DST choice/error match T03.
- [ ] Downloaded ICS contents and multi-page print selection verified in four projects and demo.
- [ ] Existing share, editing and all trip controls remain available.
- [ ] Exact final push/PR/main runs and independent review recorded.

Whole-session model errors require preserving the checkpoint and a new session; no inherited reading credit. Keep evidence outside the repository under the existing Temp handoff and never commit runtime artifacts.
