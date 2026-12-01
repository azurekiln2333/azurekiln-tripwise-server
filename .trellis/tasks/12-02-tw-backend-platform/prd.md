# C2 后端平台：角色/停用、管理 API、目的地入库、登录方式开关、/api/auth/config

> 父任务：`../12-02-tripwise-web-platform/`。**契约以父 `design.md` §3–§6 为准**，本文件不重复契约细节。执行者：pi-1（`tw-pi-1`，`w7N:p2`），worktree `../tripwise-wt/tw-backend-platform`，分支 `feat/tw-backend-platform`。依赖 C1 已合并的 `main`。

## Goal

让后端具备管理面板与“只留 SSO 登录”所需的全部服务端能力（SSO 协议本身除外，见 C3）。

## Requirements

1. **数据迁移**（父 design §3）：`db.load()` 幂等补齐 `role`/`disabled`/`updatedAt`/`lastLoginAt`、`settings`（含 `loginMethods` 默认全开与 `sso` 默认存储形状）、`events`、`destinations`（从 `src/catalog.js` 播种，`published: true`）。旧 db.json 可直接升级，再次启动不重复播种。
2. **身份**（父 design §4）：`publicUser` 带 `role`；停用用户的令牌失效（401）、登录/刷新/华为登录返回 403 `account_disabled`；本地 JWT 优先于网关自省（access 与 refresh 两条路径）；登录成功更新 `lastLoginAt`；`ADMIN_ACCOUNTS` 提升；`auth.requireAdmin`；`scripts/grant-admin.js`。
3. **登录方式开关**（父 design §5）：`src/settings.js`；服务端强制 403 `login_method_disabled`；防锁死 409 `lockout_risk`；`FORCE_PASSWORD_LOGIN=1` 应急。
4. **公共接口**：`GET /api/auth/config`；`/api/destinations`、`/api/destinations/:id`、收藏校验改为读 DB 且只认已发布目的地（响应形状不变：`{ destinations }` / `{ destination }`）；`/api/health` 不变。
5. **管理 API**（父 design §6 “管理”表中除 `PUT /api/admin/settings/sso`、`POST /api/admin/settings/sso/test` 外的全部端点），所有写操作写审计事件。
6. **测试**：`test/admin.test.js`、`test/login-methods.test.js`、`test/migration.test.js`（复用 C1 的 `test/helpers/server.js`），`npm test` 全绿。
7. **文档**：`docs/admin.md`（管理员授予方式、登录方式开关与防锁死、应急恢复 `FORCE_PASSWORD_LOGIN` / `grant-admin.js`）。不改 README（C7 统一汇总）。

## Acceptance Criteria

- [ ] 旧格式 db.json（无新字段）启动后自动迁移；连续启动两次 `destinations` 数量不变。
- [ ] 非管理员访问任一 `/api/admin/*` → 403 `forbidden`；未登录 → 401。
- [ ] 管理员可：列出/搜索/新增/编辑/停用/重置密码/设角色/删除用户；列出/查看/编辑/转移/删除行程；增删改目的地并切换发布；读设置；改登录方式；读审计。
- [ ] 任何响应中都不出现 `passwordHash`、`huaweiUnionId`、`huaweiOpenId`、`clientSecretEnc`。
- [ ] 不能停用/降级/删除自己；不能移除最后一个可用管理员（409）。
- [ ] 关闭 `password` 后 `POST /api/auth/login` → 403 `login_method_disabled`；关闭 `register` → 注册 403；关闭 `huawei` → 华为登录 403；`/api/auth/config` 的 `methods` 同步变化。
- [ ] 在没有“SSO 有效开启 + 带 `ssoSubject` 的管理员”时关闭 `password` → 409 `lockout_risk`；`password` 与 `sso` 不能同时为关。
- [ ] `FORCE_PASSWORD_LOGIN=1` 时即使设置关闭，`password` 仍有效。
- [ ] 停用用户：现有 access token 立即 401；refresh 403 `account_disabled`。
- [ ] 草稿目的地不出现在 `/api/destinations`，也不能被收藏（404 现有文案）。
- [ ] `npm test` 全绿；`gh run list --branch feat/tw-backend-platform --limit 1` success。
- [ ] 所有提交为 Conventional Commits、无署名。
