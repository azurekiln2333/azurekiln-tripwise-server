# 管理员、登录方式与恢复

## 管理员账号

### 首个管理员初始化

1. 启动服务。如果没有未停用的管理员，启动日志会输出一行 `初始化管理员：登录后在 /admin 输入初始化码 <码>`。Docker 可用 `docker compose logs tripwise` 查看。
2. 在用户网页注册并登录一个账号；已有可登录账号也可以使用。
3. 打开 `/admin`，在初始化码表单提交本次启动的码。成功后该账号成为管理员，旧会话会失效，请按提示重新登录。
4. 进入后台后，在用户管理中按需管理其它管理员角色，在设置页配置业务功能。

初始化码只能使用一次；有未停用管理员后初始化入口关闭，启动时也不再打印。使用前重启会使旧码失效并生成新码。码只以哈希保存在数据库中，明文只在启动日志输出，请保护日志。连续输错 10 次会返回 `too_many_attempts`，须重启后取得新码；输入错误返回 `invalid_code`，入口已关闭返回 `bootstrap_closed`。

公开 `GET /api/auth/config` 的 `bootstrapOpen` 表示初始化入口是否开放。初始化请求为已登录用户提交 `POST /api/admin/bootstrap {code}`，不要求预先具备管理员角色。它不是重置已有管理员密码的入口；已有管理员无法登录时，请使用下方的离线恢复步骤。

管理员可在管理 API 中查看用户、行程、目的地、设置与审计事件。管理员响应会剔除密码哈希、华为身份标识和所有服务端密钥。

## 登录方式开关与防锁死

管理端的“登录方式”设置会被服务端强制执行：关闭后，密码登录、注册或华为登录接口会返回 `403 login_method_disabled`。公开的 `GET /api/auth/config` 提供当前有效方式，`authMode` 固定为 `local`。注册依赖账号密码登录开关；华为登录还需在设置页“华为账号”保存 Client ID 与 Client Secret；SSO 需在“SSO 提供方”完成配置并开启。缺少前提时，相应方式不会显示为可用。

不能把所有网页登录方式都关闭。关闭密码登录前，必须先配置并启用 SSO，且至少有一个未停用管理员已经成功通过 SSO 登录（用户记录有 SSO subject）。这样可避免失去管理入口。华为登录不能作为唯一网页登录方式。

`FORCE_PASSWORD_LOGIN=1` 可临时强制有效密码登录开启，用于管理入口恢复。它只影响有效状态，不会覆写持久保存的登录方式设置。修复管理配置后移除此变量，持久设置仍保持原值。不要在应急覆盖期间保存会关闭密码登录且没有可用 SSO 管理员的设置。

## 业务设置

SSO、AI 行程助手、华为账号、跨域与连接、登录会话均在 `/admin` → 设置保存，不读取环境变量。保存后立即生效，无需重启；修改会记录不含密钥的审计事件。密钥输入框留空表示保留，勾选清除才删除。分组默认值与操作说明见[管理后台说明](admin-panel.md#接入设置)，旧 `.env` 的迁移见[升级说明](../README.md#升级说明)。

## 离线授予管理员权限

当没有可用管理员时，可用 `scripts/grant-admin.js` 将已有账号提升为管理员并启用账号，同时使该账号现有会话失效。脚本直接原子更新 `DATA_DIR/db.json`，同时写入审计事件。**必须先停止服务**，否则运行进程退出时保存内存中的旧快照可能覆盖离线修改。

Docker Compose：

```sh
docker compose stop tripwise
docker compose run --rm --no-deps tripwise node scripts/grant-admin.js admin@example.com
docker compose up -d tripwise
```

Node 直接部署：先由进程管理器停止 Tripwise，确认进程已退出，再使用服务相同的 `DATA_DIR` 执行：

```sh
DATA_DIR=/srv/tripwise/data node scripts/grant-admin.js admin@example.com
```

随后再启动服务。离线操作前请确保 `DATA_DIR/db.json` 存在且有可恢复备份；脚本不创建新用户，也不重置密码。执行后检查输出，并用该账号原有的认证方式重新登录管理端。忘记本地密码时，由另一个可用管理员在后台重置。

相关文档：[项目入口](../README.md) · [管理后台](admin-panel.md) · [SSO 配置](sso.md) · [部署与备份](deploy.md)。
