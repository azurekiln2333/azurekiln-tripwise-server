# 容器部署

Tripwise 的前后端由同一个 Node 服务提供，容器内默认端口为 `17652`。拉取版 compose 默认将宿主机端口绑定到 `127.0.0.1:17652`，适合在同机 Nginx 后运行。

## 准备配置

```bash
cp .env.example .env
mkdir -p data
```

编辑 `.env`：必须设置高熵 `JWT_SECRET`（例如 `openssl rand -hex 32`），不要把真实密钥提交到 Git。建议设置 `SETTINGS_ENCRYPTION_KEY`（同样可用 `openssl rand -hex 32`），以保护持久化的敏感设置。首次管理员通过 `ADMIN_ACCOUNTS` 指定账号；多个账号用逗号分隔。

`.env.example` 中的 `APP_VERSION` 保持注释状态。容器镜像已内置构建版本（`main-<sha>` 或 `X.Y.Z`），而 compose 的 `env_file` 会把 `.env` 里的空值同样注入容器，从而覆盖镜像构建标识，服务随后退回 `package.json` 版本。只有确实要把运行版本号改成其他标识时才取消注释并显式写值。

GitHub 源码仓库与默认 GHCR 镜像包均为公开，无需 `docker login` 即可拉取，watchtower 也能匿名检查更新。改变可见性、新增协作者或 Deploy Key 前须先征得用户同意；CI 只读核对现有可见性。

两份 compose 的可调项（镜像、端口、绑定地址、数据目录、重启策略、日志、watchtower 参数）全部从 `.env` 读取，变量表见 [README](../README.md#docker-compose)。没有 `.env` 或变量留空时取默认值，因此不建 `.env` 也能启动，但会使用自动生成的开发 JWT 密钥，正式部署应按上文配置。`env_file` 可选需要 Docker Compose 2.24 及以上。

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
