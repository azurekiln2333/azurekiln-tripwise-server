# C7 浏览器回归

命令：`node .trellis/tasks/archive/2026-12/12-02-tw-final-integration/research/screenshots.mjs`。无头 Edge + 仓库外 Playwright；真实后端与本地 mock IdP。

- PASS front-all-methods 390px light
- PASS admin-login 390px light
- PASS admin-overview 390px light
- PASS admin-settings 390px light
- PASS front-all-methods 390px dark
- PASS admin-login 390px dark
- PASS admin-overview 390px dark
- PASS admin-settings 390px dark
- PASS front-all-methods 1280px light
- PASS admin-login 1280px light
- PASS admin-overview 1280px light
- PASS admin-settings 1280px light
- PASS front-all-methods 1280px dark
- PASS admin-login 1280px dark
- PASS admin-overview 1280px dark
- PASS admin-settings 1280px dark
- PASS front-sso-only 390px light
- PASS admin-sso-only 390px light
- PASS front-sso-only 390px dark
- PASS admin-sso-only 390px dark
- PASS front-sso-only 1280px light
- PASS admin-sso-only 1280px light
- PASS front-sso-only 1280px dark
- PASS admin-sso-only 1280px dark

24 张截图；每页断言无横向溢出，检查 JS/CSP 错误；实际浏览器走通 SSO 登录、fragment 清除和 SSO-only 管理员登录，设置页不回显密钥。
