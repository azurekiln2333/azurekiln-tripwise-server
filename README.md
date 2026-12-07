# 行程有谱（Tripwise）

行程有谱提供行程、每日安排、待办、行李、预算、预订、日记、同行人和收藏管理，并包含用户网页、管理后台、分享页、OIDC SSO 与可选的 AI 行程助手。服务端使用 **Node.js ≥22**，业务数据保存在 **PostgreSQL（默认）或 MySQL**，运行时依赖只有数据库驱动 `pg` 与 `mysql2`；前端为原生 HTML/CSS/JavaScript，无需构建。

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
业务数据：PostgreSQL（默认）或 MySQL，由 DATABASE_URL 指定
DATA_DIR：只放自动生成的开发 JWT 密钥与面板设置加密密钥
```

## 快速开始

### Node.js

安装 Node.js ≥22，并准备一个 PostgreSQL 14+ 或 MySQL 8.0+ 的空库（表结构在服务启动时自动创建）。在仓库目录运行：

```sh
cp .env.example .env
# 编辑 .env：设置 DATABASE_URL 与 JWT_SECRET。其它业务设置稍后在管理后台填写。
npm ci --omit=dev
node --env-file=.env src/server.js
```

PowerShell 可用 `Copy-Item .env.example .env` 复制模板。打开 `http://localhost:17652`，管理后台为 `http://localhost:17652/admin`。

