# C1 执行清单（codex）

> 2026-12-04 更正：下文 private/私有创建步骤是已执行的历史事实，来源为规划者假设而非用户要求；该假设已作废。仓库与现有 GHCR 包均为 public，不需重新创建仓库或包。

- [x] 0. `python ./.trellis/scripts/task.py start .trellis/tasks/12-02-tw-repo-bootstrap`
- [x] 1. `node scripts/smoke.js` 通过 → `git add .env.example README.md scripts/smoke.js src/config.js src/server.js src/routes/ai.js` → `git commit -m "feat(ai): add llm-backed chat and itinerary endpoints"`
- [x] 2. 追加 `.gitignore` / `.gitattributes`（design §1#2、§2）→ `git status` 确认 `history.json`、`.qfli/`、`demo/`、`588c64fc-*/` 不再出现 → 提交
- [x] 3. 复制参考 demo 到 `web/`（排除隐藏目录与 `*.artifact.json`）→ `diff -r` 对比原件 → `node --check web/assets/*.js` → 提交
- [x] 4. 实现 `src/static.js`，改 `server.js` / `config.js` / `.env.example`（design §3、§4）→ 用 `curl -i` 手测 → 提交
- [x] 5. 测试 helper + 测试 + `package.json` + `.node-version` + `scripts/ci-backend.sh` → `npm test` 绿 → 提交
- [x] 6. `.github/workflows/ci.yml` → 提交
- [x] 7. 核对 spec 与实现一致（`.trellis/spec/backend/index.md` 的测试/目录描述），必要时修正并提交；归档 `00-bootstrap-guidelines`（`python ./.trellis/scripts/task.py archive 00-bootstrap-guidelines`，以脚本 `--help` 为准）
- [x] 8. `git branch -m master main` → `gh repo create ... --private --source . --remote origin --push` → `gh run watch` → 绿
- [x] 9. 全量提交检查：`git log --format='%h %s'` 全为 Conventional Commits；`git log --format=%B | grep -iE "co-authored-by|signed-off-by|generated with"` 无输出
- [x] 10. `task.py finish` → `task.py archive 12-02-tw-repo-bootstrap` → 提交 `chore(trellis): archive repo bootstrap task` → push → CI 绿
- [x] 11. 回到父任务 implement.md §4 的阶段 B（准备 pi、派发 C2/C3/C4/C6）

## 验证命令

```bash
npm test
curl -si localhost:8787/ | head -20
curl -si localhost:8787/admin/ | head -5                                    # 301
curl -si localhost:8787/assets/style.css | grep -i etag
curl -s -o /dev/null -w "%{http_code}\n" localhost:8787/.env                # 404
curl -s -o /dev/null -w "%{http_code}\n" "localhost:8787/%2e%2e/package.json"  # 404
curl -s localhost:8787/api/nope                                             # JSON 404
gh run list --branch main --limit 3
```

## 回滚点

## 2026-12-02 执行记录

- 自检通过：配置与当前面板均为 gpt-6-astra xhigh。
- 步骤 1 尚未通过：冒烟报 `connect ENOBUFS` / `listen ENOBUFS`，独立 TCP 监听复现。Weixin PID 54540 占 29,998 个连接，等待用户批准释放进程资源后重跑。
- Actions 发布接口已核实：checkout v7.0.1、setup-node v7.1.0；参考项目 `.node-version` 为 26.12.1，本机 Node 为 v24.15.0。

- 步骤 1–7 每步一个提交，可 `git revert` 单步回退；步骤 8 之前没有远端，任何问题都可以本地修正。

- 端口已恢复；120 项 smoke 通过。私有仓库 main 基线已创建；C1 改走 feat/tw-repo-bootstrap + PR #1，符合新分支规则。
- 原样导入 18 文件并字节验证；share.js 原件丢失正则转义，独立修复提交 2a2b746。
- 静态托管验证通过；npm test 为 9 tests + 120 smoke；无头 Edge 在 18787 端口（api 参数指向同源）验证三个页面无 JS/CSP 错误、图片加载正常。
- push CI run 46797176548 completed success，PR CI 等待确认。

- 完成：main 合并 848812d，main CI 46799791713 success，PR #1 MERGED，分支已清理。归档后转父任务调度。
