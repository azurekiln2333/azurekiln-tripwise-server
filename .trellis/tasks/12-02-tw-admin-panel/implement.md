# C5 执行清单（tw-pi-4，C6 完成后）

工作目录：`../tripwise-wt/tw-admin-panel`（分支 `feat/tw-admin-panel`，基于含 C2 的 `main`）。每步提交（Conventional Commits，无署名）并 `git push`。

> 2026-12-04 调度补充：主线发布门等待用户决定 GHCR 可见性时，由主 agent 在 `E:/MyNewProjects/Temp/azurekiln-tripwise-server-admin-panel-20261204` 建 worktree，基于 main 合入已通过 CI 的 C2 `359d1fb` 与 C4 `f7cdbfc` 供开发。步骤 0 的 C2-main 检查延至正式合并门，先完成现有管理功能；步骤 9 同步 C3 最终端点。主线合并仍依次 C2、C3、C4、C5，未完成依赖不勾选最终验收。

- [x] 0. 确认 C2 已合并（分支侧合入 C2 最终 `9c7cd92` → `da2bac0`）；`python ./.trellis/scripts/task.py start .trellis/tasks/12-02-tw-admin-panel`；读 AGENTS.md 项目规则、父 prd/design §5 §6 §8、本任务 prd/design、前端 spec、C2 的 `docs/admin.md`
- [x] 1. `feat(admin-web): add admin api client with demo adapter`：`web/assets/admin-api.js`、`admin.html` 脚本顺序；`test/web-admin-api.test.js`（沙箱 helper 若不存在则同时新增）— `5fbdd0c`
- [x] 2. `feat(admin-web): gate admin panel behind admin login`：阶段机、登录卡片、无权限、离线状态、顶栏退出 — `59dcd81`，`e9d1d36` 修正在 `show()` 前读取 `S.phase` 导致登录卡片不出现
- [x] 3. `feat(admin-web): load overview from admin api` — `59dcd81`
- [x] 4. `feat(admin-web): manage users through admin api` — `8317a1d`
- [x] 5. `feat(admin-web): manage trips through admin api` — `b14db97`
- [x] 6. `feat(admin-web): manage destinations through admin api` — `b14db97`
- [x] 7. `feat(admin-web): add login method switches with lockout guidance` — `67d3477`
- [x] 8. `feat(admin-web): add events view` — `67d3477`
- [x] 9. C3 合并后：`git merge --no-commit feat/tw-sso-oidc`（`0a28fbb`）→ `327852e`；SSO 表单、测试连接、回调地址复制、只留 SSO 引导已就位（`67d3477`）；`src/config.js` 冲突两侧均保留（C3 `splitList` + C4 `parseWebApiOrigins`/`webApiOrigins`）
- [x] 10. C4 合并后：`refactor(web): drop browser-side sso entry storage` — `386e922`（删 api.js `SSO_KEY`/`sso` 块与导出）
- [x] 11. `docs(admin-web): document admin panel and sso-only setup`：`docs/admin-panel.md` — `f3e26be`
- [x] 12. 自检：`npm test`（165/165）+ smoke 120/120；`node --check` 三个脚本；`git grep -n "TW.sso\|SSO_KEY" web/` 为空；无头浏览器验收 390/1280 浅深色，截图与 JSON 存本任务 `research/`
- [ ] 13. 分支 CI success → 回报 `DONE tw-admin-panel: <commits> | tests: pass | ci: <url> | notes: ...`（**待主线合并门**：C5 未合并入 `main`，主线发布门未绿前不勾选）

## 2026-12-04 接续补充

- [x] 按父 design 最后一节逐项保留原管理功能；C2 补齐 `trips.create`、本地账号修改、创建停用、昵称/标签搜索与发布筛选后接入。不得隐藏入口或以假保存替代。
- [x] 用户详情的关联行程、行程完整每日安排/备注、目的地详情、AI 刷新和清除筛选等浏览器验收逐项留证（`research/c5-acceptance-result.json`，56/56）。

## 浏览器验收证据（2026-12-04）

脚本：`research/c5-acceptance-20261204.js`（真实服务 + 真实管理 API）、`research/c5-sso-acceptance-20261204.js`（mock IdP + 真实服务）。

