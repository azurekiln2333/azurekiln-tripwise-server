# Implement: four targets

> 2026-12-08: main moved to SQL storage. `rebase-sql.md` overrides the steps below where they conflict (line A dropped, line F added, no local tests, new owners). The checkboxes here track the original plan only.

## Steps

- [ ] 1. Claude: commit `test/helpers/prop.js` + `test/prop.test.js` on `feat/tw-invariants`; create the 5 branches/worktrees; dispatch p2–p5.
- [ ] 2. A (p2): corruption-safe load + tests; Windows rename retry; append log + compaction + replay + tests; indexes; equivalence property; before/after numbers.
- [ ] 3. B (p3): async scrypt + call sites; `scripts/bench/` + `npm run bench`; suite and CI timing; root cause of the intermittent failure if A has not found it; before/after numbers.
- [ ] 4. C (p4): `bug-map.md` for all 29 fix commits; properties under `test/props/`; fail-on-parent evidence per row.
- [ ] 5. E (p5): `slim-inventory.md`; evidence-backed deletions; catalog dedupe; feature-removal options with sizes.
- [ ] 6. D (Claude): `invariants.md`; bounded exhaustive checks; interleaving tests; TLA+ model + TLC run.
- [ ] 7. Claude: integrate on `feat/tw-four-targets`, npm test ×3, PR, CI, merge, cleanup, report numbers.

## Rules

- Each line: small verified commits, Conventional Commits, no attribution trailers, `npm test` green before each commit.
- Only edit owned files (design §1). Report cross-line issues instead of fixing them.
- Every claim in a report needs a number or a test name.
- No new npm dependencies.
- Do not change password-hash parameters, token formats or the `db.json` schema in a way the current code cannot read back.
- Report format: `DONE <line>: <commits>` / `tests: <pass>/<total>, smoke <x>/120` / `numbers: …` / `notes: …`, or `BLOCKED <line>: <reason>`.

## Validation

- `npm test` (unit + smoke) three consecutive passes.
- `node scripts/bench/bench-scale.js . 5000 100000 300` and `node scripts/bench/probe.js .` before/after.
- PR CI and main CI green (`test`, `docker-smoke`, `image`).

## SSO token-exchange diagnostics — 2026-12-08

专项授权覆盖本文件中的旧本机测试指令：只在 GitHub Actions 验证；本 owner 不接续 D、不合并 main、不修改任务 pointer。分支 `fix/tw-sso-diagnostics`；唯一可写 worktree `E:/MyNewProjects/Temp/azurekiln-tripwise-server-wt-tw-sso-diagnostics-20261208`，基线 `3f8bb7c68bd558d72f5e1ec867bae755d417c111`。

- [x] 新会话 `01a2562d-4298-7054-aa05-18fffdb056f3` 独立健康审计零模型错误；确认 `newapi/gpt-6.1-sol` / thinking `max`，不继承旧读信用，保留已有两处测试 WIP、从未 reset。
- [x] 完整读取本分支前后端、API/JS 类型契约、SQL schema、scripts/tests/e2e、前后端规范、父任务与相关归档。外部 manifest/coverage 记录 191 文件、27372 行，长文件分段续读；未读依赖、生成代码、lock 正文或图片。证据目录限定 `E:/MyNewProjects/Temp/azurekiln-tripwise-server-handoff-20261208/sso-diagnostics/`。
- [x] 静态 `trellis-check`：仅改 OIDC 客户端/路由测试与 opt-in mock token 错误响应夹具；原成功流程和 TTL gate 默认路径不变。补齐继承 WIP 中被替换掉的原测试声明，保留其余内容。红阶段不导入未实现的新导出，所有新断言通过现有 `exchangeCode` 或真实 callback 执行。
- [ ] 推送 tests-only 提交并核实红 CI：真实 HTTP 401 `invalid_client` / 400 `invalid_grant` 因缺失 `httpStatus`/`oauthError` 失败，真实 callback 日志缺失诊断分类而失败；无导入/语法/TypeError 噪声。
- [ ] 最小实现：`src/oidc.js` 只保留经整数范围校验的 HTTP 状态与六项 OAuth token 错误 allowlist；未知/非字符串/嵌套/换行/超长为 `unknown_error`，坏 JSON/超限为 `invalid_response`。`src/routes/oidc.js` token catch 只输出这两个安全字段，不输出 reason/message/cause 或任意提供方内容；回调仍 302 `auth_error=token_exchange_failed`。
- [ ] 补充元数据投影防御测试、更新 `platform-auth-admin.md` 安全合同，静态复查后提交推送；核实 PostgreSQL、MySQL、Playwright 与 Docker 全绿。
- [ ] 开 PR，记录精确 head/run 并保持工作树干净已推；交 Codex 派另一个新 Pi 会话全仓 bugs-only 独立审查，审查与修复全绿后才由 Codex 合 main。

回滚点：最小修复为单独 commit，可在分支上 revert；本 owner 不回滚继承 WIP 或其它 agent 改动。所有证据使用准确 SHA/run，不把未执行的本机测试或中断会话计为通过。
