# 行程有谱（Tripwise）

行程有谱提供行程、每日安排、待办、行李、预算、预订、日记、同行人和收藏管理，并包含用户网页、管理后台、分享页、OIDC SSO 与可选的 AI 行程助手。服务端使用 **Node.js ≥22、零第三方 npm 依赖**；前端为原生 HTML/CSS/JavaScript，无需构建。

同一个 Node 服务、同一个端口提供全部页面与 API，默认监听 `0.0.0.0:17652`：

```text
浏览器 / Flutter / HarmonyOS
          │
          └── :17652 Node 服务
                ├── /          用户网页
                ├── /admin     管理后台
                ├── /share     只读分享页
                ├── /assets/*  静态资源
                └── /api/*     JSON API
数据目录：DATA_DIR/db.json + 开发 JWT 密钥 + SSO 设置加密密钥
```

## 快速开始

### Node.js

安装 Node.js ≥22，在仓库目录运行；无需 `npm install`：

```sh
cp .env.example .env
# 编辑 .env：设置 JWT_SECRET；首次管理员账号填入 ADMIN_ACCOUNTS。
node --env-file=.env src/server.js
```

PowerShell 可用 `Copy-Item .env.example .env` 复制模板。打开 `http://localhost:17652`，管理后台为 `http://localhost:17652/admin`。

`npm start` 读取进程环境变量，**不会自动加载 `.env`**。使用上述 `--env-file` 命令，或先在 shell / 进程管理器中注入变量再执行 `npm start`。开发模式为 `npm run dev`。

### Docker：拉取公开镜像

GitHub 仓库与 GHCR 镜像包均为公开，默认部署无需 `docker login`：

```sh
cp .env.example .env
mkdir -p data
# 编辑 .env：设置 JWT_SECRET、ADMIN_ACCOUNTS，按需设置 SETTINGS_ENCRYPTION_KEY。
docker compose -f docker-compose.yml pull
docker compose -f docker-compose.yml up -d
```

默认镜像为 `ghcr.io/azurekiln2333/azurekiln-tripwise-server:latest`，支持 `linux/amd64`、`linux/arm64`。宿主机默认绑定 `127.0.0.1:17652`；远程访问通过反向代理提供 HTTPS。拉取版同时启动 Watchtower，默认每 600 秒检查应用镜像更新。

没有 `.env` 也能启动，所有变量取默认值，只是会使用自动生成的开发 JWT 密钥，正式部署仍应配置 `.env`。`env_file` 可选需要 Docker Compose 2.24 及以上。

### Docker：从源码构建

在同一源码目录准备 `.env` 与 `data/` 后：

```sh
docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build
```

构建版默认使用 `tripwise:local` 镜像名，默认关闭应用的自动更新。端口、反向代理、备份和固定版本见[部署文档](docs/deploy.md)。

## 配置参考

配置模板见 [.env.example](.env.example)。以下默认值适用于未设置或空值的常规情况；登录方式与 SSO 的持久设置保存在 `DATA_DIR/db.json`。真实密钥仅配置在服务端。

### 服务与认证

| 变量 | 默认值 | 说明 |
|---|---|---|
| `HOST` | `0.0.0.0` | Node 监听地址 |
| `PORT` | `17652` | Node 监听端口 |
| `WEB_DIR` | 仓库下 `web/` | 静态资源目录 |
| `DATA_DIR` | 仓库下 `data/` | JSON 数据与自动生成密钥的目录 |
| `APP_VERSION` | `package.json` 的版本 | 健康接口版本；预构建镜像已注入构建标识 |
| `CORS_ORIGINS` | 空 | 逗号分隔的 API 跨域白名单；空值允许任意来源，不使用凭据 Cookie |
| `WEB_API_ORIGINS` | 空 | 页面 CSP 额外允许的 HTTP(S) API origin，逗号分隔；空值只允许同源，非法条目阻止启动 |
| `JWT_SECRET` | 自动生成开发密钥 | 生产环境设置随机值，至少 16 字符；开发密钥保存于 `DATA_DIR/.dev-jwt-secret` |
| `ACCESS_TOKEN_TTL` | `7200` | 本地访问令牌有效期，秒 |
| `REFRESH_TOKEN_TTL` | `2592000` | 本地刷新令牌有效期，秒 |
| `ADMIN_ACCOUNTS` | 空 | 逗号分隔的管理员账号；启动、注册或登录时提升匹配的已有账号 |
| `FORCE_PASSWORD_LOGIN` | `0` | 设为 `1` 临时开启有效密码登录，不修改持久开关 |

