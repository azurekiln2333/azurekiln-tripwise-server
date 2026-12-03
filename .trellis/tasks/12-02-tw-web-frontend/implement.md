# C4 执行清单（tw-pi-3）

工作目录：`../tripwise-wt/tw-web-frontend`（分支 `feat/tw-web-frontend`）。每步提交（Conventional Commits，无署名）并 `git push`。

- [x] 0. `python ./.trellis/scripts/task.py start .trellis/tasks/12-02-tw-web-frontend`；读 AGENTS.md 项目规则、父 prd/design §6 §8、本任务 prd/design、`.trellis/spec/frontend/index.md`、`quality-guidelines.md`
- [x] 1. `test(web): add vm sandbox for browser scripts`：`test/helpers/web-sandbox.js` + 一个加载 api.js 的冒烟用例
- [ ] 2. `feat(web): default to same-origin api and stop silent demo fallback`：api.js 连接状态机（design §1）+ 用例 1–4
- [ ] 3. `feat(web): add auth config and sso return handling`：api.js design §2 §3 + 用例 5–7
- [ ] 4. `feat(web): render login methods from server config`：app.js 登录页、连接卡片、文案、删除 `openSso`
- [ ] 5. `feat(web): show admin entry and sso account details`：菜单入口、账号信息、`account_disabled`
- [ ] 6. `fix(web): use deployed origin for share links`：share.js / share.html
- [ ] 7. `docs(web): document web connection and sso return flow`：`docs/web.md`
- [ ] 8. 自检：`npm test`；`for f in web/assets/*.js; do node --check "$f"; done`；`git grep -nE "box-shadow:\s*[^n]|border-radius:\s*(1[3-9]|[2-9][0-9])px" -- web/assets/style.css web/assets/share.css` 无新增；`git diff --stat main -- web/admin.html web/assets/admin.js web/assets/admin.css` 为空
- [ ] 9. 联调（C2/C3 已合并进 main 时）：`git merge main`；`npm start` 后按 prd 验收逐条手测（只剩 SSO 时登录页、`/?auth_error=...`）；未合并则在回报 notes 中写明“联调留给 C7”
- [ ] 10. 视觉检查：有无头浏览器则 `msedge --headless=new --window-size=390,844 --screenshot=...` 与 1280 宽各一张（浅/深色），保存到本任务 `research/`；否则写明手工检查结果
- [ ] 11. 分支 CI success → 回报 `DONE tw-web-frontend: <commits> | tests: pass | ci: <url> | notes: ...`

## 验证命令

```bash
npm test
node --test test/web-api.test.js
for f in web/assets/*.js; do node --check "$f" || exit 1; done
gh run list --branch feat/tw-web-frontend --limit 3
git log --format=%B main..HEAD | grep -iE "co-authored-by|signed-off-by|generated with" && echo BAD || echo OK
```

## 回滚点

- 只改 web/ 与新增测试；合并后有问题 `git revert -m 1 <merge>`，服务端不受影响。
