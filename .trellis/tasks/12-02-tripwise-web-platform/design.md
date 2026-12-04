# 技术设计（父任务：跨子任务的统一契约）

> 子任务的 design.md 只写各自细节；**本文件是唯一的跨层契约来源**。任何子任务需要改动本文件中的契约，必须先由 codex 更新本文件并提交，再通知相关 pi。

## 1. 总体架构

```
浏览器 ──► :8787 Node(零依赖, src/server.js)
              ├── /api/**            JSON API（现有 + admin + auth/config + oidc）
              ├── / , /index.html    web/index.html   用户端
              ├── /admin, /admin.html web/admin.html  管理端
              ├── /share, /share.html web/share.html  分享页（只读，链接内含快照）
              └── /assets/**         web/assets/**    静态资源
数据: DATA_DIR(默认 ./data, 容器 /app/data) → db.json + .dev-jwt-secret + master.key
```

- 仍为 CommonJS、Node 内置模块、零 npm 依赖。`engines.node` 升到 `>=22`（使用全局 `fetch`、`crypto.webcrypto`、`node:test` 及 `node --test` glob）。`.node-version` 与 cnb2api-panel 对齐为 `26.12.1`，Dockerfile `ARG NODE_VERSION=26.12.1`。
- 前端零构建：`web/` 下原样 HTML/CSS/JS，来源于参考 demo。

## 2. 静态托管（C1 实现）

- 新模块 `src/static.js`：`serveStatic(req, res, pathname) → boolean`，在路由未命中 `/api/` 前缀时调用。
- 路径映射：`/`→`index.html`，`/admin`→`admin.html`，`/share`→`share.html`，其余按 `web/` 相对路径；`path.resolve` 后必须仍在 `WEB_DIR` 内（防穿越），拒绝 `..`、NUL、反斜杠、点文件。
- `WEB_DIR` 可由 env 覆盖（默认 `<repo>/web`）。
- 仅 GET/HEAD；MIME 表：html/js/css/json/svg/png/jpg/jpeg/webp/ico/woff2/txt。
- 缓存：HTML `Cache-Control: no-cache`；其它 `Cache-Control: public, max-age=300` + `ETag`（mtime+size），支持 `If-None-Match` → 304。镜像更新后客户端最多 5 分钟拿到新资源。
- 安全头（所有响应）：`X-Content-Type-Options: nosniff`、`Referrer-Policy: same-origin`、`X-Frame-Options: DENY`。HTML 额外 CSP：`default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`（若与参考前端冲突，以浏览器实测为准调整并在 spec 记录）。
- 未命中的非 API 路径返回 404 纯文本；`/api/**` 未命中保持现有 JSON 404。
- CORS：保留现有 `*` 默认（Bearer 令牌、无凭据 cookie），新增 `CORS_ORIGINS` env（逗号分隔，配置后只回显白名单）。

## 3. 数据模型变更（db.json）

```jsonc
{
  "users": [{
    "id": "uuid", "account": "lowercase", "nickname": "...", "passwordHash": "...|null",
    "source": "local|gateway|huawei|sso",
    "role": "user|admin",            // 新增，缺省视为 user
    "disabled": false,               // 新增
    "email": "...|null",             // 新增（SSO 带回）
    "ssoIssuer": "...|null", "ssoSubject": "...|null",   // 新增（C3 写入）
    "huaweiUnionId": "...", "huaweiOpenId": "...",
    "createdAt": "ISO", "updatedAt": "ISO", "lastLoginAt": "ISO|null",
    "tokensValidAfter": "ISO|null"   // 新增（C2）：重置密码/停用时写入，iat 早于它的令牌与 refresh 一律失效
  }],
  "trips": [...],                    // 不变
  "favorites": {...},                // 不变
  "revokedJti": [...],               // 不变
  "destinations": [{                 // 新增：首次加载从 src/catalog.js 播种，published=true
    "id": "kyoto", "name": "京都", "region": "...", "tags": [], "summary": "...",
    "bestSeason": "...", "suggestedDays": 4, "highlights": [], "dailyPlan": [[...]],
    "image": "assets/stock/kyoto.jpg|null", "published": true,
    "createdAt": "ISO", "updatedAt": "ISO"
  }],
  "settings": {                      // 新增
    "loginMethods": { "password": true, "register": true, "huawei": true },
    "destinationsSeeded": true,      // 新增（C2）：首次播种后置 true，管理员删光目的地后重启不再复活
    "sso": {                         // 存储形状（C2 只读、C3 读写），C2/C3 唯一共享契约
      "enabled": false, "providerName": "统一身份认证", "issuer": "", "clientId": "",
      "clientSecretEnc": null,       // "v1:<iv b64>:<tag b64>:<ct b64>"（AES-256-GCM，见 §7），明文永不落盘
      "scope": "openid profile email", "callbackUrl": "",
      "autoCreateUsers": true, "allowedEmailDomains": [], "adminSubjects": [], "adminEmails": [],
      "updatedAt": "ISO|null"
    }
  },
  "events": [{                       // 新增：审计日志，最多保留 1000 条（FIFO）
    "id": "uuid", "at": "ISO", "actor": { "id": "...", "account": "..." },
    "action": "user.create|user.update|user.disable|user.delete|trip.update|trip.delete|destination.*|settings.login_methods|settings.sso|auth.sso_login",
    "target": { "type": "user|trip|destination|settings", "id": "...", "label": "..." },
    "detail": "简短中文描述，不含密钥/令牌/密码"
  }]
}
```