`WEB_API_ORIGINS` 只接受纯 origin，不接受凭据、业务路径、查询、片段或通配符；远端 API 同时需要配置 `CORS_ORIGINS`，详见 [Web 连接说明](docs/web.md)。

### AI 行程助手

| 变量 | 默认值 | 说明 |
|---|---|---|
| `LLM_API_BASE_URL` | `https://api.openai.com/v1` | OpenAI-compatible API 根地址 |
| `LLM_API_KEY` | 空 | 服务端提供方密钥 |
| `LLM_MODEL` | 空 | 提供方模型名称 |
| `LLM_TIMEOUT_MS` | `60000` | 请求超时，限制在 1000–120000 毫秒 |

缺少 key 或 model 时，AI 状态报告不可用，其他 API 仍可使用。密钥不进入浏览器或移动端，状态响应不包含密钥；错误响应使用脱敏错误码，不记录提示词、认证头或提供方响应正文。

### OAuth2 登录网关与华为账号

| 变量 | 默认值 | 说明 |
|---|---|---|
| `OAUTH2_TOKEN_URL` | 空 | 配置后进入 gateway 模式，密码登录与网关刷新转发到此端点 |
| `OAUTH2_REGISTER_URL` | 空 | 网关注册端点，接收 `{account,password,nickname}`；gateway 模式未配置时禁止注册 |
| `OAUTH2_REVOCATION_URL` | 空 | 网关吊销端点 |
| `OAUTH2_INTROSPECTION_URL` | 空 | RFC 7662 自省端点，用于校验网关 access token |
| `OAUTH2_CLIENT_ID` | `tripwise` | 网关客户端 ID |
| `OAUTH2_CLIENT_SECRET` | 空 | 网关客户端密钥 |
| `OAUTH2_ISSUER` | `azurekiln-oauth2` | 网关签发方标识 |
| `INTROSPECTION_CACHE_MS` | `30000` | 自省结果缓存时间，毫秒 |
| `HUAWEI_CLIENT_ID` | 空 | Huawei Account Kit 客户端 ID |
| `HUAWEI_CLIENT_SECRET` | 空 | Huawei Account Kit 客户端密钥 |
| `HUAWEI_ACCOUNT_TOKEN_URL` | `https://oauth-login.cloud.huawei.com/oauth2/v3/token` | 授权码兑换端点 |
| `HUAWEI_ACCOUNT_USERINFO_URL` | `https://account.cloud.huawei.com/oauth2/v3/userinfo` | 华为用户信息端点 |

未配置 `OAUTH2_TOKEN_URL` 时使用内置 local 模式。gateway 模式下，客户端仍只访问 Tripwise 的认证接口；服务端先验证自己签发的 JWT，其他令牌才走网关自省，因此 SSO 签发的本地会话仍可使用。网关令牌除 `active: true` 外，还须通过本地账号停用、会话版本与吊销检查。密码重置或停用后的旧会话不能继续访问。

华为登录只接受 HarmonyOS Account Kit 的一次性授权码，不接受客户端直接提交的 UnionID/OpenID。关闭华为登录或缺少凭据时返回 `403 login_method_disabled`；已配置凭据但处于 gateway 模式时，当前未实现网关身份映射，返回 `501`。普通网页的华为按钮提示使用 HarmonyOS 客户端。

### SSO 与反向代理

