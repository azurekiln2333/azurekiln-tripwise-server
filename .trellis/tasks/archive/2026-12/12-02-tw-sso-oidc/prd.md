# C3 OIDC SSO 登录（授权码 + PKCE），零依赖

> 父任务：`../12-02-tripwise-web-platform/`。契约以父 `design.md` §3（`settings.sso` 存储形状）、§5、§6（OIDC 与 SSO 设置端点）、§7 为准。执行者：pi-2（`tw-pi-2`，`w7N:p4`），worktree `../tripwise-wt/tw-sso-oidc`，分支 `feat/tw-sso-oidc`。依赖：C1 的 `main`；第二阶段依赖 C2 合并后的 `main`。

## Goal

浏览器用户可通过标准 OIDC 提供方（Keycloak / Casdoor / Authentik / azurekiln-oauth2 等）登录，登录后获得与账号密码登录**完全相同形状**的站内令牌；管理员可在管理面板配置 SSO；配合 C2 的登录方式开关实现“只保留 SSO 登录”。

## Requirements

阶段一（不依赖 C2，可立即开始）：
1. `src/oidc.js`：discovery（`/.well-known/openid-configuration`，缓存 10 分钟）、JWKS 拉取与缓存（按 `kid`，未知 `kid` 时强制刷新一次）、PKCE S256、state、nonce、授权 URL 构造、code 换 token（`client_secret_basic`，无 secret 时作为公共客户端只带 `client_id`）、ID Token 验签（RS256 / ES256 / PS256；校验 `iss`、`aud`（含 `azp`）、`exp`、`iat`、`nonce`，60 秒时钟偏差）、可选 userinfo 补充 email/name。全部用 `node:crypto` + 全局 `fetch`，零依赖；响应体大小上限 1MB、请求超时 10 秒。
2. `src/secretbox.js`：AES-256-GCM 加解密，密钥取 `SETTINGS_ENCRYPTION_KEY`（hex 64 位或 base64 32 字节）或 `DATA_DIR/master.key`（首次生成，权限 0600）。格式 `v1:<iv>:<tag>:<ct>`（base64url）。
3. `src/sso-config.js`：读取/校验/保存 `settings.sso`（父 design §3 形状）、`sanitize()` 输出 SanitizedSso、env 首次播种（仅当 issuer 为空时）、`callbackUrl` 计算（`PUBLIC_URL` / `TRUST_PROXY` / Host）。
4. `src/routes/oidc.js`：`GET /api/auth/oidc/login`、`GET /api/auth/oidc/callback`、`POST /api/auth/sso/exchange`（父 design §6、§7）。失败原因码与前端约定一致：`sso_disabled | transaction_expired | state_mismatch | missing_code | provider_error | not_allowed | account_disabled | discovery_failed | token_exchange_failed | invalid_id_token | internal_error`。
5. 用户匹配与创建（父 design §7）：按 `(ssoIssuer, ssoSubject)`；`autoCreateUsers`；`allowedEmailDomains`（需 `email_verified === true`，缺省不视为已验证）；**绝不按 email 关联已有本地账号**；`adminSubjects`/`adminEmails` 提升为 admin；更新 `email`、`lastLoginAt`；写审计 `auth.sso_login`。
6. 测试：`test/helpers/mock-idp.js`（本地 `http.createServer`，RS256 密钥对用 `crypto.generateKeyPairSync`，实现 discovery/jwks/authorize/token，可配置返回错误 nonce/错误 aud/过期等）；`test/oidc.test.js` 覆盖完整流程与每个失败码。

阶段二（C2 合并进 main 后 `git merge main`）：
7. `PUT /api/admin/settings/sso`、`POST /api/admin/settings/sso/test`（`auth.requireAdmin`）；关闭 SSO 时调用 `settings.assertNotLockout`；保存时 `clientSecret` 为空/缺省表示不修改；写审计 `settings.sso`（不含 secret）。
8. `GET /api/admin/settings` 的 `sso` 字段改由 `sso-config.sanitize()` 提供（与 C2 协调：C2 先返回基于存储形状的脱敏结果，C3 替换为同形状的正式实现）。
9. 端到端测试：mock IdP 登录一个 `adminSubjects` 命中的用户 → 该用户成为 admin 且带 `ssoSubject` → 关闭 `password`/`register`/`huawei` 成功 → `/api/auth/config` 只剩 `sso` → `POST /api/auth/login` 403 `login_method_disabled`。
10. 文档 `docs/sso.md`：IdP 侧注册回调 `https://<域名>/api/auth/oidc/callback`、所需 scope、env 播种示例、反向代理 `PUBLIC_URL`/`TRUST_PROXY`、只留 SSO 的操作顺序与应急恢复。