- `db.load()` 对缺失键做补齐（已有逻辑），并做一次幂等迁移：缺 `role` → `user`，缺 `disabled` → `false`，缺 `destinations` → 播种。
- `GET /api/destinations` 与 `/api/destinations/:id` 改为读 DB，仅返回 `published !== false`（管理员通过 admin API 查看草稿）。返回字段形状与现在保持一致（Flutter/HarmonyOS 兼容）。

## 4. 身份、角色与停用（C2）

- `publicUser(user)` 增加 `role` 字段：`{ id, account, nickname, source, role }`（向后兼容的新增字段）。
- `authenticate()`：用户 `disabled === true` → 视为无效令牌（401 `invalid_token`）；`/api/auth/login`、`/refresh`、`/huawei`、SSO 回调对停用用户返回 403 `{ error: "account_disabled", error_description: "账号已停用，请联系管理员" }`。
- 本地 JWT 与网关令牌并存：`authenticate()` 先尝试本地 JWT 验签（`iss === config.jwtIssuer` 且签名正确）→ 本地路径；否则若 gateway 模式启用 → 自省。`/api/auth/refresh` 同理：本地签发的 refresh token 走本地刷新，否则转发网关。这样 SSO 用户（本地签发令牌）在 gateway 模式下也可用。
- 管理员来源（任一满足即 admin）：
  1. `users[].role === 'admin'`；
  2. env `ADMIN_ACCOUNTS`（逗号分隔账号）——用户注册/登录时自动提升为 admin，启动时对已存在账号也提升；
  3. SSO 设置 `adminSubjects` / `adminEmails`（C3，SSO 登录时提升）。
- 运维脚本 `scripts/grant-admin.js <account>`：离线直接改 db.json 授予 admin 并写审计事件。必须先停止服务，避免运行中内存快照在 SIGTERM/saveNow 时覆盖修改：`docker compose stop tripwise` → `docker compose run --rm --no-deps tripwise node scripts/grant-admin.js <account>` → `docker compose up -d tripwise`；Node 部署同样先停服务再运行脚本。
- 中间件 `auth.requireAdmin(handler)`：先 requireAuth，再要求 `role === 'admin'`，否则 403 `{ error: "forbidden", error_description: "需要管理员权限" }`。
- 安全护栏：不能停用/降级/删除自己；不能移除最后一个可用管理员。

## 5. 登录方式开关（C2 实现存储与强制；C3 补 SSO 条件）

- 模块 `src/settings.js`（C2 创建，C3 扩展 sso 部分）：
  - `getLoginMethods()` → `{ password, register, huawei }`（考虑 env `FORCE_PASSWORD_LOGIN=1` 应急覆盖：强制 password=true）。
  - `updateLoginMethods(next, actor)` → 校验 + 落盘 + 审计。
  - `getSsoStatus()` → `{ enabled, configured, providerName }`，只读 `db.settings.sso` 存储形状（`configured` = issuer 与 clientId 均非空；clientSecret 可选，支持公共客户端 + PKCE）。C2 实现。
  - SSO 的保存/校验/加密/脱敏/env 播种全部在 **C3 新建的 `src/sso-config.js`**，C3 不改 `src/settings.js` 的登录方式逻辑；C3 的“关闭 SSO 时防锁死”调用 C2 导出的 `settings.getLoginMethods()`。
  - C3 依赖 C2 的部分（`auth.requireAdmin`、`settings.*`）在 C2 合并进 main 后由 C3 `git merge main` 接入；在此之前 C3 先完成不依赖 C2 的 OIDC 核心。