| 变量 | 默认值 | 说明 |
|---|---|---|
| `SETTINGS_ENCRYPTION_KEY` | 自动生成 `DATA_DIR/master.key` | 32 字节密钥的 64 位 hex 或 base64，用于加密 SSO secret；随数据库备份 |
| `PUBLIC_URL` | 空 | 对外访问 origin，用于计算默认 OIDC 回调地址 |
| `TRUST_PROXY` | `0` | 设为 `1` 才信任 `X-Forwarded-Proto` / `X-Forwarded-Host` |
| `OIDC_ALLOW_INSECURE_HTTP` | `0` | 设为 `1` 允许本地测试的 HTTP localhost / 127.0.0.1 issuer |
| `SSO_ENABLED` | `0` | 首次播种时设为 `1` 开启 SSO |
| `SSO_PROVIDER_NAME` | `统一身份认证` | 登录按钮上的提供方名称 |
| `OIDC_ISSUER` | 空 | OIDC issuer |
| `OIDC_CLIENT_ID` | 空 | OIDC 客户端 ID |
| `OIDC_CLIENT_SECRET` | 空 | OIDC 客户端密钥；公共客户端可留空，使用 PKCE |
| `OIDC_SCOPES` | `openid profile email` | Scope 列表，必须含 `openid` |
| `OIDC_ADMIN_SUBJECTS` | 空 | 逗号分隔的管理员 subject |
| `OIDC_ADMIN_EMAILS` | 空 | 逗号分隔的管理员邮箱，须由 IdP 返回 `email_verified=true` |

从 `SSO_ENABLED` 到 `OIDC_ADMIN_EMAILS` 的八项变量仅在已存储的 SSO issuer 为空时播种。之后以管理面板保存的配置为准。回调地址依次采用面板覆盖值、`PUBLIC_URL/api/auth/oidc/callback`、请求头推导值。

### Docker Compose

`docker-compose.yml` 与 `docker-compose.build.yml` 的可调项全部来自 `.env` 或 shell 环境变量，未设置或留空时取下表默认值。

| 变量 | 默认值 | 说明 |
|---|---|---|
| `TRIPWISE_IMAGE` | `ghcr.io/azurekiln2333/azurekiln-tripwise-server:latest` | 拉取版应用镜像 |
| `TRIPWISE_BUILD_IMAGE` | `tripwise:local` | 源码构建版的本地镜像名 |
| `TRIPWISE_BIND_HOST` | `127.0.0.1` | 宿主机端口绑定地址 |
| `TRIPWISE_PORT` | `17652` | 宿主机端口 |
| `TRIPWISE_DATA_DIR` | `./data` | 宿主机数据目录 |
| `TRIPWISE_RESTART` | `unless-stopped` | 应用重启策略 |
| `TRIPWISE_AUTO_UPDATE` | `true` | 设为 `false` 时 Watchtower 不更新应用 |
| `TRIPWISE_LOG_MAX_SIZE` | `10m` | 单个日志文件上限，两个服务共用 |
| `TRIPWISE_LOG_MAX_FILE` | `3` | 保留的日志文件数，两个服务共用 |
| `COMPOSE_PROJECT_NAME` | `tripwise` | Compose 项目名与 Watchtower scope |
| `WATCHTOWER_IMAGE` | `nickfedor/watchtower:1.23.2` | Watchtower 镜像 |
| `WATCHTOWER_RESTART` | `unless-stopped` | Watchtower 重启策略 |
| `WATCHTOWER_POLL_INTERVAL` | `600` | 自动更新检查间隔，秒 |
| `WATCHTOWER_CLEANUP` | `true` | 更新后删除旧镜像 |
| `DOCKER_SOCKET` | `/var/run/docker.sock` | 宿主机 Docker socket |

容器内 `HOST`、`PORT`、`DATA_DIR` 同样从 `.env` 读取，默认 `0.0.0.0`、`17652`、`/app/data`。端口映射的容器端跟随 `PORT`，数据挂载的容器端跟随 `DATA_DIR`，镜像健康检查也读取 `PORT`。容器部署时 `HOST` 须保留 `0.0.0.0`，`DATA_DIR` 须是容器内绝对路径。

模板中 `APP_VERSION` 保持注释：空值也会由 Compose 注入，覆盖镜像构建标识，服务随后退回 `package.json` 版本。需要自定义运行版本时再显式填写非空值。

