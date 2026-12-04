# C3 技术设计

契约：父 `design.md` §3、§5、§6、§7。实现参考（只读，ESM → 本项目 CommonJS 改写，不要整段复制其结构）：

| 参考 | 位置 |
|---|---|
| discovery / JWKS / PKCE / 授权 URL / 换 token / ID Token 验签 / identity / isAllowed / transaction | `D:\My2KProjects\cnb2api-panel\src\auth.mjs`（`discoverProvider` L128、`loadJwks` L161、`createPkce` L179、`buildAuthorizationUrl` L187、`exchangeAuthorizationCode` L202、`verifyIdToken` L244、`identityFromClaims` L357、`isAllowed` L391、`createTransaction` L399） |
| 登录 / 回调路由、cookie、safeReason、重定向 | `D:\My2KProjects\cnb2api-panel\src\app.mjs`（约 L260–380） |
| master.key + AES-256-GCM | `D:\My2KProjects\cnb2api-panel\src\legacy-store.mjs`（约 L141–190） |
| mock IdP 与流程测试 | `D:\My2KProjects\cnb2api-panel\test\panel-auth.test.mjs`（mock L60–100，流程 helper L211–300） |

## 1. 模块

```
src/oidc.js          协议：discover(issuer)、loadJwks(uri, {forceRefresh})、createPkce()、
                     buildAuthorizationUrl(cfg, {...})、exchangeCode(cfg, {...})、verifyIdToken(cfg, idToken, {nonce})、
                     fetchUserInfo(...)；内部 fetchJson 带超时/大小上限；错误统一抛 OidcError(reason)
src/secretbox.js     encrypt(plain) / decrypt(boxed) / keyStatus()
src/sso-config.js    getStored()、getDecrypted()（内部用，含明文 secret，绝不外泄）、sanitize()、
                     validateAndSave(input, actor)、seedFromEnv()、callbackUrlFor(req)
src/sso-users.js     upsertSsoUser(identity, cfg) → { user } | throws OidcError('not_allowed'|'account_disabled')
src/routes/oidc.js   registerRoutes(router)：login、callback、exchange（阶段二追加 admin sso 两端点，
                     或放 src/routes/admin-sso.js —— 二选一，避免改 C2 的 routes/admin.js）
```

`server.js` 只新增 `oidcRoutes.registerRoutes(router)` 一行；`config.js` 新增 `publicUrl`、`trustProxy`、`oidcAllowInsecureHttp`、`settingsEncryptionKey` 与 env 播种项；`.env.example` 末尾追加 `# ---- SSO / OIDC（C3） ----` 段落。

## 2. 路由需要的原始响应能力

现有 `ctx.json` 只能发 JSON。302 重定向与 `Set-Cookie` 直接用 `ctx.res.writeHead(302, { Location, 'Set-Cookie', 'Cache-Control': 'no-store' })` + `ctx.res.end()`，不改 router。Cookie 解析写一个小函数读 `ctx.req.headers.cookie`。

## 3. 流程

**login**：`sso.enabled && configured` 否则 302 `/?auth_error=sso_disabled`；`next` ∈ {`/`, `/admin`} 否则 `/`；discovery（失败 → `discovery_failed`）；生成 txid/state/nonce/verifier，存 `transactions: Map<txid,{state,nonce,verifier,redirectUri,next,expiresAt}>`（10 分钟、上限 500，超出淘汰最旧）；`Set-Cookie: tw_oidc=<txid>; HttpOnly; SameSite=Lax; Path=/api/auth/oidc; Max-Age=600`（请求为 https 或 `X-Forwarded-Proto=https` 且 TRUST_PROXY 时加 `Secure`）；302 到授权端点。