- 有效开关（对外）：
  - `password` = settings.password
  - `register` = settings.password && settings.register && (local 模式 || 配置了 `OAUTH2_REGISTER_URL`)
  - `huawei` = settings.huawei && 已配置 `HUAWEI_CLIENT_ID/SECRET`
  - `sso` = sso.enabled && sso 已完整配置
- 防锁死校验（`PUT /api/admin/settings/login-methods`）：
  - `password` 与 `sso` 至少一个开启（华为登录在网页不可用，不能作为唯一方式）；
  - 关闭 `password` 需同时满足：`sso` 有效开启，且**至少存在一个 role=admin 且带 `ssoSubject` 的未停用用户**（即已有管理员成功通过 SSO 登录过）。否则 409 `{ error: "lockout_risk", error_description: "请先用 SSO 成功登录一个管理员账号，再关闭账号密码登录" }`。
  - 关闭 SSO（`PUT /api/admin/settings/sso` enabled=false）时若 password 已关闭 → 同样 409。
- 服务端强制：
  - `POST /api/auth/login`：`!password` → 403 `login_method_disabled`（"账号密码登录已关闭，请使用 SSO 登录"）。
  - `POST /api/auth/register`：`!register` → 403 `login_method_disabled`（"注册已关闭"）。
  - `POST /api/auth/huawei`：`!huawei` → 403 `login_method_disabled`（"华为账号登录已关闭"）。
  - 已登录会话不受影响（如需踢人，用停用用户）。

## 6. 公共与管理 API 契约

错误形状统一 `{ error, error_description }`（error_description 为中文）。列表统一 `{ items, total }`，支持 `?q=&page=1&pageSize=20`（pageSize ≤ 100）。

### 公共
| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 现有 `{status, service, authMode, time}`，新增 `version`（package.json 或 env `APP_VERSION`/镜像注入的 git sha） |
| GET | `/api/auth/config` | `{ authMode, methods: { password, register, huawei, sso }, sso: { providerName, loginUrl: "/api/auth/oidc/login" } | null }`，无需登录，Web/App 据此渲染登录按钮 |
| GET | `/api/auth/oidc/login?next=/admin` | C3：302 到 IdP。`next` 仅允许 `/`、`/admin`（白名单，防开放重定向） |
| GET | `/api/auth/oidc/callback` | C3：302 到 `<next>#sso_code=<一次性码>`；失败 302 到 `<next>?auth_error=<reason>` |
| POST | `/api/auth/sso/exchange` | C3：`{code}` → 与 `/api/auth/login` 相同的令牌响应形状 |

