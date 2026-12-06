# 容器部署

Tripwise 的前后端由同一个 Node 服务提供，容器内默认端口为 `17652`。拉取版 compose 默认将宿主机端口绑定到 `127.0.0.1:17652`，适合在同机 Nginx 后运行。

## 准备配置

```bash
cp .env.example .env
mkdir -p data
```

编辑 `.env`：正式部署须设置高熵 `JWT_SECRET`（例如 `openssl rand -hex 32`），不要把真实密钥提交到 Git。建议设置 `SETTINGS_ENCRYPTION_KEY`（同样可用 `openssl rand -hex 32`），以保护面板保存的 SSO、AI 与华为密钥。首次管理员使用启动日志中的一次性初始化码，步骤见下方[首次管理员与业务设置](#首次管理员与业务设置)。

`.env` 只配置部署参数。SSO、AI、华为账号、跨域、会话有效期全部在 `/admin` 的设置页填写，保存到 `DATA_DIR/db.json`，无需重启；不要再写入 `.env`。

GitHub 源码仓库与默认 GHCR 镜像包均为公开，无需 `docker login` 即可拉取，watchtower 也能匿名检查更新。改变可见性、新增协作者或 Deploy Key 前须先征得用户同意；CI 只读核对现有可见性。

两份 compose 的可调项（镜像、端口、绑定地址、数据目录、重启策略、日志、watchtower 参数）全部从 `.env` 或 shell 环境变量读取，变量表见 [README](../README.md#docker-compose)。没有 `.env` 或变量留空时取默认值，因此不建 `.env` 也能启动，但会使用自动生成的开发 JWT 密钥，正式部署应按上文配置。`env_file` 可选需要 Docker Compose 2.24 及以上。

不需要克隆源码：在空目录下载公开仓库的 `docker-compose.yml` 后，直接运行 `docker compose up -d` 即可拉取并部署。`.env`、源码构建覆盖文件与其它仓库文件均非启动必需。需要自定义部署参数时再按 [.env.example](../.env.example) 创建 `.env`。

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

1. 查看 `docker compose -f docker-compose.yml logs tripwise`，找到 `初始化管理员：登录后在 /admin 输入初始化码 <码>`。
2. 在用户端注册并登录一个账号，再打开 `/admin` 输入该码。
3. 按提示重新登录，以管理员身份进入后台设置页，填写 AI、华为、跨域与连接、登录会话和 SSO。默认值与字段限制见[管理后台说明](admin-panel.md#接入设置)。

初始化码只在没有未停用管理员的启动时输出，使用一次后失效。使用前重启会换码；连续输错 10 次须重启取得新码。请限制启动日志的访问权限，不要分享包含初始化码的日志。已有可用管理员时不会再次打印；恢复已有账号可用下方的[离线应急命令](#管理员账号应急恢复)。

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

升级前按下方步骤备份数据目录与部署密钥。**旧 `.env` 不会自动导入面板**：升级后以下环境变量不再生效，须在 `/admin` → 设置重新填写；如果已经通过面板保存过，则数据库中的设置保留。完成后删除旧变量，避免误以为仍可通过 `.env` 修改业务设置。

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
| `ADMIN_ACCOUNTS` | 首个管理员使用启动日志初始化码；已有账号应急提权使用离线 `scripts/grant-admin.js` |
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

持久化数据默认位于 `./data`（`TRIPWISE_DATA_DIR`），包括 `db.json`、`.dev-jwt-secret` 和 `master.key`（若已创建）。这些文件包含账户数据或密钥，备份应存放在受保护的位置。为避免复制到正在写入的数据，先停掉应用，再归档目录：

```bash
docker compose -f docker-compose.yml stop tripwise
tar -czf tripwise-data-$(date +%Y%m%d).tar.gz data
docker compose -f docker-compose.yml up -d tripwise
```

恢复时先停止服务，将备份解压到 `./data`，再启动 Tripwise；保留原有 `JWT_SECRET`、加密密钥及数据文件。

## 管理员账号应急恢复

`grant-admin.js` 直接修改持久化 JSON 数据。为避免服务进程同时写入数据库，必须先停止应用，再运行一次性命令，最后重新启动：

```bash
docker compose -f docker-compose.yml stop tripwise
docker compose -f docker-compose.yml run --rm --no-deps tripwise node scripts/grant-admin.js '<账号>'
docker compose -f docker-compose.yml up -d tripwise
```

不要在运行中的服务旁执行该脚本。脚本只启用并提权已有账号、撤销旧会话，不创建用户或重置密码；更多恢复方式见[管理员文档](admin.md)。需要临时恢复账号密码登录时，可在 `.env` 设置 `FORCE_PASSWORD_LOGIN=1` 并重建应用容器，完成恢复后移除该覆盖并再次重建。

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