**callback**：清 cookie；取并删除事务；检查 `error` 参数 → `provider_error`；`timingSafeEqual(state)`；code 长度 ≤ 4096；换 token（失败 `token_exchange_failed`）；验 ID Token（失败 `invalid_id_token`）；可选 userinfo（`sub` 必须一致）；`upsertSsoUser`；生成一次性 `ssoCode`（32 字节随机 base64url）存 `codes: Map<code,{userId,expiresAt}>`（60 秒）；302 `<next>#sso_code=<code>`。任何失败 302 `<next>?auth_error=<reason>`（`next` 未知时为 `/`）。日志只记 reason，不记 code/token。

**exchange**：`{ code }` → 取出即删除；过期/不存在 → 400 `{ error: 'invalid_grant', error_description: 'SSO 登录凭证无效或已过期，请重新登录' }`；用户停用 → 403 `account_disabled`；返回 `{ ...auth.issueLocalTokens(user), user: auth.publicUser(user) }`。

## 4. 用户映射

- identity = `{ issuer, subject: sub, email, emailVerified, name: name || preferred_username || email 前缀, username: preferred_username }`。
- 查 `ssoIssuer === issuer && ssoSubject === subject`；存在 → 更新 `email`、`lastLoginAt`、（命中管理员列表时）`role = 'admin'`。
- 不存在：`autoCreateUsers === false` → `not_allowed`；`allowedEmailDomains` 非空且（无 email / `email_verified !== true` / 域名不匹配）→ `not_allowed`；否则 `db.createUser({ account, nickname, source: 'sso' })` 后 `Object.assign(user, { email, ssoIssuer, ssoSubject, role })` 并 `db.scheduleSave()`（**不改 db.js 的 createUser 签名**，减少与 C2 冲突）。
- account 生成：`sso:<规范化 preferred_username 或 email 本地部分>`，只保留 `[a-z0-9._-]`，截断 32；冲突追加 `-2`、`-3`…；仍需满足现有账号查找（小写）。
- `adminSubjects` 命中 `sub`，或 `adminEmails` 命中且 `email_verified === true` → admin；缺省不视为已验证，严格遵循父 design §7。

## 5. 设置保存校验（阶段二）

- `issuer`：https URL（`OIDC_ALLOW_INSECURE_HTTP=1` 时允许 `http://localhost|127.0.0.1`），无 userinfo/hash；保存前不强制联网（联网校验由 `/sso/test` 做）。
- `clientId` 1–200；`clientSecret` 可选（空 = 保持原值；显式 `null` = 清除）；`scope` 必须包含 `openid`；`providerName` 1–40；数组字段每项 trim、去重、≤ 50 项。
- `enabled: true` 需 `configured`；`enabled: false` 前调用 `settings.assertNotLockout({ password: settings.getLoginMethods().password, ssoEnabled: false })`。
- `/sso/test`：对提交的草稿（未提交则用当前配置）做 discovery + JWKS 拉取，返回 `{ ok, issuer, authorizationEndpoint, tokenEndpoint }` 或 `{ ok: false, error: '<reason>', error_description }`。

## 6. 测试

- `test/helpers/mock-idp.js`：`startMockIdp({ issuerPath, clientId, clientSecret, claims, tamper })` → `{ issuer, stop(), setClaims(), setTamper() }`；`/authorize` 直接 302 回 `redirect_uri?code=&state=`（自动同意），记录 `code_challenge` 并在 `/token` 校验 `code_verifier`；`tamper` 支持 `wrongNonce | wrongAud | wrongIss | expired | badSignature | providerError`。
- `test/oidc.test.js`：用 `startServer({ OIDC_ALLOW_INSECURE_HTTP: '1', SSO_ENABLED: '1', OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, OIDC_ADMIN_SUBJECTS })`（env 播种），`fetch(..., { redirect: 'manual' })` 手动跟随重定向并携带 cookie。
- 阶段二用例见 PRD 9。

## 7. 安全清单

- 开放重定向：`next` 白名单；回调 URL 来自配置/计算，不接受请求参数。
- 令牌不进 URL：只有一次性 `sso_code` 在 fragment 中。
- 内存 Map 都有上限与过期清理（每次写入时顺带清理）。
- `fetch` 只访问 issuer 发现文档声明的端点；端点必须为 https（本地开发开关除外）。