### 管理（全部 `requireAdmin`）
| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/admin/overview` | `{ counts: { users, activeUsers, disabledUsers, admins, trips, upcomingTrips, ongoingTrips, pastTrips, destinations, publishedDestinations, draftDestinations }, recentTrips: [AdminTrip ×5], destinationDistribution: [{ destination, count }], events: [Event ×8], attention: { ssoEnabled, ssoConfigured, passwordLogin } }` |
| GET | `/api/admin/users` | `?q=&role=&status=active|disabled` → `{items: AdminUser[], total}`；`AdminUser = { id, account, nickname, source, role, disabled, email, createdAt, updatedAt, lastLoginAt, tripCount }`（绝不返回 passwordHash/华为 ID） |
| POST | `/api/admin/users` | `{ account, nickname, password, role?, disabled? }`（复用现有账号/昵称/密码校验；disabled 默认 false） |
| PUT | `/api/admin/users/:id` | `{ account?, nickname?, role?, disabled?, password? }`；account 仅本地账号允许修改，保持用户 id 与关联数据 |
| DELETE | `/api/admin/users/:id` | 级联删除其行程与收藏 |
| GET | `/api/admin/trips` | `?q=&userId=&status=upcoming|ongoing|past` → `{items: AdminTrip[], total}`；`AdminTrip = { id, title, destination, startDate, endDate, budget, owner: { id, account, nickname }, counts: { activities, todos, packing, expenses, bookings, journal, members }, updatedAt }` |
| GET | `/api/admin/trips/:id` | 完整行程（与 `/api/trips/:id` 同形状）+ `owner` |
| POST | `/api/admin/trips` | `{ userId, title, destination, startDate, endDate, budget?, note? }` → 201 `{ trip: 完整行程 + owner }`；复用普通行程创建校验与数据初始化，目标用户必须存在 |
| PUT | `/api/admin/trips/:id` | 可改基础字段（复用 trips 校验）及 `userId`（转移归属） |
| DELETE | `/api/admin/trips/:id` | |
| GET | `/api/admin/destinations` | 全部（含草稿） |
| POST | `/api/admin/destinations` | 校验：id 可选（缺省由服务端生成 `dest-<8位hex>`，提供时须 `^[a-z0-9-]{2,40}$` 且唯一）；name 1–40 且唯一；region、summary 必填；suggestedDays 1–14 整数（与参考前端一致）；tags ≤ 8 个；highlights/dailyPlan 可选数组；published 布尔 |
| PUT | `/api/admin/destinations/:id` | 同上（id 不可改） |
| DELETE | `/api/admin/destinations/:id` | 已被收藏/行程引用时仍允许删除（收藏自动清理） |
| GET | `/api/admin/settings` | `{ loginMethods, effectiveMethods, sso: SanitizedSso, callbackUrl, ai: { configured, model, baseUrlHost } , huaweiConfigured, authMode }` |
| PUT | `/api/admin/settings/login-methods` | `{ password, register, huawei }`，执行 §5 防锁死 |
| PUT | `/api/admin/settings/sso` | C3：`{ enabled, providerName, issuer, clientId, clientSecret?, scope, callbackUrl?, autoCreateUsers, allowedEmailDomains[], adminSubjects[], adminEmails[] }`；clientSecret 留空表示不修改 |
| POST | `/api/admin/settings/sso/test` | C3：对当前（或提交的草稿）配置做 discovery + JWKS 拉取校验，返回 `{ ok, issuer, authorizationEndpoint, tokenEndpoint, error? }` |
| GET | `/api/admin/events` | `?limit=50&before=<ISO>` → `{ items: Event[] }` |

`SanitizedSso = { enabled, providerName, issuer, clientId, hasClientSecret, scope, callbackUrl, autoCreateUsers, allowedEmailDomains, adminSubjects, adminEmails, configured }`——**永不返回 clientSecret 明文**。

## 7. SSO（C3）要点

- 标准 OIDC Authorization Code + PKCE(S256) + state + nonce；参考 cnb2api-panel `src/auth.mjs`、`src/app.mjs` 的 oidcLogin/oidcCallback（只读参考，不复制其 ESM 结构，按本项目 CommonJS 改写）。
- 事务存内存 Map（10 分钟、上限 500），txid 放 `tw_oidc` cookie（HttpOnly; SameSite=Lax; Path=/api/auth/oidc; Secure 视请求而定）。
- 一次性交换码存内存 Map（60 秒、单次使用），通过 URL **fragment** 交给前端，避免令牌出现在 URL/日志/Referer。
- 用户匹配：按 `(ssoIssuer, ssoSubject)`；不存在且 `autoCreateUsers` → 新建 `source: 'sso'` 用户（account 取 `preferred_username`/email 规范化，冲突时加后缀），否则 403 `not_allowed`。**不按 email 自动关联已有本地账号**（防账号接管）。`allowedEmailDomains` 非空时校验 `email_verified` + 域名。
- `adminSubjects` 命中，或 `adminEmails` 命中且 `email_verified === true` → 登录时提升为 admin。未提供 email_verified 不视为已验证，防止未验证邮箱领取管理员权限。
- clientSecret 落盘加密：AES-256-GCM，密钥来自 env `SETTINGS_ENCRYPTION_KEY`（≥32 字节 hex/base64）或 `DATA_DIR/master.key`（首次生成，0600），与 cnb2api-panel 一致。
- env 首次播种（仅当 sso 未配置时）：`SSO_ENABLED`、`SSO_PROVIDER_NAME`、`OIDC_ISSUER`、`OIDC_CLIENT_ID`、`OIDC_CLIENT_SECRET`、`OIDC_SCOPES`、`OIDC_ADMIN_SUBJECTS`、`OIDC_ADMIN_EMAILS`。面板保存的配置优先。
- `PUBLIC_URL`（如 `https://trip.example.com`）用于计算默认回调 `PUBLIC_URL/api/auth/oidc/callback`；未设置时 `TRUST_PROXY=1` 才信任 `X-Forwarded-Proto/Host`，否则用 Host 头。
- 开发/测试：`OIDC_ALLOW_INSECURE_HTTP=1` 允许 `http://localhost|127.0.0.1` issuer。

