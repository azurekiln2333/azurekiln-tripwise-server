# C5 执行清单（tw-pi-4，C6 完成后）

工作目录：`../tripwise-wt/tw-admin-panel`（分支 `feat/tw-admin-panel`，基于含 C2 的 `main`）。每步提交（Conventional Commits，无署名）并 `git push`。

> 2026-12-04 调度补充：此前主线发布门等待 GHCR 决策期间，由主 agent 在 `E:/MyNewProjects/Temp/azurekiln-tripwise-server-admin-panel-20261204` 建 worktree，基于 main 合入已通过 CI 的 C2 `359d1fb` 与 C4 `f7cdbfc` 供开发。该决策现已答复：保留现有 public 包，原私有假设作废；`05441d7` / `47355249144` 已恢复发布门。步骤 0 的 C2-main 检查延至正式合并门，先完成现有管理功能；步骤 9 同步 C3 最终端点。主线合并仍依次 C2、C3、C4、C5，未完成依赖不勾选最终验收。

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
- [x] 13. 分支 CI success（push 与 pull_request 两个 run，指向合入 C3 `b124cdd` 的那次提交）→ 回报 `DONE tw-admin-panel: <commits> | tests: pass | ci: <url> | notes: ...`；主线合并门仍由主 agent 控制，本任务不自行改 `main`

## 2026-12-04 接续补充

- [x] 按父 design 最后一节逐项保留原管理功能；C2 补齐 `trips.create`、本地账号修改、创建停用、昵称/标签搜索与发布筛选后接入。不得隐藏入口或以假保存替代。
- [x] 用户详情的关联行程、行程完整每日安排/备注、目的地详情、AI 刷新和清除筛选等浏览器验收逐项留证（`research/c5-acceptance-result.json`，56/56）。

## 浏览器验收证据（2026-12-04）

脚本：`research/c5-acceptance-20261204.js`（真实服务 + 真实管理 API）、`research/c5-sso-acceptance-20261204.js`（mock IdP + 真实服务）。两个脚本在任一用例失败时都会设置非零退出码，可用于 CI 拦截。

> 2026-12-04 独立审查复验：基线已同步至 `origin/main` `6b9b1e4`（`b108fe0`）。复验后主脚本 68/68、SSO 脚本 29/29，均退出码 0。

> 2026-12-04 13:15 UTC 最终合入：C3 定版 `b124cdd`（含 C2 `9c7cd92`）已 `merge --no-ff` 入本分支，零冲突；`src/config.js` 同时保留 C4 `parseWebApiOrigins`/`webApiOrigins` 与 C3 `splitList`。合入后本地 **167/167 + smoke 120/120**，`ENOENT`/`save failed` 命中 0（C3 `9996854` 的夹具修复已验证）。浏览器结果仍为下面已通过的 68/68 + 29/29，未重跑。

> 早期一次 `npm test` 曾出现 `fail 1`（167/166），当时未保存完整 stdout/stderr，失败用例与原因**未确定**；后续完整日志运行均为 167/167。此条保留为未知项，不作推断。

