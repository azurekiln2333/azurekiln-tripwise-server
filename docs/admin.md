# 管理员、登录方式与恢复

## 管理员账号

首次管理员可在服务启动前通过 `ADMIN_ACCOUNTS` 列出一个或多个账号（逗号分隔）。账号注册/登录时会被提升为管理员；服务启动时也会提升已存在的匹配账号。生产环境请妥善保护部署环境变量。之后管理员可在管理面板中管理用户角色。

管理员也可在已认证的管理 API 中查看用户、行程、目的地、登录方式与审计事件。管理员响应会剔除密码哈希、华为身份标识和 SSO 客户端密钥。

## 登录方式开关与防锁死

管理端的“登录方式”设置会被服务端强制执行：关闭后，密码登录、注册或华为登录接口会返回 `403 login_method_disabled`。公开的 `GET /api/auth/config` 提供当前有效方式；网关注册能力或华为凭据未配置时，相应方式不会显示为可用。

不能把所有网页登录方式都关闭。关闭密码登录前，必须先配置并启用 SSO，且至少有一个未停用管理员已经成功通过 SSO 登录（用户记录有 SSO subject）。这样可避免失去管理入口。华为登录不能作为唯一网页登录方式。

`FORCE_PASSWORD_LOGIN=1` 可临时强制有效密码登录开启，用于管理入口恢复。它只影响有效状态，不会覆写持久保存的登录方式设置。修复管理配置后移除此变量，持久设置仍保持原值。不要在应急覆盖期间保存会关闭密码登录且没有可用 SSO 管理员的设置。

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