## 8. 前端契约（C4/C5）

- `web/assets/api.js`：
  - 默认 base：当页面通过 http(s) 提供时 = `location.origin`（同源）；`file://` 打开时才用 `http://localhost:8787`。保留 `?api=` 覆盖。
  - 演示回退：**仅**在 `?demo=1` 或 `file://` 或用户在连接卡片显式选择“离线演示”时启用；同源服务器不可达时显示连接错误，**不得静默切换到演示数据**。
  - 连接状态 `TW.conn().mode`：`pending | remote | offline | demo`。`offline` = 同源（或 `?api=`）服务不可达，界面显示“未连接服务”与重试，不展示任何演示数据；`demo` 只能经上面三种显式途径进入（`TW.useDemo()` / `TW.leaveDemo()`）。详见 C4 design。
  - 删除浏览器端 `TW.sso`（localStorage SSO 入口配置），改为 `TW.authConfig()` 读取 `/api/auth/config`。
  - C4 新增导出：`authConfig`、`ssoLogin`、`finishSsoReturn`、`useDemo`、`leaveDemo`、`SSO_ERRORS`；`sso_code` / `auth_error` 由 api.js 在加载时同步捕获并 `replaceState` 清除，早于 app.js 的 hash 路由。
  - 新增 `TW.ssoLogin(next)` → `location.assign('/api/auth/oidc/login?next=' + next)`；页面加载时若 `location.hash` 含 `sso_code=` → 调 `/api/auth/sso/exchange`，保存会话，`history.replaceState` 清除 fragment；`?auth_error=` → 显示中文错误（`sso_disabled|transaction_expired|state_mismatch|provider_error|not_allowed|account_disabled|discovery_failed|token_exchange_failed|invalid_id_token|internal_error`）。
  - `TW.admin.*` 封装 `/api/admin/*`，放在 **C5 新建的 `web/assets/admin-api.js`**（admin.html 在 api.js 之后加载），基于 `TW.get/post/put/del`；演示模式下退回 `TW.demoAdmin`。
  - 文件归属（避免并行冲突）：C4 拥有 `api.js`（同源/演示回退/authConfig/ssoLogin/sso 交换）、`app.js`、`index.html`、`share.*`、`style.css`；C5 拥有 `admin.html`、`admin.js`、`admin.css`、`admin-api.js`。C4 **不删除** api.js 中旧的 `sso` 导出（admin.js 仍在用），由 C5 在 rebase 到含 C4 的 main 后删除该块。
- 登录页按 `methods` 渲染：`password=false` 隐藏账号/密码表单与“注册”切换；`register=false` 隐藏注册入口；`huawei=false` 隐藏华为按钮；`sso=false` 隐藏 SSO 按钮。全部只剩 SSO 时，显示单个主按钮“使用 {providerName} 登录”。
- 管理端（`/admin`）：未登录显示同样按 `methods` 渲染的登录卡片（next=/admin）；登录后 `GET /api/me` 的 `role !== 'admin'` → 显示“无管理员权限”空状态与“返回前台”链接。
- **视觉约束（用户明确偏好）**：MD3 风格小圆角（4/8/12px 级，按钮/输入 ≤ 8px，卡片 ≤ 12px）；**不要阴影**（`box-shadow: none`，用 1px 描边/色块分层）；**不要大圆角、不要渐变、不要“AI 味”装饰**（emoji 堆砌、发光、玻璃拟态、彩虹渐变）。参考 demo 已按此调整过，保持其风格，不要“美化”回去。

## 9. 部署（C6）