## Acceptance Criteria

- [x] mock IdP 全流程（`test/oidc.test.js:47`）：`/api/auth/oidc/login?next=/admin` 302 到 IdP（含 `code_challenge_method=S256`、`state`、`nonce`）→ 回调 302 到 `/admin#sso_code=...` → `POST /api/auth/sso/exchange` 返回 `{ access_token, refresh_token, token_type, expires_in, user }`，`user.source === 'sso'`（`:75-81`）。
- [x] 交换码只能使用一次（`test/oidc.test.js:91` 重复交换 400 `invalid_grant`）；缺 cookie / 重放回调为 `transaction_expired`（`:111`、`:277`、`:305`）；`next` 非白名单回落到 `/`（`:176`）。
- [x] 交换码 60 秒过期、事务 10 分钟过期：由 `test/oidc-ttl.test.js` 进程内真实 handler + mock IdP 覆盖，仅替换全局 `Date.now` 推进时间（不等待、不改生产代码）：交换码「`CODE_TTL_MS-1` 仍 200 / 越过 TTL 后未消费码 400 `invalid_grant` 且 `access_token`、`refresh_token` 均 `undefined`」；事务「`TRANSACTION_TTL_MS-1` 回调 302 且带 `sso_code` / 另建事务越过 10 分钟后 302 `transaction_expired` 且不含 `sso_code`」。反证：去掉 `grant.expiresAt` 判定→交换码用例红；去掉 `transaction.expiresAt` 判定→事务用例红，确认两例真实卡住边界。
- [x] 失败场景各返回对应 `auth_error`：state 不匹配与 IdP 返回 `error`（`:98`）、`missing_code`（`:233`）、`transaction_expired`（`:111`/`:277`/`:305`）、nonce/aud/iss/签名/过期（`:203` 五类一律 `invalid_id_token`）、域名不在白名单 `not_allowed`（`:370`/`:622`）、停用用户 `account_disabled`（`:436`）、SSO 未启用 `sso_disabled`（`:157`）；`discovery_failed`（`:516`）。
- [x] 同一 email 的本地账号不会被 SSO 登录接管（`test/oidc.test.js:390`）：新建独立 SSO 用户（`ssoUser.id !== localUser.id`、`source === 'sso'`、`role === 'user'`），本地账号仍可用密码登录且 id 不变。
- [x] db.json 中只有 `clientSecretEnc`（`test/oidc.test.js:507-508`，`v1:` 前缀）；任何 API 响应、审计、日志都不含 secret 明文（`:470` 全例）；`GET /api/admin/settings` 返回 `hasClientSecret: true` 且不含 `clientSecretEnc`（`:487-488`、`:597`）。
- [x] 删除 `master.key` 且未设置 `SETTINGS_ENCRYPTION_KEY` 时，解密失败返回 `discovery_failed` 而不是崩溃，且 `/api/health` 仍 200（`test/oidc.test.js:516`）。注：日志提示恢复密钥未单独断言。
- [x] 阶段二端到端用例通过（`test/oidc.test.js:642`）：`adminSubjects` 命中提权为 admin（同一 `user.id`）→ 防锁死 `lockout_risk` 拒绝 → 关闭 `password`/`register`/`huawei` 成功 → `/api/auth/config` 的 `methods` 只剩 `sso: true`（`:688`）→ `POST /api/auth/login` 403 `login_method_disabled`（`:698`）。
- [x] `npm test` 全绿（116/116 node tests + smoke 120/120，2026-12-04 本轮复跑，含新增 2 例过期边界）；分支 CI 见下；提交规范、无署名（`main..HEAD` 扫描无 co-authored-by/signed-off-by/generated with）。