| 用例 | 操作 | 实际断言 | 结果 | 截图 |
| --- | --- | --- | --- | --- |
| 登录门禁 | 未登录访问 `/admin` | 渲染登录卡片而非无权限卡 | PASS | `research/c5-login-1280-light.png` |
| 普通用户无权限 | 普通账号登录 | 显示无权限，管理接口请求 0 次 | PASS | `research/c5-forbidden-1280-light.png` |
| 用户新增/搜索 | 新建 `成员甲`，昵称搜 `成员` | 列表仅剩 1 行 | PASS | — |
| 编辑+停用 | 改名 `成员乙`、设密码、勾选停用 | 停用账号登录 403 | PASS | — |
| 重置密码+重新启用 | 同弹窗改密码为 `Testing-777888`、取消停用 | 旧密码 401、新密码 200 且 `disabled=false` | PASS | — |
| 删除用户 | 新建后点删除并确认 | 管理列表按账号查询命中 0 | PASS | — |
| 弹窗键盘/焦点 | 打开编辑器、按 Esc | `activeElement=edit-nickname`；Esc 关闭弹窗 | PASS | — |
| 用户详情 | 打开详情弹窗 | 含来源/角色/状态与关联行程区块 | PASS | `research/c5-users-1280-light.png` |
| 行程详情 | 归属 `c5-owner-*` 新建行程后看详情 | 显示归属账号、备注原文、每日安排分组、`¥1,200`、`2026-12-11~2026-12-13` | PASS | `research/c5-trip-details-1280-light.png` |
| 归属转移 | 编辑改归属为目标用户 | 目标用户令牌读 `/api/trips` 命中该行程（1 条）；原拥有者 0 条且列表 200 | PASS | — |
| 目的地草稿 | 新建不勾发布 | 前台目录不含；草稿筛选可见 | PASS | — |
| 目的地发布 | 勾选发布保存 | 前台目录出现 | PASS | `research/c5-destinations-1280-light.png` |
| 目的地详情 | 打开详情弹窗 | 亮点一/上午 均在；标签 `验收`、`草稿`、`测试` 由 `。、,，` 拆分；状态已发布 | PASS | — |
| 清除筛选 | 搜索后点清除筛选 | 搜索框清空，行数恢复 7 | PASS | — |
| 操作记录 | 打开事件页 | 列出新增用户/目的地审计 | PASS | — |
| 取消 SSO 危险配置 | 关闭账号密码并保存 | 开关回退为开启并提示需先开启 SSO；服务端直连返回 409 `lockout_risk` | PASS | `research/c5-settings-lockout-1280-light.png` |
| AI 刷新 | 点 AI 面板刷新 | 重新拉取设置后仍渲染状态面板 | PASS | `research/c5-settings-1280-light.png` |
| 三态主题 | 依次选 系统/浅色/深色 | 存储 `system`，`data-theme` 依次 `null`/`light`/`dark` | PASS | `overview-1280-dark.png` 等 |
| hash 直达 | 打开 `/admin#users?q=admin` | 搜索框值为 `admin`，导航 `aria-current=page` | PASS | — |
| 窄屏 | 390 宽行程页 + 菜单按钮 | 溢出 0px；`data-open=true` 展开侧栏 | PASS | `research/c5-trips-390-light.png` |
| SSO 保存 | 设置页填 issuer/clientId/secret 保存 | `configured=true`，密钥不回显 | PASS | `research/c5-sso-form-1280-light.png` |
| SSO 测试连接 | 点“测试连接” | 命中 mock IdP 发现文档，显示授权端点 | PASS | `research/c5-sso-test-1280-light.png` |
| 回调地址复制 | 点“复制”后读剪贴板 | 剪贴板 == `/api/auth/oidc/callback`，且为 IdP 收到的 `redirect_uri` | PASS | — |
| SSO 管理员登录 | 退出后点 SSO 登录 | 进入后台；会话 `source=sso`、`role=admin`；PKCE S256 + nonce + state | PASS | `research/c5-sso-sso-admin-1280-light.png` |
| 仅 SSO 登录 | 有 SSO 管理员后关闭账号密码 | `/api/auth/config` → `password:false, sso:true`；密码登录 403；四步清单推进 | PASS | `research/c5-sso-sso-only-1280-light.png` |
| 仅 SSO 登录页 | 退出后看登录卡片 | 无密码输入框，存在 SSO 按钮；390 宽无横向滚动 | PASS | `research/c5-sso-login-sso-only-1280-light.png`、`c5-sso-login-sso-only-390-light.png` |

合计：主验收 56/56、SSO 验收 21/21，控制台零错误。

## 验证命令

```bash
npm test
node --test test/web-admin-api.test.js
node --check web/assets/admin.js && node --check web/assets/admin-api.js && node --check web/assets/api.js
node .trellis/tasks/12-02-tw-admin-panel/research/c5-acceptance-20261204.js
node .trellis/tasks/12-02-tw-admin-panel/research/c5-sso-acceptance-20261204.js
ADMIN_ACCOUNTS=admin01 DATA_DIR=$(mktemp -d) npm start   # 手测
gh run list --branch feat/tw-admin-panel --limit 3
git log --format=%B main..HEAD | grep -iE "co-authored-by|signed-off-by|generated with" && echo BAD || echo OK
```

## 回滚点

- 纯前端改动；合并后有问题 `git revert -m 1 <merge>`，管理 API 仍可用 curl 操作。