- 公开镜像：`ghcr.io/azurekiln2333/azurekiln-tripwise-server`，默认匿名拉取，无需登录。仓库与镜像包均为 public；改变可见性须先征得用户同意。
- `Dockerfile`：`node:${NODE_VERSION}-bookworm-slim` 单阶段（无构建），`WORKDIR /app`，`ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787 DATA_DIR=/app/data`，`COPY package.json src/ web/ scripts/grant-admin.js docker-entrypoint.sh`，以 root 启动由 `docker-entrypoint.sh` 创建并 `chown node:node $DATA_DIR` 后用 `setpriv` 降权为 `node` 运行（兼容宿主机 `./data` 绑定挂载，详见 C6 design §2），`EXPOSE 8787`，`HEALTHCHECK` 用 `node -e "fetch('http://127.0.0.1:8787/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"`，`CMD ["node","src/server.js"]`；`ARG APP_VERSION` → `ENV APP_VERSION`；OCI labels（source/revision/version）。
- `server.js` 监听地址支持 `HOST`（默认 `0.0.0.0`）。
- `docker-compose.yaml`（拉取版，默认）：service `tripwise`（image `${TRIPWISE_IMAGE:-ghcr.io/azurekiln2333/azurekiln-tripwise-server:latest}`，`restart: unless-stopped`，`init: true`，`env_file: .env`，端口 `${TRIPWISE_BIND_HOST:-127.0.0.1}:${TRIPWISE_PORT:-8787}:8787`，卷 `./data:/app/data`，watchtower enable + scope labels，json-file 10m×3）+ service `watchtower`（`nickfedor/watchtower:1.23.2`，`WATCHTOWER_LABEL_ENABLE=true`、`WATCHTOWER_SCOPE=${COMPOSE_PROJECT_NAME:-tripwise}`、`WATCHTOWER_POLL_INTERVAL=${WATCHTOWER_POLL_INTERVAL:-600}`、`WATCHTOWER_CLEANUP=true`，挂 `/var/run/docker.sock`）。默认匿名拉取；仅自选私有镜像时追加可选 `docker-compose.private.yaml` 挂载 `${DOCKER_CONFIG_DIR:-~/.docker}/config.json:/config.json:ro`。
- `docker-compose.build.yaml`（覆盖文件）：`tripwise: image: tripwise:local, pull_policy: build, build: { context: ., dockerfile: Dockerfile, args: { APP_VERSION } }`，watchtower label enable 设为 "false"；`watchtower: profiles: [auto-update]`。用法 `docker compose -f docker-compose.yaml -f docker-compose.build.yaml up -d --build`。
- `.dockerignore` 白名单式（`**` 后 `!package.json !src/ !web/ !scripts/grant-admin.js !docker-entrypoint.sh`）。
- `nginx.conf` 示例：80→443 跳转，`location / { proxy_pass http://127.0.0.1:8787; }`，透传 `X-Forwarded-*`，`proxy_buffering off` 与长超时（AI 接口）。

## 10. CI/CD（C6）

- `.github/workflows/ci.yml`：
  - 触发：`push`（所有分支 + `v*` 标签）、`pull_request`、`workflow_dispatch`。`permissions: contents: read`（image 作业单独 `packages: write`，release 作业 `contents: write`）。`concurrency` 按 ref 分组，非 `main` 取消旧运行，`main` 不取消（保证每个 main 提交都出镜像）。
  - `test`：checkout → setup-node（`node-version-file: .node-version`）→ `bash scripts/ci-backend.sh`（`node --version && npm test`；`npm test` = `node --test` 单元/集成 + `node scripts/smoke.js`）。
  - `docker-smoke`（needs test）：buildx 构建本地镜像 → `docker run -d -p 8787:8787` → 轮询 `/api/health`、断言 `/`、`/admin`、`/share` 返回 HTML、`/assets/api.js` 200 → 停止。
  - `image`（needs docker-smoke；仅 `push` 到 `main` 或 `v*` 标签）：QEMU + buildx，登录 GHCR（`GITHUB_TOKEN`），`docker/metadata-action` 生成标签：`main` → `latest`、`main`、`sha-<short>`；`vX.Y.Z` → `X.Y.Z`、`X.Y`；平台 `linux/amd64,linux/arm64`；`APP_VERSION` build-arg；GHA 缓存。
  - `release`（仅 `v*` 标签，needs image）：`gh release create "$GITHUB_REF_NAME" --generate-notes`（预发布标签带 `-` 时加 `--prerelease`）。
