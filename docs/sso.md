# OIDC SSO 登录配置

行程有谱支持标准 OIDC（授权码 + PKCE）登录，可用于 Keycloak / Casdoor / Authentik / azurekiln-oauth2 等提供方。
SSO 默认关闭，开启后与账号密码登录并存，也可以在面板里把密码登录关掉、只保留 SSO。

## 1. 在 IdP 侧注册客户端

| 项目 | 值 |
|---|---|
| 回调地址（Redirect URI） | `https://<你的域名>/api/auth/oidc/callback` |
| 授权类型 | Authorization Code |
| PKCE | 必须支持 `S256` |
| Scope | `openid profile email`（至少 `openid`） |
| 客户端认证 | `client_secret_basic`；公共客户端可留空 secret |

回调地址必须与服务端计算出来的一致。服务端按下列顺序决定回调地址：

1. 面板里保存的 `callbackUrl`；
2. 环境变量 `PUBLIC_URL` + `/api/auth/oidc/callback`；
3. 请求头推导（只有 `TRUST_PROXY=1` 才信任 `X-Forwarded-Proto` / `X-Forwarded-Host`）。

反代部署时推荐显式设置 `PUBLIC_URL=https://<域名>`，避免推导错误。

## 2. 通过面板配置

SSO 只能在管理后台配置，不从 `.env` 读取，也不会从旧环境变量自动导入。先按[管理员文档](admin.md#首个管理员初始化)用启动日志中的初始管理员账号和密码登录后台，再进行以下操作：

1. 打开 `/admin` → 设置 → SSO 提供方。
2. 填写显示名称、Issuer（HTTPS 地址）、Client ID 与 Client Secret。公共客户端可不填 Secret，仍使用 PKCE。
3. Scope 默认 `openid profile email`，必须包含 `openid`。核对只读回调地址，与 IdP 注册的地址保持一致；必要时展开设置自定义回调地址。
4. 按需设置自动创建用户、允许的邮箱域名、管理员 Subject 与管理员邮箱；列表每行一条。管理员邮箱只有在 IdP 返回已验证邮箱时才会提权。
5. 点击“测试连接”，确认 discovery 与 JWKS 可访问；测试不会保存草稿。
6. 开启 SSO 并保存，随后用 SSO 完成一次登录，确认可以进入后台。保存立即生效，无需重启。

默认关闭 SSO，显示名称为“统一身份认证”，Issuer、Client ID 与 Secret 为空，允许自动创建用户，邮箱域名和管理员白名单为空。已保存的 Secret 只显示“已保存，留空不修改”；留空或不提交保持原值，勾选清除才会删除，填写新值则替换。

需要用管理 API 配置时，使用管理员令牌调用：

```text
PUT  /api/admin/settings/sso        保存设置（clientSecret 留空 = 保持原值，null = 清除）
POST /api/admin/settings/sso/test   对草稿做 discovery + JWKS 连通性测试
GET  /api/admin/settings            读取设置（只返回 hasClientSecret，绝不回显明文）
```

保存时若关闭 SSO，会先经过防锁死护栏：只要持久保存的密码登录开关已关闭，就返回 `409 lockout_risk`，存储保持原样。`FORCE_PASSWORD_LOGIN=1` 不会绕过这项检查；需先在面板保存开启密码登录。

## 3. 部署密钥与回调地址

`.env` 中只保留加密密钥与反向代理等部署配置，例如：

```dotenv
# 64 位 hex 或 32 字节 base64；留空则使用 DATA_DIR/master.key
SETTINGS_ENCRYPTION_KEY=
PUBLIC_URL=https://tripwise.example.com
TRUST_PROXY=1
```

由 Compose 或 `node --env-file=.env src/server.js` 加载；`npm start` 本身不读取 `.env`。这些变量不保存 SSO 提供方的业务参数。

`SETTINGS_ENCRYPTION_KEY` 与 `DATA_DIR/master.key` 一旦丢失，已保存的 Client Secret 无法解密，
登录会返回 `discovery_failed` 并在日志提示恢复密钥（服务本身不崩溃，其它登录方式照常）。请与数据库一起备份。

## 4. 用户匹配规则

- 只按 `(issuer, sub)` 匹配已有账号，**绝不按 email 关联本地账号**，防止同一邮箱被 IdP 账号接管。
- `autoCreateUsers=false` 时，未匹配到的身份返回 `not_allowed`。
- `allowedEmailDomains` 非空时，要求 IdP 返回 `email_verified === true` 且域名命中，否则 `not_allowed`。
- `adminSubjects` 命中的 `sub` 直接成为管理员；`adminEmails` 命中的邮箱**必须** `email_verified === true`。

## 5. 只保留 SSO 登录

1. 先在面板确认 SSO 已启用且 `configured` 为 true；
2. 用 SSO 登录一个会被提升为管理员的账号（`adminSubjects` / `adminEmails` 命中）；
3. 在面板关闭「账号密码登录」「注册」「华为账号登录」。

第 3 步的护栏要求存在一个未停用的 SSO 管理员，否则返回 `409 lockout_risk`。
完成后 `GET /api/auth/config` 的 `methods` 为 `{"password":false,"register":false,"huawei":false,"sso":true}`；
`POST /api/auth/login`、`/api/auth/register`、`/api/auth/huawei` 均返回 `403 login_method_disabled`。

## 6. 应急恢复

- 临时开启密码登录：设置 `FORCE_PASSWORD_LOGIN=1` 并重启。它只影响「有效」开关，不会改写持久设置，
  也不能用来绕过防锁死护栏关闭 SSO；处理完请尽快移除。
- 忘记本地管理员密码：由另一个可用管理员在后台重置。若没有可用管理员，但有能登录的已有账号，先停止服务，再使用同一 `DATA_DIR` 执行 `node scripts/grant-admin.js <account>`，启动后以该账号原有认证方式登录并处理。脚本只启用、提权并撤销旧会话，不创建用户或重置密码；完整命令见[离线授予管理员权限](admin.md#离线授予管理员权限)。
- 需要彻底停用 SSO：设置 `FORCE_PASSWORD_LOGIN=1` 进入面板后，先开启密码登录，再关闭 SSO。

## 7. 失败原因码

回调失败时会 302 到 `/?auth_error=<reason>`（`next=/admin` 时为 `/admin?auth_error=<reason>`）：

| reason | 含义 |
|---|---|
| `sso_disabled` | SSO 未启用或未配置 |
| `transaction_expired` | 登录事务超过 10 分钟或 cookie 缺失 |
| `state_mismatch` | `state` 与事务不符 |
| `missing_code` | 回调缺少授权码 |
| `provider_error` | IdP 返回了 `error` |
| `discovery_failed` | 无法获取 discovery 文档 / 解密 clientSecret 失败 |
| `token_exchange_failed` | 授权码换令牌失败 |
| `invalid_id_token` | ID Token 验签或 claims 校验失败 |
| `not_allowed` | 域名不在白名单、未验证邮箱或不允许自动创建 |
| `account_disabled` | 本地账号已停用 |
| `internal_error` | 其它内部错误（详见服务端日志） |

回调成功时 302 到 `/#sso_code=<code>`（或 `/admin#sso_code=<code>`），随后前端用一次性码换令牌：

```text
POST /api/auth/sso/exchange   {"code": "<sso_code>"}
→ { access_token, refresh_token, token_type, expires_in, user }
```

该码 60 秒过期且只能用一次。

## 8. 安全说明

- clientSecret 以 AES-256-GCM 加密存储在 `db.json` 的 `clientSecretEnc`，任何 API 响应、日志、审计都不含明文。
- 令牌不进入 URL：URL 里只有一次性 `sso_code`。
- `next` 仅允许 `/` 与 `/admin`，其它值回落到 `/`。
- SSO 提供方设置只保存在 `db.json` 的 `settings.sso`。面板保存与登录流程读取同一份实时配置，
  保存后不需重启，不会出现多份设置相互覆盖。旧 `.env` 的升级处理见[升级说明](../README.md#升级说明)。
- 关闭 SSO 后，进行中的回调与已签发的一次性码在下发任何新凭证前重新读取实时开关：
  回调返回 `sso_disabled` 而不是新 `sso_code`，`/api/auth/sso/exchange` 返回 403 `sso_disabled`。
  已经建立会话的令牌不受影响（与父契约一致）。
- 无法 percent-decode 的 `tw_oidc` cookie（如 `%E0%A4%A`）按缺失事务处理，回调返回
  `transaction_expired` 的安全重定向，不会抛 `URIError` 变成 500。

## 9. 回归验证

以下场景由本地 mock IdP 与配置测试覆盖，零外部依赖：登录流程见 `test/oidc.test.js`，到期边界见 `test/oidc-ttl.test.js`，防锁死与有效开关见 `test/sso-config.test.js`、`test/login-methods.test.js`。

覆盖场景包括：
失效/重放的 `state` 与事务 cookie、`nonce`/`aud`/`iss`/过期/签名篡改、缺失授权码、
一次性码重放与 60 秒过期、未验证邮箱与不在白名单的域名、本地同邮箱账号不被接管、
停用账号、未启用 SSO、关闭 SSO 后回调/兑换被拒、坏 cookie 走 `transaction_expired`、
关闭 SSO 的防锁死护栏、`FORCE_PASSWORD_LOGIN=1` 不能绕过持久 `password=false`、
响应/审计/`db.json` 不含 secret 明文、丢失 `master.key` 时 `discovery_failed` 而不崩溃。

相关文档：[项目入口](../README.md) · [管理员与恢复](admin.md) · [管理后台](admin-panel.md) · [Web 登录](web.md) · [部署](deploy.md)。
