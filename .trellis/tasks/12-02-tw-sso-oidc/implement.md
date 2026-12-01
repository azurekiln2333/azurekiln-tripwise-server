# C3 执行清单（tw-pi-2）

工作目录：`../tripwise-wt/tw-sso-oidc`（分支 `feat/tw-sso-oidc`）。每步提交（Conventional Commits，无署名）并 `git push`。

阶段一：
- [ ] 0. `python ./.trellis/scripts/task.py start .trellis/tasks/12-02-tw-sso-oidc`；读 AGENTS.md 项目规则、父 prd/design、本任务 prd/design、`.trellis/spec/backend/index.md`、design 表中的 cnb2api-panel 参考
- [ ] 1. `feat(sso): add aes-gcm secret box for settings`：`src/secretbox.js` + `test/secretbox.test.js`
- [ ] 2. `test(sso): add mock oidc provider helper`：`test/helpers/mock-idp.js`
- [ ] 3. `feat(sso): add zero-dependency oidc client`：`src/oidc.js` + `test/oidc-client.test.js`（验签算法、iss/aud/nonce/exp 错误）
- [ ] 4. `feat(sso): add sso config storage and env seeding`：`src/sso-config.js`、`config.js`、`.env.example` 段落
- [ ] 5. `feat(sso): add oidc login, callback and code exchange routes`：`src/sso-users.js`、`src/routes/oidc.js`、`server.js` 一行注册
- [ ] 6. `test(sso): cover oidc login flow and failure reasons`：`test/oidc.test.js`
- [ ] 7. 阶段一完成 → 推送，CI 绿 → 向 codex 回报 `PROGRESS tw-sso-oidc: phase1 done, waiting for C2 merge`

阶段二（codex 通知 C2 已合并后）：
- [ ] 8. `git merge main`（解决 `server.js` / `config.js` / `.env.example` 冲突），`npm test`
- [ ] 9. `feat(admin): add sso settings and connection test endpoints`（`requireAdmin`、防锁死、审计、sanitize 接入 `GET /api/admin/settings`）
- [ ] 10. `test(sso): cover sso-only login lockdown end to end`
- [ ] 11. `docs(sso): document oidc provider setup and sso-only mode`：`docs/sso.md`
- [ ] 12. 自检：`npm test`；`git grep -nE "clientSecret[^E]" -- src | grep -v sso-config.js` 复核没有外泄路径；分支 CI success
- [ ] 13. 回报 `DONE tw-sso-oidc: <commits> | tests: pass | ci: <url> | notes: ...`

## 验证命令

```bash
npm test
node --test test/oidc.test.js test/oidc-client.test.js test/secretbox.test.js
gh run list --branch feat/tw-sso-oidc --limit 3
git log --format=%B main..HEAD | grep -iE "co-authored-by|signed-off-by|generated with" && echo BAD || echo OK
```

## 回滚点

- SSO 默认关闭；即使合并后出问题，`SSO_ENABLED` 不设置、面板不开启即不影响现有登录。整体可 `git revert -m 1 <merge>`。
