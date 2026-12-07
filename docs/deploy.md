# 容器部署

Tripwise 的前后端由同一个 Node 服务提供，容器内默认端口为 `17652`。拉取版 compose 默认将宿主机端口绑定到 `127.0.0.1:17652`，适合在同机 Nginx 后运行。

## 准备配置

```bash
cp .env.example .env
mkdir -p data
```

编辑 `.env`：正式部署须设置高熵 `JWT_SECRET`（例如 `openssl rand -hex 32`），不要把真实密钥提交到 Git。建议设置 `SETTINGS_ENCRYPTION_KEY`（同样可用 `openssl rand -hex 32`），以保护面板保存的 SSO、AI 与华为密钥。使用内置数据库时还须设置 `TRIPWISE_DB_PASSWORD`，见[数据库](#数据库)。首次启动会自动创建初始管理员，账号和初始密码在启动日志里，步骤见下方[首次管理员与业务设置](#首次管理员与业务设置)。

`.env` 只配置部署参数。SSO、AI、华为账号、跨域、会话有效期全部在 `/admin` 的设置页填写，保存到数据库，无需重启；不要再写入 `.env`。

GitHub 源码仓库与默认 GHCR 镜像包均为公开，无需 `docker login` 即可拉取，watchtower 也能匿名检查更新。改变可见性、新增协作者或 Deploy Key 前须先征得用户同意；CI 只读核对现有可见性。

两份 compose 的可调项（镜像、端口、绑定地址、数据目录、重启策略、日志、watchtower 参数）全部从 `.env` 或 shell 环境变量读取，变量表见 [README](../README.md#docker-compose)。没有 `.env` 或变量留空时取默认值，因此不建 `.env` 也能启动，但会使用自动生成的开发 JWT 密钥，正式部署应按上文配置。`env_file` 可选需要 Docker Compose 2.24 及以上。

不需要克隆源码：在空目录下载公开仓库的 `docker-compose.yml` 后，直接运行 `docker compose up -d` 即可拉取并部署。`.env`、源码构建覆盖文件与其它仓库文件均非启动必需。需要自定义部署参数时再按 [.env.example](../.env.example) 创建 `.env`。

## 数据库

用户、行程、收藏、目的地、面板设置、审计事件与已撤销令牌全部保存在 SQL 数据库里；宿主机上的 `DATA_DIR` 只放自动生成的密钥。`DATABASE_URL` 按协议选择数据库：

- `postgres://` 或 `postgresql://`：PostgreSQL 14 及以上；
- `mysql://`：MySQL 8.0 及以上。

没有合法的 `DATABASE_URL` 时服务不会启动，也不会退回文件存储。应用按 `DATABASE_CONNECT_TIMEOUT_MS`（默认 60000 毫秒，每 2 秒重试）等待数据库就绪，因此 compose 不依赖 `depends_on` 的启动顺序；超过预算仍连不上时容器以非零码退出，`restart` 策略会重启重试。同一个数据库同一时间只允许一个 Tripwise 实例：启动时获取数据库锁，第二个实例或服务运行期间的 `grant-admin.js` 会带明确提示退出。

### 方式一：内置 PostgreSQL（默认）

`docker-compose.yml` 自带一个 PostgreSQL 服务（默认 `postgres:17-alpine`，`TRIPWISE_POSTGRES_IMAGE`），只在 compose 网络内可达，不发布端口：

```bash
docker compose -f docker-compose.yml up -d
```

默认账号、密码、库名都是 `tripwise`，分别用 `TRIPWISE_DB_USER`、`TRIPWISE_DB_PASSWORD`、`TRIPWISE_DB_NAME` 修改；数据目录默认 `./postgres`（`TRIPWISE_DB_DIR`）。**正式部署必须在 `.env` 设置 `TRIPWISE_DB_PASSWORD`。** postgres 镜像只在首次初始化数据目录时使用这个密码；之后改 `.env` 不会修改数据库里已有的密码，需要进库执行 `ALTER USER ... PASSWORD`，或删除数据目录重新初始化（会丢数据）。内置数据库的实例数用 `TRIPWISE_POSTGRES_REPLICAS` 调整（默认 1）。

### 方式二：内置 MySQL

叠加 MySQL 覆盖文件，内置 PostgreSQL 默认关闭，改用内置 MySQL（默认 `mysql:8.4`，`TRIPWISE_MYSQL_IMAGE`）：

```bash
docker compose -f docker-compose.yml -f docker-compose.mysql.yml up -d
```

MySQL root 密码默认与 `TRIPWISE_DB_PASSWORD` 相同，可用 `TRIPWISE_DB_ROOT_PASSWORD` 单独设置；数据目录默认 `./mysql`（`TRIPWISE_DB_DIR`）。同样，镜像只在首次初始化数据目录时使用 `.env` 里的密码，之后改 `.env` 不会改库内已有密码。

MySQL 8 默认用 `caching_sha2_password` 认证：连接不走 TLS 时，客户端必须向服务器获取 RSA 公钥，否则首次连接和 MySQL 每次重启后都会认证失败、应用无法启动。内置 MySQL 的默认连接串因此带 `?allowPublicKeyRetrieval=true`；内置库只在 compose 内网可达、不发布端口，这样做是安全的。自己设置 `DATABASE_URL` 指向内置 MySQL 时也要带上这个参数。

### 方式三：外部数据库

使用已有的 PostgreSQL / MySQL 时，在 `.env` 设置完整的 `DATABASE_URL`，并把内置数据库关掉：

```dotenv
DATABASE_URL=postgres://tripwise:<密码>@db.example.com:5432/tripwise
TRIPWISE_POSTGRES_REPLICAS=0
```

用 MySQL 覆盖文件时内置 PostgreSQL 本就不启动，无需再设 `TRIPWISE_POSTGRES_REPLICAS`。`DATABASE_URL` 里的密码如含 `@`、`/`、`:` 等字符须做 URL 编码；数据库与账号需自行创建，表结构由服务启动时按方言自动迁移。内置库与外部库都支持这两种数据库。

外部 MySQL 8 同样默认 `caching_sha2_password`。MySQL 驱动的连接选项可以写在连接串的查询参数里：

- 跨公网或不可信网络：用 TLS，例如 `mysql://tripwise:<密码>@db.example.com:3306/tripwise?ssl={"rejectUnauthorized":true}`（服务器证书须受信任）；
- 只在可信内网：`?allowPublicKeyRetrieval=true`。

两者都没有时，服务启动会报认证错误并退出，错误信息里会说明原因。

## 拉取预构建镜像（默认）

公开镜像免登录，直接启动：

```bash
docker compose -f docker-compose.yml pull
docker compose -f docker-compose.yml up -d
```

默认镜像为 `ghcr.io/azurekiln2333/azurekiln-tripwise-server:latest`。宿主机端口、绑定地址和数据目录分别用 `.env` 的 `TRIPWISE_PORT`、`TRIPWISE_BIND_HOST`、`TRIPWISE_DATA_DIR` 调整；容器内端口用 `PORT` 调整，端口映射与健康检查会跟随。反向代理部署建议保持绑定地址为 `127.0.0.1`，不要直接暴露到公网。

首次运行后检查状态与健康信息：

```bash
docker compose -f docker-compose.yml ps
docker compose -f docker-compose.yml logs --tail=100 tripwise
curl http://127.0.0.1:17652/api/health
```

用户端、管理页、分享页分别位于 `/`、`/admin`、`/share`。

## 首次管理员与业务设置

1. 查看 `docker compose -f docker-compose.yml logs tripwise`，找到 `初始管理员账号 admin@tripwise.local 初始密码 <密码>`。
2. 打开 `/admin`，用这个账号和密码登录，在用户管理里修改密码和登录账号。
3. 在设置页填写 AI、华为、跨域与连接、登录会话和 SSO。默认值与字段限制见[管理后台说明](admin-panel.md#接入设置)。

初始密码只在创建它的那次启动输出，已有可用管理员时不再输出。请限制启动日志的访问权限，不要分享包含初始密码的日志。恢复已有账号可用下方的[离线应急命令](#管理员账号应急恢复)。

面板中的密钥只显示“已保存”状态，留空保存不会清除；确需删除时勾选清除。设置加密密钥或 `master.key` 与数据库须一同备份，否则恢复数据库后无法解密已保存的密钥。

## 从源码构建

在源码目录准备好 `.env` 和 `data/` 后运行：

```bash
docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build
```

构建版在本机构建镜像（默认名 `tripwise:local`，可用 `TRIPWISE_BUILD_IMAGE` 修改），并默认不启动 watchtower。镜像以非 root 的 `node` 用户运行；首次启动时入口脚本会尝试修正数据目录属主。若宿主机文件系统不允许容器修改属主，请按容器日志提示在宿主机修正 `./data` 的所有权。

## 自动更新与固定版本

拉取版的 watchtower 每隔 `WATCHTOWER_POLL_INTERVAL` 秒（默认 600 秒）检查带有匹配 scope 和启用标签的 Tripwise 容器，并在新镜像出现时替换容器。公开镜像无需凭据即可检查更新。在 `.env` 设置 `TRIPWISE_AUTO_UPDATE=false` 并重建应用容器可长期关闭应用的自动更新。临时暂停：

```bash
docker compose -f docker-compose.yml stop watchtower
```

恢复自动更新：

```bash
docker compose -f docker-compose.yml start watchtower
```

若需固定或回滚到某个已发布版本，在 `.env` 设置一个不可变的 SHA 标签，然后重新创建服务：

```dotenv
TRIPWISE_IMAGE=ghcr.io/azurekiln2333/azurekiln-tripwise-server:sha-<short-commit>
```

```bash
docker compose -f docker-compose.yml pull tripwise
docker compose -f docker-compose.yml up -d tripwise
```

只有 `main` 的推送会同时更新 `latest`、`main` 与 `sha-<7位>`。正式版本 `vX.Y.Z` 发布 `X.Y.Z` 与 `X.Y`；预发布 `vX.Y.Z-rc.N` 只发布 `X.Y.Z-rc.N`，对应 GitHub Release 标记为 prerelease。版本 tag 不移动 `latest`、`main` 或 `sha-*`，预发布也不移动 `X.Y`，因此 `sha-` 标签可用于回滚。

## 升级说明

升级前按下文[数据备份与恢复](#数据备份与恢复)备份数据库与部署密钥。**旧 `.env` 不会自动导入面板**：升级后以下环境变量不再生效，须在 `/admin` → 设置重新填写；如果已经通过面板保存过，则数据库中的设置保留。完成后删除旧变量，避免误以为仍可通过 `.env` 修改业务设置。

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
| `ADMIN_ACCOUNTS` | 首次启动自动创建初始管理员（密码见启动日志）；已有账号应急提权使用离线 `scripts/grant-admin.js` |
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

原 OAuth2 网关模式已删除，原登录链路不能继续使用，请按 [SSO 配置](sso.md)接入 OIDC。旧数据库和历史账号不会被删除，原外部认证令牌不再接受认证。未在面板保存的业务设置使用默认值：AI、华为与 SSO 不可用，API 允许任意跨域来源，页面仅可连接同源，访问令牌 7200 秒、刷新令牌 2592000 秒。升级后务必检查登录、AI 与跨域连接；只保留 SSO 前须先成功登录一个 SSO 管理员。

若需回滚，使用升级前的固定 SHA 镜像和已备份的部署密钥；新增的业务设置不会删除旧数据字段。固定镜像的命令见[自动更新与固定版本](#自动更新与固定版本)。

## 数据备份与恢复

需要备份数据库、部署密钥（`.env`），以及必要时由服务自动生成的加密密钥文件。

### 数据库

PostgreSQL（内置或外部）用 `pg_dump -Fc` 导出。账号与库名从容器环境变量读取，因此不需要在宿主机上重复导出 `.env`：

```bash
docker compose -f docker-compose.yml exec -T postgres \
  sh -c 'exec pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB"' > tripwise-$(date +%Y%m%d).dump
```

恢复：先停应用，再清空并覆盖现有库，最后启动。

```bash
docker compose -f docker-compose.yml stop tripwise
docker compose -f docker-compose.yml exec -T postgres \
  sh -c 'exec pg_restore --clean --if-exists --no-owner -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < tripwise-20260101.dump
docker compose -f docker-compose.yml up -d tripwise
```

MySQL（覆盖文件）用 `mysqldump --single-transaction`：

```bash
docker compose -f docker-compose.yml -f docker-compose.mysql.yml exec -T mysql \
  sh -c 'exec mysqldump --single-transaction -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"' > tripwise-$(date +%Y%m%d).sql
```

恢复：

```bash
docker compose -f docker-compose.yml -f docker-compose.mysql.yml stop tripwise
docker compose -f docker-compose.yml -f docker-compose.mysql.yml exec -T mysql \
  sh -c 'exec mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"' < tripwise-20260101.sql
docker compose -f docker-compose.yml -f docker-compose.mysql.yml up -d tripwise
```

外部数据库时不要在应用容器里跑这些命令：在数据库主机上用相同参数的 `pg_dump` / `pg_restore` 或 `mysqldump` / `mysql`，并把 `DATABASE_URL` 指向恢复后的库。

### 部署密钥与自动生成的密钥

- `.env`：数据库密码、`JWT_SECRET`、`SETTINGS_ENCRYPTION_KEY`。丢失 `JWT_SECRET` 会让已签发令牌全部失效；丢失 `SETTINGS_ENCRYPTION_KEY` 后已保存的 AI、华为、SSO 密钥无法解密。
- `DATA_DIR`（默认 `./data`）：仅当没有显式设置 `JWT_SECRET` / `SETTINGS_ENCRYPTION_KEY`、由服务自动生成密钥时，才需要备份其中的 `master.key` 与 `.dev-jwt-secret`。两者都由环境变量提供时，该目录不含业务数据，可不备份。

```bash
tar -czf tripwise-keys-$(date +%Y%m%d).tar.gz .env data
```

恢复顺序：先停应用，恢复数据库转储，再把 `.env`（以及必要时的 `DATA_DIR` 密钥文件）放回原位，最后启动服务。丢了加密密钥且没有 `SETTINGS_ENCRYPTION_KEY` 时，恢复数据库后仍无法解密已保存的 AI、华为与 SSO 密钥，需要在 `/admin` 重新填写。

## 管理员账号应急恢复

`grant-admin.js` 直接修改数据库。为避免与服务进程的数据库锁冲突，先停止应用，再用与服务相同的 `DATABASE_URL` 运行一次性命令，最后重新启动：

```bash
docker compose -f docker-compose.yml stop tripwise
docker compose -f docker-compose.yml run --rm --no-deps tripwise node scripts/grant-admin.js '<账号>'
docker compose -f docker-compose.yml up -d tripwise
```

服务仍在运行时会先被数据库锁挡下并带提示退出，所以不要在运行中的服务旁执行。Node 直接部署时用相同的数据库连接：

```bash
DATABASE_URL=postgres://tripwise:<密码>@127.0.0.1:5432/tripwise node scripts/grant-admin.js '<账号>'
```

脚本只启用并提权已有账号、撤销旧会话，不创建用户或重置密码；更多恢复方式见[管理员文档](admin.md)。

## Nginx 反向代理

`nginx.conf` 是 HTTPS 反代示例。将域名和证书路径替换为自己的值，并在 `.env` 设置公开 URL 和受信任代理开关：

```dotenv
PUBLIC_URL=https://trip.example.com
TRUST_PROXY=1
```

再将配置安装到 Nginx 并校验、重载：

```bash
sudo nginx -t
sudo systemctl reload nginx
```

代理会把 `/`、`/admin`、`/share` 与 `/api/*` 一并转发到宿主机的 `17652` 端口；修改了 `TRIPWISE_PORT` 时同步修改 `proxy_pass`。`proxy_buffering off` 与较长读取超时用于支持耗时的 AI 请求。若不使用 Nginx，服务仍通过同一个容器端口提供完整前后端。

相关文档：[项目入口](../README.md) · [SSO 配置](sso.md) · [Web 连接](web.md) · [管理后台](admin-panel.md)。