- 发布后核对仓库与包均为 public、标签与 amd64/arm64 清单正确，并使用空 `DOCKER_CONFIG` 匿名按 digest 拉取，验证 `APP_VERSION` 与镜像载荷。CI 推送登录与部署端匿名拉取是两个独立环节。
- Actions 版本使用当前稳定大版本（以 cnb2api-panel 工作流为准：`actions/checkout@v7`、`actions/setup-node@v7`、`docker/setup-buildx-action@v4`、`docker/login-action@v4`、`docker/build-push-action@v7`；`docker/metadata-action`、`docker/setup-qemu-action` 用其当前主版本，codex 用 `gh api repos/<owner>/<repo>/releases/latest` 确认）。

## 11. 分支 / worktree / 合并策略

- 主工作树（`E:\MyNewProjects\ServerProjects\azurekiln-tripwise-server`）只给 codex 用，常驻 `main`。
- 每个子任务一个分支 + 独立 worktree：`git worktree add ../tripwise-wt/<slug> -b feat/<slug> main`（slug 如 `tw-backend-platform`）。pi 只在自己的 worktree 内工作。
- pi 在自己分支上**每完成一个可验证的小步就提交**（Conventional Commits，无署名），并 `git push -u origin feat/<slug>` 触发 CI。
- 合并：codex 审查 + 该分支 CI 全绿后，在主工作树执行 `git merge --no-ff -m "chore(merge): merge feat/<slug> into main" feat/<slug>`（合并提交同样遵守 Conventional Commits、无署名），`npm test`，推送 `main`，等 `main` 的 CI 绿；随后 `git push origin --delete feat/<slug>`、`git worktree remove ../tripwise-wt/<slug>`、`git branch -d feat/<slug>`。
- 合并顺序建议：C1 →（C6、C2）→ C3 → C4 → C5 → C7。后合并的分支先 `git rebase main`（或 merge main）解决冲突并跑全量测试。
- 冲突热点：`src/server.js`（路由注册）、`src/routes/auth.js`、`src/db.js`、`web/assets/api.js`、`.env.example`、`README.md`。约定：各子任务新增代码尽量放新文件（`src/routes/admin.js`、`src/routes/oidc.js`、`src/oidc.js`、`src/settings.js`、`src/secretbox.js`、`src/static.js`），对热点文件只做最小注册式改动。

## 12. 回滚

- 每个子任务以分支为单位，合并前可直接丢弃；合并后用 `git revert -m 1 <merge-commit>` 回滚整块。
- 线上：`TRIPWISE_IMAGE=ghcr.io/...:sha-<old>` 固定旧镜像并 `docker compose up -d`（watchtower 对固定 sha 标签不会再拉新）。
- 数据：db.json 迁移为纯新增字段，旧版本可忽略这些字段继续运行。

## 13. 执行期补充（2026-12-02）

- 每个代码/工作流分支必须创建 PR；当前提交的 push 与 PR 检查通过后，主 agent 按 §11 本地 no-ff 合并并推送 main。
- settings.assertNotLockout 统一使用对象签名 `({ password, ssoEnabled })`。
- C1 Windows 测试目录使用 E:/MyNewProjects/Temp/azurekiln-tripwise-server-validation-YYYYMMDD 并回收到 ARecyclerBin；测试 helper 为后续任务共享。

### 2026-12-04 C4 审查补充：跨源 API 与会话竞态

- `?api=` 跨源连接由部署者通过 `WEB_API_ORIGINS` 环境变量显式授权，逗号分隔 HTTP(S) origin；默认空，仅 `connect-src 'self'`。静态 HTML CSP 加入这些 origin，不读取 query 生成 CSP，不允许通配符。
- `src/config.js` 唯一解析入口，导出 `webApiOrigins: string[]`。每项 trim 后必须是无凭据、无路径（可选尾斜杠）、无 query/hash 的 HTTP(S) origin；规范化去重。非法值启动时报错 `WEB_API_ORIGINS must contain only HTTP(S) origins`，不输出原值。远端 API 的 CORS 仍须允许前端来源。
- C4 额外拥有该修复所需的 `src/config.js`、`src/static.js`、`.env.example`、静态/配置测试；与 C2/C3 的 env 变更只合并各自字段，不覆盖。
- 前端保存令牌前校验请求发起时的会话/连接代数。退出、切换服务或新登录使旧 refresh 失效；延迟响应不得恢复旧登录或覆盖新登录。
- 验收：缺省 CSP 拒绝跨源；配置可信本地测试 API 后真实浏览器连接成功；非法 origin 启动失败；延迟 refresh 在退出/重登录/换服务后均不写回令牌。