## 管理员与登录方式

首次管理员设置流程：

1. 启动前在 `ADMIN_ACCOUNTS` 中填写要使用的账号。
2. 在用户网页注册该账号，或登录已存在的匹配账号；服务启动时也会提升已存在的匹配账号。
3. 打开 `/admin`，管理用户、行程、目的地、登录方式、SSO 和审计记录。

管理后台只允许管理员进入，普通账号显示无权限状态。账号删除会级联删除其行程与收藏；服务端保护当前管理员和最后一个可用管理员。操作见[管理后台说明](docs/admin-panel.md)，角色与恢复规则见[管理员文档](docs/admin.md)。

### 只保留 SSO

1. 在 IdP 注册支持 Authorization Code + PKCE S256 的客户端，回调设置为 `https://<域名>/api/auth/oidc/callback`。
2. 在后台配置并测试 SSO，填写管理员 subject 或已验证邮箱白名单，然后启用并保存。
3. 用 SSO 成功登录一个管理员账号，确认可进入 `/admin`。
4. 在后台关闭账号密码、注册、华为登录并保存。

此时 `GET /api/auth/config` 中的 `methods` 为：

```json
{"password":false,"register":false,"huawei":false,"sso":true}
```

密码登录、注册和华为接口均返回 `403 login_method_disabled`。关闭密码前须已有未停用的 SSO 管理员，否则返回 `409 lockout_risk`；持久密码开关关闭时也不能关闭 SSO。登录开关不会撤销已有会话，停用账号可让其会话失效。

恢复入口时设置 `FORCE_PASSWORD_LOGIN=1` 并重启，使用已有密码账号登录。要停用 SSO，先在后台保存开启密码登录，再关闭 SSO，最后移除应急变量。需要给已有账号授予管理员权限时，先停止服务，再按[离线恢复步骤](docs/admin.md)使用同一 `DATA_DIR` 运行 `scripts/grant-admin.js`；该脚本启用并提权已有账号、撤销旧会话，不创建用户或重置密码。完整设置与错误码见 [SSO 文档](docs/sso.md)。

## Web 与移动端兼容

HTTP(S) 网页默认连接同源 API；服务不可达时显示“未连接服务”。离线演示仅通过 `?demo=1`、本地 `file://` 或用户明确选择启用。分享页读取链接中明确选择的行程快照，不包含预订确认号、费用明细、日记、同行人或账号会话。详见 [Web 连接与登录](docs/web.md)。

Flutter / HarmonyOS 继续使用现有 `/api/*`：目的地与行程数据保持既有字段，公开用户信息新增 `role`。客户端可用 `GET /api/auth/config` 获取有效登录方式。服务端开关对所有客户端生效；关闭密码、注册或华为后，相应旧客户端请求会收到 `403 login_method_disabled`。仅支持密码或华为登录的 App 需接入 OIDC 浏览器回跳和一次性码兑换后才能在只保留 SSO 的部署中重新登录。

## 接口一览

认证与身份：

```text
GET  /api/auth/config
POST /api/auth/register           {account, nickname, password}
POST /api/auth/login              {account, password}
POST /api/auth/huawei             {authorizationCode}
POST /api/auth/refresh            {refresh_token}
POST /api/auth/logout             {refresh_token?, access_token?}
POST /api/introspect              {token}
GET  /api/me                      Bearer
GET  /api/auth/oidc/login?next=/admin
GET  /api/auth/oidc/callback
POST /api/auth/sso/exchange       {code}
```

本地注册成功返回 `201 {user}`，网关注册另含 `gateway:true`；随后调用登录接口获取令牌。登录、刷新及 SSO 兑换返回 OAuth2 形状的令牌响应和 `user`。本地 refresh token 每次刷新时旋转，旧 refresh 随之失效。OIDC 回跳只携带有效期 60 秒的一次性码；访问令牌不会进入 URL。

行程及子资源均需 Bearer，按用户隔离：

