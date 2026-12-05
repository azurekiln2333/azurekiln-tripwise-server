# C7 总集成 API 回归

基线：`a05d444`（C1–C6 全部合入）。命令：`node .trellis/tasks/archive/2026-12/12-02-tw-final-integration/research/regression.mjs`。

- PASS single-port HTML /
- PASS single-port HTML /admin
- PASS single-port HTML /share
- PASS single-port JS, health version, private path and JSON 404
- PASS register, login, me and additive publicUser role contract
- PASS six admin read endpoints and non-admin 403
- PASS nonempty trip list preserves pre-C1 mobile contract; create/read/update
- PASS activities: create, persisted read, supported update, delete
- PASS todos: create, persisted read, supported update, delete
- PASS packing: create, persisted read, supported update, delete
- PASS expenses: create, persisted read, supported update, delete
- PASS bookings: create, persisted read, supported update, delete
- PASS journal: create, persisted read, supported update, delete
- PASS packing template, members and budget
- PASS all destination list/detail fields and values match pre-C1 76e8744
- PASS favorites, statistics and trip deletion
- PASS unconfigured AI status and both 503 ai_unavailable endpoints
- PASS rotated access AND refresh revoked after logout
- PASS mock OIDC authorization-code + PKCE callback/exchange creates SSO admin
- PASS SSO-only exact method flags, three HTTP 403 refusals and lockout 409
- PASS same persisted database: emergency password login works without changing stored switch

合计 21 组通过；临时服务、IdP 与数据目录均关闭/回收，不调用真实 IdP。

## 全量测试与独立审查

- `npm test`：167/167 Node 测试，smoke 120/120。包含 mock OIDC、gateway会话、管理API和浏览器沙箱。
- API脚本独立审查PASS；浏览器24张截图与真实SSO审查PASS。SSO-only循环补齐CSP监听后24/24复验；说明见 `visual.md`。
- 一次提交前运行报告网关测试文件整体退出，未打印断言/退出原因；该失败保留在外部 `c7-browser-npm.log`，单文件TAP12/12与两次完整测试随后通过。未将其归因于未证实的产品缺陷。
- README、模板、五份文档与6份spec完成交叉审查：40个运行变量、46个不重复模板键、相对链接检查通过；注册返回值、事件列表wrapper、加密密钥长度、测试连接提交secret四处说明均已修正。

## 容器与公开镜像（PRD允许的CI替代）

本机无Docker命令，因此未在本机执行Compose启动或Watchtower `--run-once`。采用真实CI容器冒烟、发布体检和本机匿名registry查询完成替代验收。

- `gh run view 47504301383 --json jobs,conclusion`：main@a05d444 的 test、docker-smoke、image均success；release在非标签事件按设计skipped。
- `docker-smoke` 实际构建并启动镜像，验证同端口页面/API、healthcheck、UID1000、绑定目录/db文件属主、镜像文件白名单与三份Compose配置；默认Watchtower只挂docker.sock，不依赖登录文件。
- image job实际发布linux/amd64与linux/arm64；只读核对仓库与包public，空DOCKER_CONFIG执行docker pull和manifest inspect，且检查标签及APP_VERSION。
- 本机无凭据请求GHCR registry：latest/main/sha-a05d444均可读，均指向 `sha256:a0e99382e62025fb9237ebe70545ecc82c5467aa6206afcd3c3399cae01122e4`，含两种架构。gh个人凭据缺read:packages，未扩大授权；包public由workflow token只读检查证明。
- C7合并与预发布的最终run、镜像标签证据将在收尾记录补充。

## 2026-12-05 最终集成收尾证据

- C1–C7及公开镜像修复全部合入；C7 PR #8 head e7b0f32，push47512114399/PR47512118430双绿后no-ff合入main d15b7ef。
- 合后npm test167/167 + smoke120/120，main run47512659210 completed success（test/docker-smoke/image），无产品范围外改动。
- v1.0.0-rc.1 run47513327601：test/docker-smoke/image/release全部success；GitHub Release非draft、prerelease=true。
- 匿名GHCR核实latest/main/sha-d15b7ef同digest 22b2af3ecfe48bc2fb72f53cc385131aebeb5d7d0c6f58b98411f6f630b28a40；1.0.0-rc.1为9ff03efcca95cc1f5e76445538cced687ed1ed02a007757d6382966b14d6a4a4。两者均含amd64/arm64；rc发布未移动main/latest/sha标签。
- 本地和远端仅main，worktree仅主树，open PR为空；回收使用git worktree move，文件保存在Temp/ARecyclerBin。仓库public；GHCR public由CI只读检查与匿名拉取证明。
- 容器按C7 PRD无Docker替代验收：CI真实构建/启动/健康/UID/持久目录/Compose校验与匿名镜像拉取通过；本机未运行Compose或Watchtower --run-once。
- API21组、浏览器24张、C4 88+17与C5 68+29验收通过，独立审查通过；README/spec已更新。真实IdP参数在实际部署时由用户配置，mock IdP验收已完成。
- 全历史Conventional Commits，署名尾注0；main从未force-push。归档记录提交后继续gh run watch，最终SHA/run以主面板最后验收回报为准。