| 用例 | 操作 | 实际断言 | 结果 | 截图 |
| --- | --- | --- | --- | --- |
| 登录门禁 | 未登录访问 `/admin` | 渲染登录卡片而非无权限卡 | PASS | `research/c5-login-1280-light.png` |
| 普通用户无权限 | 普通账号登录 | 显示无权限，管理接口请求 0 次 | PASS | `research/c5-forbidden-1280-light.png` |
| 用户新增/搜索 | 新建 `成员甲`，昵称搜 `成员` | 列表仅剩 1 行 | PASS | — |
| 改账号+改名 | 编辑已有 `成员甲`：改昵称为 `成员乙`、改账号为 `c5-renamed-*` | 列表显示新昵称与新账号；新账号登录 200、旧账号 401 | PASS | — |
| 弹窗焦点 | 打开编辑器、按 Esc | `activeElement=edit-nickname`；Esc 后焦点回到触发按钮（`data-action=edit`） | PASS | — |
| 创建即停用 | 新建 `生来停用` 时勾选停用 | 管理 API `disabled=true`；该账号登录 403 | PASS | — |
| 停用→启用+重置密码 | 编辑停用，再取消停用并改密码 | 停用 403；旧密码 401、新密码 200 且 `disabled=false` | PASS | — |
| 删除用户 | 新建后点删除并确认 | 管理列表按账号查询命中 0 | PASS | — |
| 用户详情 | 打开详情弹窗 | 含来源/角色/状态与关联行程区块 | PASS | `research/c5-users-1280-light.png` |
| 用户关联行程（真实） | 归属转移后，用持有行程的目标用户查详情 | 详情含真实行程标题、`京都`、起止日期，且无空占位；原拥有者详情显示空占位 | PASS | `research/c5-user-trip-link-1280-light.png` |
| 行程每日活动（真实） | 用原拥有者令牌写入 2 条活动（第 1 天 `清水寺参拜` 09:30 带备注、第 2 天 `岚山竹林小火车` 14:00）后看详情 | 两条标题+时间均在；`第 1 天`/`第 2 天` 分组；活动备注原文在；无 `尚未添加安排` 占位 | PASS | `research/c5-trip-details-1280-light.png` |
| 行程详情其余字段 | 同一弹窗 | 归属账号、行程备注原文、`¥1,200`、`2026-12-11~2026-12-13` | PASS | 同上 |
| 归属转移 | 编辑改归属为目标用户，再用双方各自令牌读 `/api/trips` | 目标用户命中 1 条；原拥有者 0 条且列表 200 | PASS | — |
| 目的地草稿 | 新建不勾发布 | 前台目录不含；草稿筛选可见 | PASS | — |
| 目的地发布 | 勾选发布保存 | 前台目录出现 | PASS | `research/c5-destinations-1280-light.png` |
| 目的地详情 | 打开详情弹窗 | 亮点一/上午均在；标签 `验收`、`草稿`、`测试` 由 `。、,，` 拆分；状态已发布 | PASS | — |
| 清除筛选 | 搜索后点清除筛选 | 搜索框清空，行数恢复 | PASS | — |
| 操作记录 | 打开事件页 | 列出新增用户/目的地审计 | PASS | — |
| 取消 SSO 危险配置 | 关闭账号密码并保存（无 SSO 管理员） | 开关回退为开启并提示需先开启 SSO；服务端直连返回 409 `lockout_risk` | PASS | `research/c5-settings-lockout-1280-light.png` |
| AI 刷新 | 点 AI 面板刷新，监听响应 | 真实重拉 `/api/admin/settings`（≥1 次，200），页面状态与服务端 `ai.configured` 一致 | PASS | `research/c5-settings-1280-light.png` |
| 三态主题 | 依次选 系统/浅色/深色 | 存储 `system`，`data-theme` 依次 `null`/`light`/`dark` | PASS | `overview-1280-dark.png` 等 |
| hash 直达 | 打开 `/admin#users?q=admin` | 搜索框值为 `admin`，导航 `aria-current=page` | PASS | — |
| 窄屏 | 390 宽行程页 + 菜单按钮 | 溢出 0px；`data-open=true` 展开侧栏 | PASS | `research/c5-trips-390-light.png` |
| SSO 保存 | 设置页填 issuer/clientId/secret 保存 | `configured=true`；响应 `hasClientSecret=true` 且不含测试密钥；保存后输入框 `value=''` 且提示“已保存” | PASS | `research/c5-sso-form-1280-light.png` |
| SSO 测试连接 | 点“测试连接” | 命中 mock IdP 发现文档，显示授权端点 | PASS | `research/c5-sso-test-1280-light.png` |
| 回调地址复制 | 点“复制”后读剪贴板 | 剪贴板内容 == `/api/auth/oidc/callback` == IdP 实际收到的 `redirect_uri` | PASS | — |
| SSO 管理员登录 | 退出后点 SSO 登录 | 进入后台；会话 `source=sso`、`role=admin`；PKCE S256 + nonce + state | PASS | `research/c5-sso-sso-admin-1280-light.png` |
| 三项全关 | 关闭 password/register/huawei 后保存 | 持久值三项 false；effective methods 只剩 sso；`/api/auth/config` 只暴露 sso；四步清单 4/4 | PASS | `research/c5-sso-sso-only-1280-light.png` |
| 密码登录被拒 | 三项全关后调 `/api/auth/login` | 精确 403 `login_method_disabled`（非 400） | PASS | — |
| 锁死防护 | 密码已关时 PUT SSO `enabled=false` | 精确 409 `lockout_risk`；拒绝后 SSO 仍可用、系统仍可登录 | PASS | — |
| 仅 SSO 登录页 | 退出后看 `/admin` 登录卡片 | 无密码输入框、有 SSO 按钮，说明含提供方名称 | PASS | `research/c5-sso-login-sso-only-1280-light.png` |
| 前台只剩 SSO | 打开前台 `/` 登录页 | `#login` 内有 `[data-act="sso-login"]`，无密码输入框 | PASS | `research/c5-sso-front-sso-only-1280-light.png` |
| 仅 SSO 窄屏 | 390 宽看登录页 | 溢出 0px | PASS | `research/c5-sso-login-sso-only-390-light.png` |

