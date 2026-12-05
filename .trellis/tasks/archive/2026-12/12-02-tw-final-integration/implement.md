# C7 执行清单（codex）

前置：C1、C6、C2、C3、C4、C5 均已合并到 `main`，`main` CI 绿，对应分支与 worktree 已删除。每步提交（Conventional Commits，无署名）并推送。

- [x] 0. 自检（父 implement.md §0）；`git switch main && git pull --ff-only`；`git branch -a` 确认只剩 `main`（否则先按父 design §11 处理遗留分支）；`python ./.trellis/scripts/task.py start .trellis/tasks/12-02-tw-final-integration`
- [x] 1. `git worktree add ../tripwise-wt/tw-final-integration -b feat/tw-final-integration main`
- [x] 2. 编写 `research/regression.mjs`，跑 design §2 全部检查，结果写入 `research/regression.md`；失败项逐个修复（`fix(<scope>): ...`），复测至全部 PASS
- [x] 3. 截图（design §3）存 `research/screens/`；视觉问题修复（`style(web): ...` / `fix(admin-web): ...`）
- [x] 4. （有 Docker 时）构建版与拉取版 compose 走查、`watchtower --run-once`；结果补进 `research/regression.md`
- [x] 5. `docs: rewrite readme as project entry point`：README 按 design §4；`.env.example` 去重排序（`chore(config): tidy env example sections`）
- [x] 6. `docs(spec): record web platform conventions`：更新 `.trellis/spec/backend/`、`.trellis/spec/frontend/`
- [x] 7. `chore(trellis): record final integration regression`：提交 `research/` 与 journal
- [x] 8. 推送分支 → `gh run watch` 成功 → 主工作树 `git merge --no-ff -m "chore(merge): merge feat/tw-final-integration into main" feat/tw-final-integration` → `npm test` → `git push` → `gh run watch` 等 `main` 全绿（含 `image`）
- [x] 9. 回收：main CI 成功后删除已合并远端分支；用 `git worktree move` 移入 `E:/MyNewProjects/Temp/ARecyclerBin/`，保留文件并注销 worktree，最后删除本地分支（按用户最新目录规则，不删除工作文件）
- [x] 10. 发布链路验证（design §5）：预发布标签 `v<version>-rc.1`，四个作业 success，Release 为 prerelease，GHCR 标签齐全
- [x] 11. 收尾核对（design §6 整段）全部满足；`docker pull ghcr.io/azurekiln2333/azurekiln-tripwise-server:latest`（或 `gh api` 包版本查询）
- [x] 12. `task.py finish` + `task.py archive`：全部子任务与父任务；journal 记录；`git status --porcelain` 为空（归档产生的改动以 `chore(trellis): archive tripwise web platform tasks` 提交，推送后再次确认 `main` CI 绿）
- [x] 13. 中文交付摘要已写入本页末尾；本面板最终回复附最终 SHA/run（父 implement.md §6 最后一条）

## 验证命令

```bash
npm test
node .trellis/tasks/archive/2026-12/12-02-tw-final-integration/research/regression.mjs http://127.0.0.1:18787
gh run list --branch main --limit 5
gh run list --commit "$(git rev-parse origin/main)" --json workflowName,status,conclusion
git branch -a && git worktree list
```

## 回滚点

- 第 8 步合并前随时可丢弃分支；合并后 `git revert -m 1 <merge>`。
- 预发布标签有问题：`gh release delete v<version>-rc.1 --yes --cleanup-tag`，修复后用 `-rc.2` 重来（不复用同名标签）。

## 2026-12-05 主 agent 执行证据

- C1–C6 已全部合入 main@a05d444，CI 47504301383 completed success；feature 分支/worktree 已回收。C7 实际工作树 E:/MyNewProjects/Temp/azurekiln-tripwise-server-final-integration-20261205。
- regression.mjs 21 组真实 HTTP/持久化检查通过；旧目录对照76e8744；登出明确吊销旋转后的 access/refresh；SSO-only三403、防锁死409、同一数据目录应急重启全部通过。

- 2026-12-05 断流续接：已保存API回归提交29978e4，PR #8已开；24张Edge截图（390/1280、light/dark、前后台全部方式/仅SSO、概览/设置）通过，主agent目检contact sheet无布局溢出，独立API reviewer通过。下一步提交浏览器证据，完成文档/spec、PR CI和预发布。
- [x] 2026-12-05 再次续接检查点：当前会话 turn_context 核实 gpt-6-astra / ultra；截图证据已保存。提交前一次 npm test 的网关测试文件进程整体退出，日志没有断言或退出原因；单文件 TAP 复验 12/12、完整 npm test 167/167 + smoke120/120 通过，未据此虚构根因或修改产品代码。详细日志保存在 Temp/final-audit-20261205。

- 收口审查：README/环境模板/五份文档34d5b31、持久后端/前端spec3e57074已完成；独立审查四处契约错误已修正。b6d9b23补齐SSO-only的CSP监听，24张截图复验通过。npm test167/167+smoke120/120；无产品代码变更。容器采用PRD允许的CI替代，具体证据见research/regression.md。

## 2026-12-05 最终集成收尾证据