首次启动时服务自动创建初始管理员，启动日志会打印 `初始管理员账号 admin@tripwise.local 初始密码 <密码>`。用它登录 `/admin`，然后修改密码；流程见[管理员与登录方式](#管理员与登录方式)。

`npm start` 读取进程环境变量，**不会自动加载 `.env`**。使用上述 `--env-file` 命令，或先在 shell / 进程管理器中注入变量再执行 `npm start`。开发模式为 `npm run dev`。

### Docker：拉取公开镜像

GitHub 仓库与 GHCR 镜像包均为公开，默认部署无需 `docker login`：

```sh
cp .env.example .env
mkdir -p data
# 编辑 .env：设置 JWT_SECRET 与内置数据库密码 TRIPWISE_DB_PASSWORD，按需设置 SETTINGS_ENCRYPTION_KEY。
docker compose -f docker-compose.yml pull
docker compose -f docker-compose.yml up -d
```

默认镜像为 `ghcr.io/azurekiln2333/azurekiln-tripwise-server:latest`，支持 `linux/amd64`、`linux/arm64`。宿主机默认绑定 `127.0.0.1:17652`；远程访问通过反向代理提供 HTTPS。拉取版同时启动内置 PostgreSQL（数据目录 `./postgres`，不发布端口）和 Watchtower，Watchtower 默认每 600 秒检查应用镜像更新。改用 MySQL 或外部数据库见[部署文档](docs/deploy.md#数据库)。

没有 `.env` 也能启动，所有变量取默认值，只是会使用自动生成的开发 JWT 密钥和默认数据库密码，正式部署仍应配置 `.env`。`env_file` 可选需要 Docker Compose 2.24 及以上。

只需在空目录下载公开仓库中的 `docker-compose.yml`，运行 `docker compose up -d`，即可拉取镜像并部署；不必克隆源码或复制模板。查看 `docker compose logs tripwise` 获取初始管理员账号和密码，随后按[首次管理员流程](#管理员与登录方式)操作。

### Docker：从源码构建

在同一源码目录准备 `.env` 与 `data/` 后：

```sh
docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build
```

构建版默认使用 `tripwise:local` 镜像名，默认关闭应用的自动更新。端口、反向代理、备份和固定版本见[部署文档](docs/deploy.md)。

## 配置参考

配置模板见 [.env.example](.env.example)。`.env` 只保存本程序的部署配置；AI、华为、跨域与会话有效期、SSO 等业务设置全部在管理后台 `/admin` 的设置页配置，保存在数据库里，不读取环境变量。真实密钥仅配置在服务端。

### 部署变量

| 变量 | 默认值 | 说明 |
|---|---|---|
| `HOST` | `0.0.0.0` | Node 监听地址 |
| `PORT` | `17652` | Node 监听端口 |
| `DATABASE_URL` | 空（compose 默认指向内置 PostgreSQL） | 必填。`postgres://` / `postgresql://` 或 `mysql://` 连接串；没有合法值时服务不启动，见[部署文档](docs/deploy.md#数据库) |
| `DATABASE_CONNECT_TIMEOUT_MS` | `60000` | 启动时等待数据库就绪的时长，每 2 秒重试 |
| `DATA_DIR` | 仓库下 `data/` | 自动生成密钥的目录；业务数据不在这里 |
| `JWT_SECRET` | 自动生成开发密钥 | 生产环境设置随机值，至少 16 字符；开发密钥保存于 `DATA_DIR/.dev-jwt-secret` |
| `SETTINGS_ENCRYPTION_KEY` | 自动生成 `DATA_DIR/master.key` | 32 字节密钥的 64 位 hex 或 base64，用于加密面板保存的敏感设置；随数据库备份 |
| `PUBLIC_URL` | 空 | 对外访问 origin，用于计算默认 OIDC 回调地址 |
| `TRUST_PROXY` | `0` | 设为 `1` 才信任 `X-Forwarded-Proto` / `X-Forwarded-Host` |
| `FORCE_PASSWORD_LOGIN` | `0` | 设为 `1` 临时开启有效密码登录，不修改持久开关 |

### 管理后台设置

以管理员身份打开 `/admin` → 设置。保存后立即生效，无需重启服务；服务的环境变量即使设置了同名旧变量也不会生效。

| 分组 | 面板位置 | 配置项与默认值 |
|---|---|---|
| AI 行程助手 | 设置 → AI 行程助手 | API 根地址 `https://api.openai.com/v1`、API Key（空）、模型（空）、超时 `60000` 毫秒（1000–120000）；缺少 key 或模型时 AI 不可用 |
| 华为账号 | 设置 → 华为账号 | Client ID（空）、Client Secret（空），可展开填写授权码兑换端点 `https://oauth-login.cloud.huawei.com/oauth2/v3/token` 与用户信息端点 `https://account.cloud.huawei.com/oauth2/v3/userinfo`；未配置时不显示华为登录 |
| 跨域与连接 | 设置 → 跨域与连接 | API 跨域白名单（默认允许任意来源、不使用凭据 Cookie）与页面允许连接的额外 API origin（默认仅同源）；每行一个纯 HTTP(S) origin，不接受凭据、路径、查询、通配符 |
| 登录会话 | 设置 → 登录会话 | 访问令牌有效期 `7200` 秒、刷新令牌有效期 `2592000` 秒；只影响之后签发的令牌 |
| SSO 提供方 | 设置 → SSO 提供方 | 默认关闭，显示名称 `统一身份认证`，Issuer、Client ID 与 Client Secret 为空，Scope 为 `openid profile email`，默认允许自动创建用户，邮箱域名与管理员白名单为空；回调默认由 `PUBLIC_URL` 或请求地址推导，可在面板覆盖 |

密钥字段（AI API Key、华为 Client Secret、SSO Client Secret）使用 `SETTINGS_ENCRYPTION_KEY` 或自动生成的 `DATA_DIR/master.key` 加密保存，任何响应、日志和审计记录都不回显这些密钥。已保存时输入框显示“已保存，留空不修改”，勾选清除才会删除。每次修改都会写入一条不含密钥的审计记录。

详细字段与错误说明见[管理后台说明](docs/admin-panel.md)；跨域与连接见 [Web 连接说明](docs/web.md)。

### Docker Compose

`docker-compose.yml` 与 `docker-compose.build.yml` 的可调项全部来自 `.env` 或 shell 环境变量，未设置或留空时取下表默认值。

| 变量 | 默认值 | 说明 |
|---|---|---|
| `TRIPWISE_IMAGE` | `ghcr.io/azurekiln2333/azurekiln-tripwise-server:latest` | 拉取版应用镜像 |
| `TRIPWISE_BUILD_IMAGE` | `tripwise:local` | 源码构建版的本地镜像名 |
| `TRIPWISE_BIND_HOST` | `127.0.0.1` | 宿主机端口绑定地址 |
| `TRIPWISE_PORT` | `17652` | 宿主机端口 |
| `TRIPWISE_DATA_DIR` | `./data` | 宿主机密钥目录（自动生成的密钥） |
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

内置数据库的账号、密码、镜像与数据目录（`TRIPWISE_DB_*`、`TRIPWISE_POSTGRES_*`、`TRIPWISE_MYSQL_*`）见[部署文档](docs/deploy.md#数据库)。

容器内 `HOST`、`PORT`、`DATA_DIR` 同样从 `.env` 读取，默认 `0.0.0.0`、`17652`、`/app/data`。端口映射的容器端跟随 `PORT`，数据挂载的容器端跟随 `DATA_DIR`，镜像健康检查也读取 `PORT`。容器部署时 `HOST` 须保留 `0.0.0.0`，`DATA_DIR` 须是容器内绝对路径。

## 管理员与登录方式

首次管理员设置流程：

1. 启动服务，在启动日志中找到 `初始管理员账号 admin@tripwise.local 初始密码 <密码>`。
2. 打开 `/admin`，用这个账号和密码登录。
3. 在用户管理里修改该账号的密码，按需改成你自己的登录账号。
4. 在设置页按需配置 AI、华为、跨域与会话、SSO，并管理用户、行程、目的地与审计记录。

初始密码只在创建它的那次启动输出，数据库只存哈希，请保护日志访问权限。已有可用管理员时不再创建、不再输出。所有管理员都被停用时，下次启动会重新启用 `admin@tripwise.local` 并输出新密码。离线应急方式见[管理员文档](docs/admin.md)：先停止服务，再使用同一 `DATABASE_URL` 运行 `scripts/grant-admin.js <账号>`。

管理后台只允许管理员进入，普通账号显示无权限状态。账号删除会级联删除其行程与收藏；服务端保护当前管理员和最后一个可用管理员。操作见[管理后台说明](docs/admin-panel.md)，角色与恢复规则见[管理员文档](docs/admin.md)。

登录方式为账号密码、华为账号与 OIDC SSO，都可在设置页开关；开关对所有客户端立即生效。

### 只保留 SSO

1. 在 IdP 注册支持 Authorization Code + PKCE S256 的客户端，回调设置为 `https://<域名>/api/auth/oidc/callback`。
2. 在设置页的 SSO 提供方配置并测试 SSO，填写管理员 subject 或已验证邮箱白名单，然后启用并保存。
3. 用 SSO 成功登录一个管理员账号，确认可进入 `/admin`。
4. 在设置页关闭账号密码、注册、华为登录并保存。

此时 `GET /api/auth/config` 中的 `methods` 为：

```json
{"password":false,"register":false,"huawei":false,"sso":true}
```

密码登录、注册和华为接口均返回 `403 login_method_disabled`。关闭密码前须已有未停用的 SSO 管理员，否则返回 `409 lockout_risk`；持久密码开关关闭时也不能关闭 SSO。登录开关不会撤销已有会话，停用账号可让其会话失效。

恢复入口时设置 `FORCE_PASSWORD_LOGIN=1` 并重启，使用已有密码账号登录。要停用 SSO，先在设置页保存开启密码登录，再关闭 SSO，最后移除应急变量。需要给已有账号授予管理员权限时，先停止服务，再按[离线恢复步骤](docs/admin.md)使用同一 `DATABASE_URL` 运行 `scripts/grant-admin.js`；该脚本启用并提权已有账号、撤销旧会话，不创建用户或重置密码。完整设置与错误码见 [SSO 文档](docs/sso.md)。

## 升级说明

升级前按[部署文档](docs/deploy.md#数据备份与恢复)备份数据库、`.env` 与自动生成的密钥。下列旧环境变量已移除：**不会自动导入旧 `.env`，也不再从环境变量读取这些值**。升级后请用管理员账号打开 `/admin` → 设置，按表重新填写并保存；已经保存在数据库中的面板设置会保留，无需重复录入。确认完成后从旧 `.env` 删除这些变量。

| 旧变量 | 升级后的配置位置或处理方式 |
|---|---|
| `LLM_API_BASE_URL` | 设置 → AI 行程助手 → API 根地址 |
| `LLM_API_KEY` | 设置 → AI 行程助手 → API Key |
| `LLM_MODEL` | 设置 → AI 行程助手 → 模型 |
| `LLM_TIMEOUT_MS` | 设置 → AI 行程助手 → 超时（毫秒） |
| `HUAWEI_CLIENT_ID` | 设置 → 华为账号 → Client ID |
| `HUAWEI_CLIENT_SECRET` | 设置 → 华为账号 → Client Secret |
| `HUAWEI_ACCOUNT_TOKEN_URL` | 设置 → 华为账号 → 高级设置 → 授权码兑换端点 |
| `HUAWEI_ACCOUNT_USERINFO_URL` | 设置 → 华为账号 → 高级设置 → 用户信息端点 |
| `CORS_ORIGINS` | 设置 → 跨域与连接 → API 跨域白名单，每行一个来源 |
| `WEB_API_ORIGINS` | 设置 → 跨域与连接 → 页面额外 API 来源，每行一个来源 |
| `ACCESS_TOKEN_TTL` | 设置 → 登录会话 → 访问令牌有效期（秒） |
| `REFRESH_TOKEN_TTL` | 设置 → 登录会话 → 刷新令牌有效期（秒） |
| `ADMIN_ACCOUNTS` | 不再按账号自动提权；首次启动自动创建初始管理员（密码见启动日志），已有账号应急提权使用离线 `scripts/grant-admin.js` |
| `SSO_ENABLED` | 设置 → SSO 提供方 → 开启 SSO |
| `SSO_PROVIDER_NAME` | 设置 → SSO 提供方 → 显示名称 |
| `OIDC_ISSUER` | 设置 → SSO 提供方 → Issuer |
| `OIDC_CLIENT_ID` | 设置 → SSO 提供方 → Client ID |
| `OIDC_CLIENT_SECRET` | 设置 → SSO 提供方 → Client Secret |
| `OIDC_SCOPES` | 设置 → SSO 提供方 → Scope |
| `OIDC_ADMIN_SUBJECTS` | 设置 → SSO 提供方 → 管理员 Subject |
| `OIDC_ADMIN_EMAILS` | 设置 → SSO 提供方 → 管理员邮箱；仍须由 IdP 返回已验证邮箱 |
| `OAUTH2_TOKEN_URL` | 已删除，无对应设置；统一认证请改用设置 → SSO 提供方 |
| `OAUTH2_REGISTER_URL` | 已删除，无对应设置 |
| `OAUTH2_REVOCATION_URL` | 已删除，无对应设置 |
| `OAUTH2_INTROSPECTION_URL` | 已删除，无对应设置 |
| `OAUTH2_CLIENT_ID` | 已删除；改接 SSO 时在 SSO 提供方填写新客户端的 Client ID |
| `OAUTH2_CLIENT_SECRET` | 已删除；改接 SSO 时在 SSO 提供方填写新客户端的 Client Secret |
| `OAUTH2_ISSUER` | 已删除；改接 SSO 时在 SSO 提供方填写 IdP 的 Issuer |
| `INTROSPECTION_CACHE_MS` | 已删除，无对应设置 |

原 OAuth2 网关模式已删除，不能继续使用原登录链路；请按 [SSO 配置](docs/sso.md)接入 OIDC。旧数据库仍可加载，历史账号与字段不会被删除，但原外部认证令牌不再接受认证。未保存业务设置时采用默认值：AI、华为与 SSO 不可用，API 允许任意跨域来源，页面只允许同源连接，令牌有效期回到上述默认值。升级后应逐项核对并测试登录、AI 与跨域连接；若只能使用 SSO，先确认面板配置可用，再关闭密码登录。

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

本地注册成功返回 `201 {user}`；随后调用登录接口获取令牌。登录、刷新及 SSO 兑换返回 OAuth2 形状的令牌响应和 `user`。本地 refresh token 每次刷新时旋转，旧 refresh 随之失效。OIDC 回跳只携带有效期 60 秒的一次性码；访问令牌不会进入 URL。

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

管理接口位于 `/api/admin/*`，均需要管理员权限，包括 `overview`、`users`、`trips`、`destinations`、`settings` 与 `events`。设置使用各分组的 `PUT /api/admin/settings/<分组>` 保存，分组为 `ai`、`huawei`、`access`、`sessions`、`sso`、`login-methods`；AI 测试连接为 `POST /api/admin/settings/ai/test`。错误统一为 `{error,error_description,fields?}`，说明文字为中文。

## 存储与备份

业务数据（用户、行程、收藏、目的地、面板设置、审计事件、已撤销令牌）全部保存在 PostgreSQL 或 MySQL。每个写请求在一个数据库事务里提交成功后才返回响应；提交重试仍失败时返回 `503 storage_unavailable` 并退出进程，由重启策略从数据库重新载入。同一个数据库同一时间只允许一个服务实例。密码采用 scrypt 加随机盐，本地令牌采用 HS256 JWT；SSO、AI 与华为账号的服务端密钥使用 AES-256-GCM 加密。

需要备份的内容：

- 数据库：PostgreSQL 用 `pg_dump -Fc`，MySQL 用 `mysqldump --single-transaction`；
- `.env`：数据库密码、`JWT_SECRET`、`SETTINGS_ENCRYPTION_KEY`；
- `DATA_DIR` 里的 `master.key` 与 `.dev-jwt-secret`：只有没在 `.env` 设置上述两个密钥、由服务自动生成时才需要。

完整命令与恢复顺序见[部署文档](docs/deploy.md#数据备份与恢复)。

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
npm test       # node:test + smoke；需要 TEST_DATABASE_URL（PostgreSQL 或 MySQL 管理员连接串），每个测试建独立库
npm run smoke # 单独运行端到端冒烟测试，不调用外部模型
```

代码与工作流改动先在任务分支开 PR，CI 通过并审查后再合入 `main`。提交使用 Conventional Commits，不带署名尾注；详细规则以 [AGENTS.md](AGENTS.md) 为准。