合计：主验收 **68/68**、SSO 验收 **29/29**，控制台零错误（负向用例主动触发的 409 网络日志不计）。两个脚本失败时都会返回非零退出码。

## 与原需求的差异记录

- 新建用户时账号为必填（前端与后端均校验），因此“改名/改账号”用例走编辑路径验证，而非新建时留空。
- SSO 四步清单第 4 步（关闭账号密码与华为登录）取决于 huawei 开关持久值；三项全关后为 4/4，此前的 3/4 是 huawei 仍为 true 所致，与页面重载无关。


## 验证命令

```bash
npm test
node --test test/web-admin-api.test.js
node --check web/assets/admin.js && node --check web/assets/admin-api.js && node --check web/assets/api.js
node .trellis/tasks/archive/2026-12/12-02-tw-admin-panel/research/c5-acceptance-20261204.js
node .trellis/tasks/archive/2026-12/12-02-tw-admin-panel/research/c5-sso-acceptance-20261204.js
ADMIN_ACCOUNTS=admin01 DATA_DIR=$(mktemp -d) npm start   # 手测
gh run list --branch feat/tw-admin-panel --limit 3
git log --format=%B main..HEAD | grep -iE "co-authored-by|signed-off-by|generated with" && echo BAD || echo OK
```

## 回滚点

- 纯前端改动；合并后有问题 `git revert -m 1 <merge>`，管理 API 仍可用 curl 操作。

## 2026-12-05 最终集成收尾证据

- C1–C7及公开镜像修复全部合入；C7 PR #8 head e7b0f32，push47512114399/PR47512118430双绿后no-ff合入main d15b7ef。
- 合后npm test167/167 + smoke120/120，main run47512659210 completed success（test/docker-smoke/image），无产品范围外改动。
- v1.0.0-rc.1 run47513327601：test/docker-smoke/image/release全部success；GitHub Release非draft、prerelease=true。
- 匿名GHCR核实latest/main/sha-d15b7ef同digest 22b2af3ecfe48bc2fb72f53cc385131aebeb5d7d0c6f58b98411f6f630b28a40；1.0.0-rc.1为9ff03efcca95cc1f5e76445538cced687ed1ed02a007757d6382966b14d6a4a4。两者均含amd64/arm64；rc发布未移动main/latest/sha标签。
- 本地和远端仅main，worktree仅主树，open PR为空；回收使用git worktree move，文件保存在Temp/ARecyclerBin。仓库public；GHCR public由CI只读检查与匿名拉取证明。
- 容器按C7 PRD无Docker替代验收：CI真实构建/启动/健康/UID/持久目录/Compose校验与匿名镜像拉取通过；本机未运行Compose或Watchtower --run-once。
- API21组、浏览器24张、C4 88+17与C5 68+29验收通过，独立审查通过；README/spec已更新。真实IdP参数在实际部署时由用户配置，mock IdP验收已完成。
- 全历史Conventional Commits，署名尾注0；main从未force-push。归档记录提交后继续gh run watch，最终SHA/run以主面板最后验收回报为准。