### 2026-12-04 C2 审查补充：网关会话与 SSO 管理员

- 用户已确认跨层验收修复。网关凭据/API返回格式保持不变；`db.json` 新增可选 `gatewaySessions` 集合，迁移缺省为空。仅记录网关令牌的 SHA-256 哈希、用户 id、当前 `tokensValidAfter` 版本、类型/状态与到期信息；绝不保存明文令牌。
- 密码登录成功时登记该次网关 access/refresh 的用户及会话版本，refresh 前验证原令牌的登记版本与停用状态；轮转后使旧 refresh 登记失效并登记新令牌。请求等待上游期间若用户被停用/重置/删除，返回前再次核验，拒绝发回已过期版本的令牌。
- 兼容已有网关会话：尚无 `tokensValidAfter` 的用户可继续使用旧令牌，并在验证身份后的刷新中登记。已有重置/停用版本的用户，未登记的旧 refresh 必须拒绝；不得拿新 access 的 iat 代替原 refresh 的会话版本。
- 对已有重置版本的用户，网关 access 必须匹配当前版本登记；防止旧上游 refresh 在服务外换出新 iat 的 access 绕过本地吊销。正常重新密码登录会登记当前版本，不受旧会话影响。`authenticate` 与 `/api/introspect` 使用一致判断；登出也使对应登记失效。
- 持久 password=false 时，停用/降级/删除管理员还须保证至少保留一个未停用且有 `ssoSubject` 的管理员。`FORCE_PASSWORD_LOGIN` 应急覆盖不得绕过此持久护栏。与现有自我保护、最后管理员保护共同生效。
- 验收：旧网关 refresh 在密码重置或停用再启用后返回401，已停用用户返回403；新密码登录后可正常刷新；首次迁移旧用户无重置版本时仍可用；并发重置/删除不得发新会话；数据库/审计无明文token。SSO-only三条管理员破坏性操作返回409，设置和用户数据保持原样。

### 2026-12-04 C2/C5 补充：保留原管理面板功能

- 用户在说明后端遗漏的四项能力及跨模块影响后回复 `continue`，批准补齐。C2 实现后端，C5 接入原入口，保持既有布局与交互。
- `POST /api/admin/trips` 要求字符串 `userId`，不存在返回 404 `not_found`，无效请求返回 400 `invalid_request`。复用 `routes/trips.js` 的 `parseTripBody` 与 `newTrip`，包括既有 `note` 备注及全部空子集合；写 `trip.create` 审计。普通用户仍被管理中间件拒绝。
- `PUT /api/admin/users/:id` 的 `account` 用现有邮箱/手机号校验与 trim/lowercase 规范化；重复返回 409 `account_exists`。只有 `source=local` 可改账号；其他来源改账号返回 409 `conflict`。同值为无操作；真正变更时保持 id、行程与收藏，吊销旧会话并写不含凭据的审计。密码重置与管理员保护继续生效。
- `POST /api/admin/users` 的 `disabled` 仅接受布尔值，缺省 false；创建为停用的账号登录返回 403。角色/账号/密码规则沿用 C2。
- `/api/admin/trips?q=` 继续匹配标题、目的地和归属用户昵称；`/api/admin/destinations?q=` 继续匹配名称、地区和标签。匹配不区分大小写，过滤在分页前执行。目的地列表 `published=true|false` 筛选发布/草稿，缺省全部，其他值返回 400。
- C5 保留新建指定归属行程、用户账号编辑与创建停用、备注编辑、详情完整每日安排、用户关联行程详情、目的地详情、AI 状态刷新、清除筛选、指标跳转、三态主题、hash 直达、弹窗键盘与焦点行为。目的地新增默认草稿，标签支持顿号及中英文逗号；桌面表格/移动卡片与原件一致。
- 验收以 HTTP 与浏览器真实操作为准：指定归属创建→目标用户可读；账号修改→原账号不能登录、新账号可登录且关联数据不变；创建停用→403；昵称/标签搜索跨页总数正确；草稿/发布筛选正确。错误示例：只隐藏缺失能力入口或在浏览器假保存；正确做法：保留原入口并调用管理 API。