```text
GET    /api/trips?scope=upcoming|past
POST   /api/trips                                {title,destination,startDate,endDate,note?,budget?}
GET    /api/trips/:id
PUT    /api/trips/:id
DELETE /api/trips/:id
PUT    /api/trips/:id/budget                      {budget|null}
POST   /api/trips/:id/activities                  {dayIndex,title,time?}
PUT    /api/trips/:id/activities/:activityId       {title?,time?,done?}
DELETE /api/trips/:id/activities/:activityId
POST   /api/trips/:id/todos                       {title}
PUT    /api/trips/:id/todos/:todoId                {title?,done?}
DELETE /api/trips/:id/todos/:todoId
POST   /api/trips/:id/packing                     {name}
POST   /api/trips/:id/packing/template            按 10 项模板补齐
PUT    /api/trips/:id/packing/:itemId              {name?,done?}
DELETE /api/trips/:id/packing/:itemId
POST   /api/trips/:id/expenses                    {title,amount,category}
DELETE /api/trips/:id/expenses/:expenseId
POST   /api/trips/:id/bookings
DELETE /api/trips/:id/bookings/:bookingId
POST   /api/trips/:id/journal
DELETE /api/trips/:id/journal/:entryId
PUT    /api/trips/:id/members
```

花费 `category` 为 `transport|hotel|food|ticket|shopping|other`。收藏、目的地、统计与 AI：

```text
GET    /api/favorites                            Bearer
PUT    /api/favorites                            {ids:[...]} 全量覆盖
POST   /api/favorites/:destinationId
DELETE /api/favorites/:destinationId
GET    /api/destinations                         公开，仅已发布目的地
GET    /api/destinations/:id
GET    /api/stats                                Bearer
GET    /api/health                               公开，包含运行版本
GET    /api/ai/status                            Bearer → {configured,model}
POST   /api/ai/chat                              Bearer，{message,locale} → {reply,model}
POST   /api/ai/itinerary                         Bearer，{prompt,locale} → {itinerary,model}
```

管理接口位于 `/api/admin/*`，均需要管理员权限，包括 `overview`、`users`、`trips`、`destinations`、`settings` 与 `events`。错误统一为 `{error,error_description}`，说明文字为中文。

## 存储与备份

数据使用 `DATA_DIR/db.json` 原子写入。密码采用 scrypt 加随机盐，本地令牌采用 HS256 JWT；SSO 客户端密钥使用 AES-256-GCM 加密。备份应同时保留数据库、JWT 密钥和 SSO 设置加密密钥，步骤见[部署文档](docs/deploy.md)。

## CI/CD 与镜像标签

分支推送和 PR 执行测试与容器冒烟验证。`main` 和版本 tag 在验证通过后发布双架构公开镜像，并使用空的 Docker 凭据目录验证匿名拉取；版本 tag 还创建 GitHub Release。

| 触发来源 | 镜像标签 |
|---|---|
| `main` 提交 | `latest`、`main`、`sha-<7位提交>` |
| 正式版 `vX.Y.Z` | `X.Y.Z`、`X.Y` |
| 预发布 `vX.Y.Z-rc.N` | `X.Y.Z-rc.N`，Release 标记为 prerelease |

版本 tag 不移动 `latest`、`main` 或 `sha-*`；预发布也不移动 `X.Y`。固定部署版本可选 `sha-<7位提交>`，具体操作见[自动更新与固定版本](docs/deploy.md#自动更新与固定版本)。

## 文档与开发

- [管理员、登录方式与恢复](docs/admin.md)
- [OIDC SSO 配置与错误码](docs/sso.md)
- [Web 连接、会话与分享](docs/web.md)
- [管理后台使用说明](docs/admin-panel.md)
- [容器部署、更新与备份](docs/deploy.md)
- [项目协作与提交规则](AGENTS.md)

```sh
npm test       # node:test + smoke；使用临时数据与本地 mock 外部服务
npm run smoke # 单独运行端到端冒烟测试，不调用外部模型
```

代码与工作流改动先在任务分支开 PR，CI 通过并审查后再合入 `main`。提交使用 Conventional Commits，不带署名尾注；详细规则以 [AGENTS.md](AGENTS.md) 为准。
