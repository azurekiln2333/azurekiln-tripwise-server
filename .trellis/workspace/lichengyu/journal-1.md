# Journal - lichengyu (Part 1)

> AI development session journal
> Started: 2026-12-01

---

## 2026-12-02 — Tripwise 平台执行启动

- 主 agent 模型配置与面板均核实 gpt-6-astra xhigh；阅读父任务规划，激活 C1。
- 起点 master@76e8744；无远端；保留现有 AI WIP、参考 demo、本地工具状态。
- C1 冒烟遇到系统 ENOBUFS，独立 TCP 动态端口监听复现；Weixin PID 54540 占 29,998 个连接。已在本面板请求用户批准关闭微信，未擅自终止。
- 下一步：释放套接字资源后重跑 smoke，按 C1 顺序逐步提交，然后创建私有 GitHub 仓库并验证 CI。


### C1 验证与私有远端

- 端口复测恢复，未执行关闭微信动作。AI smoke 120/120，导入 18 文件，静态集成 9/9。
- 私有远端已创建、默认 main；C1 走 feat/tw-repo-bootstrap / PR #1，遵守新增 PR 门。
- 无头 Edge 检查首页/管理页/分享页：无 JS/CSP 错误，图片加载通过。原始 share.js 的三处转义缺失已独立修复。
- 主要提交：113a40a、983f57a、2a2b746、2cd4394、577f35c、cff30d0。分支 CI 46797176548 success。


## Session 1: Complete C1 and prepare parallel delivery
<!-- trellis-session: v=2 fp=71ab5e0a0a28b819 -->

**Date**: 2026-12-02
**Task**: Complete C1 and prepare parallel delivery
**Branch**: `main`

### Summary

Private repository main established; PR 1 merged; 9 integration tests and 120 smoke assertions passed; main CI 46799791713 success

### Git Commits

| Hash | Message |
|------|---------|
| `848812d` | chore(merge): merge feat/tw-repo-bootstrap into main |

### Status

[OK] **Completed**

## Session 2: C3 SSO resume — confirm phase-1 core and hold for C2

<!-- trellis-session: v=2 fp=9c3d1a7e55b2f0c4 -->

**Date**: 2026-12-04
**Task**: 12-02-tw-sso-oidc (C3 OIDC SSO)
**Branch**: `feat/tw-sso-oidc`

### Summary

Resumed after a connection-reset rotation. Active-task pointer had been lost and was restored via `task.py start`. Confirmed the previously "uncommitted" sso-config draft was in fact already delivered as `1c915c4` and pushed; no unpushed commits existed. Re-verified the C2 boundary: every C2 interface is guarded by `typeof` so nothing is faked, and `assertNotLockout` uses `{ password, ssoEnabled }`. Local `npm test` green (38/38 node + 120/120 smoke). PR #5 CI all success. `origin/main` still lacks C2 (PR #2 open), so users/routes/admin work stays blocked pending the main agent's merge SHA.

### Verification

| Check | Result |
|-------|--------|
| `npm test` | 38/38 node tests, smoke 120/120 |
| PR #5 CI | runs 47200685217, 47200695575 both success |
| Branch state | clean, HEAD == origin/feat/tw-sso-oidc |
| C2 dependency | not merged into origin/main |

### Status

[WAIT] Phase 1 core complete; blocked on C2 merge for phase 2.

## 2026-12-04 — core review fix (session 01a23dc9)

- Context: branch `feat/tw-sso-oidc`, clean tree, no unpushed commits; `origin/main` still without C2 (PR #2 OPEN).
- Fixed review finding: `verifyIdToken` threw `TypeError` (surfaced as `internal_error` in callback) when a correctly signed ID token carried a non-object payload. `decodeSegment` now rejects `null`/array/scalar as `OidcError('invalid_id_token')`; added regression covering null, array, string, number, boolean with real RS256 signatures.
- Commit `91a51f1 fix(oidc): reject non-object id token payloads as invalid`, pushed; CI run `47208140227` success.
- `npm test`: 39/39 node tests, smoke 120/120.
- `src/sso-users.js` written but intentionally left uncommitted until C2 merges, so routes and its integration tests land with real C2 interfaces.
- Remaining: phase 2 waits for the main agent's C2 merge SHA notification.

## 2026-12-04 — rotation resume (session 01a23613)

- Previous session died with `UND_ERR_SOCKET`; resumed in worktree `tw-sso-oidc` / branch `feat/tw-sso-oidc` on `newapi/deepseek-v4.1-flash` thinking `max`.
- Verified inherited state: HEAD `91a51f1`, eight commits ahead of `main`, tree only carries `implement.md`, `journal-1.md` edits plus untracked `src/sso-users.js` — nothing lost.
- Dependency still unmet: `origin/main=e21950b` has no C2; PR #2 open, PR #5 open/draft with `test` check success on `91a51f1`. `git merge-tree` against main is clean but the settings contract still needs the real C2 storage to land.
- Baseline re-run (`TEST_TMP_DIR=...-20261204`): `node --test` 39/39, smoke 120/120.
- Next: commit the S3 user mapping with its own tests (pure parent-design §7 contract, independent of C2), push, then keep the settings/routes work blocked.

### Delivered: identity → user mapping

- `812bfbb feat(sso): map oidc identities to local users` adds `src/sso-users.js` and `test/sso-users.test.js` (9 cases).
- Review fixes folded in before committing: `autoCreateUsers === false` now rejects unknown identities *before* the domain checks so existing SSO users can still sign in with auto-creation off; removed a redundant per-domain verified loop; guarded `findUserBySso` against a non-array `listUsers()`.
- Contract pinned by tests: match on `(issuer, subject)` only, a local account with the same email is never taken over, same subject under a different issuer is a different user, `allowedEmailDomains` and `adminEmails` both require `email_verified === true`, `adminSubjects` needs no email.
- `npm test`: 48/48 node tests, smoke 120/120. CI run `47215169076` success on `812bfbb`; PR #5 head is `812bfbb`.
- Still blocked on C2 (`origin/main=e21950b`, PR #2 open) for `src/routes/oidc.js`, the `server.js` registration, and `test/oidc.test.js`.

### Pre-review follow-up (main agent, 2026-12-04)

- Review flagged `isSsoAdmin` using a truthy check on `emailVerified`, so a string `'false'` from an IdP was treated as verified. Fixed in `d6c57ac fix(sso): require strict verified email for admin promotion` — now `!== true` short-circuits, matching `upsertSsoUser`. Regression covers `'true'`, `'false'`, `1`, `{}`, `[]`, `'yes'`, `undefined` plus the `adminSubjects` bypass.
- `npm test`: 49/49 node tests, smoke 120/120. CI run `47226205428` success on `d6c57ac`.
- Two review items stay parked until C2 merges: (1) the `createSsoConfig` adapter must bind real `db.load().settings.sso`, a saving `setSso`, `getLoginMethods` and `settings.assertNotLockout`, audit via `db.addEvent`, with `applySeed` on startup — the 409 pristine-store lockout case gets an integration test then; (2) the same-email local user assertions in `sso-users.test.js` must move off `undefined` to the C2 `null` defaults.