- C1–C7及公开镜像修复全部合入；C7 PR #8 head e7b0f32，push47512114399/PR47512118430双绿后no-ff合入main d15b7ef。
- 合后npm test167/167 + smoke120/120，main run47512659210 completed success（test/docker-smoke/image），无产品范围外改动。
- v1.0.0-rc.1 run47513327601：test/docker-smoke/image/release全部success；GitHub Release非draft、prerelease=true。
- 匿名GHCR核实latest/main/sha-d15b7ef同digest 22b2af3ecfe48bc2fb72f53cc385131aebeb5d7d0c6f58b98411f6f630b28a40；1.0.0-rc.1为9ff03efcca95cc1f5e76445538cced687ed1ed02a007757d6382966b14d6a4a4。两者均含amd64/arm64；rc发布未移动main/latest/sha标签。
- 本地和远端仅main，worktree仅主树，open PR为空；回收使用git worktree move，文件保存在Temp/ARecyclerBin。仓库public；GHCR public由CI只读检查与匿名拉取证明。
- 容器按C7 PRD无Docker替代验收：CI真实构建/启动/健康/UID/持久目录/Compose校验与匿名镜像拉取通过；本机未运行Compose或Watchtower --run-once。
- API21组、浏览器24张、C4 88+17与C5 68+29验收通过，独立审查通过；README/spec已更新。真实IdP参数在实际部署时由用户配置，mock IdP验收已完成。
- 全历史Conventional Commits，署名尾注0；main从未force-push。归档记录提交后继续gh run watch，最终SHA/run以主面板最后验收回报为准。


## 2026-12-05 断流恢复检查点

- [x] 收到 watchdog `provider/stream failure: stream disconnected` 后恢复；当前主面板再次核实 `gpt-6-astra ultra`，全局配置为 astra/high，以实际面板为准。
- [x] C1–C7 已合入 main@d15b7ef；main CI 47512659210 三个作业成功；v1.0.0-rc.1 CI 47513327601 四个作业成功，Release 为 prerelease；仓库和 GHCR 保持 public。
- [x] 归档前 Windows 清理失败已定位到 test/admin.test.js 两个夹具：应先等待 server.stop()，再回收外部 DATA_DIR。修复仅调整测试清理；admin 专项 9/9，全量 167/167 + smoke 120/120，独立只读审查通过。
- [x] fix/tw-test-cleanup fe4e00c，PR #9 push 47521763645 / PR 47523166218 双绿后 no-ff 合入 main@1e7dca8；合后 167/167 + smoke120/120、main CI 47524410800 success，分支已删除，worktree 和登记文件已移入 ARecyclerBin 保留。
- [x] 恢复归档 stash f44d726995651f5e1f023cbb018b8c0250119c1c，保留本次恢复记录，提交任务归档并推送；核对最终仅 main、无开放 PR、最新 main 所有工作流 success。

### 归档续接状态（2026-12-05）

- [x] 恢复归档 stash，保留断流检查点和全部验收文件；修复 C4 脚本仓库根定位及 JSONL/执行命令的归档路径。
- [x] fix/tw-task-archive 分支提交/PR 全绿后合入，核对 main CI、公开镜像、仅 main 分支与无开放 PR，再更新收尾复选框。
- 上节“最终集成收尾证据”是 d15b7ef 时点快照；本次归档和测试清理修复的最终验证仍按此处续接，不把旧快照当成当前分支已清空。


## 2026-12-05 最终收尾复核

- [x] 测试清理修复 PR #9：fe4e00c → main@1e7dca8，push47521763645 / PR47523166218 / main47524410800 全部 success；Windows 先停服务后回收目录。
- [x] 归档 PR #10：5ec728d → main@32bd63c，push47525745895 / PR47526307169 / main47527424262 全部 success；独立审查 PASS，125 个原任务文件全部保留，57 个 JSONL 引用解析通过。
- [x] 合后 npm test 167/167、smoke120/120；归档脚本根目录与 helper 加载检查通过。全部父子任务已归档，task.py list 返回 0。
- [x] 32bd63c 时点：本地/远端仅 main；未合入分支为空；worktree 仅主树；开放 PR=0；工作树干净；Conventional Commits 检查通过、署名尾注=0。两个收尾 worktree 和 Git 登记目录均回收到 Temp/ARecyclerBin，保留文件。
- [x] 仓库 public；main47527424262 的 image job 公开包检查与匿名拉取成功。本机匿名 registry 再核对 latest/main/sha-32bd63c 同 digest 359dfa95a08d8be4a9cda2755da0dc18da13587a92c6fec088455919aed65eea，均含 linux/amd64、linux/arm64；1.0.0-rc.1 仍为 9ff03efcca95cc1f5e76445538cced687ed1ed02a007757d6382966b14d6a4a4。
- 中文交付摘要：C1–C7 全部完成，包括前后台真实 API、OIDC/SSO-only、防锁死、同端口托管、Compose/Watchtower、公开多架构镜像和 CI/CD。默认镜像 ghcr.io/azurekiln2333/azurekiln-tripwise-server:latest；按 README 配好 .env 后 docker compose up -d，免 docker login。真实 IdP issuer/client/secret 与回调注册由部署者提供；本机无 Docker，容器按 PRD 采用 CI 替代验收。
- 本记录只含文档与 Trellis 状态；提交后主 agent 继续 gh run watch 并复核 origin/main，最终 SHA/run 在本面板最终回复给出。

- 最终文档提交前一次 Windows 全量测试 166/167：auth-gateway-compat.test.js:87 等待删除结果落盘 5 秒超时。原始 final-record-npm.log 与回收目录 tripwise-gateway-owners-mSiKQm-1796479493561 保留；db.json 仍为旧数据，db.json.tmp 已正确删除用户/行程/收藏并记录 user.delete，证据定位到原子替换未完成，原日志未捕获子进程错误码，未确定具体失败原因。新增 Temp 日志采集后单文件 10 轮（20/20 用例）通过、完整 final-record-npm-diagnostic.log 167/167 + smoke120/120 通过，无 db save failed；未更改产品数据层，未把复验通过当作原失败根因已解决。
