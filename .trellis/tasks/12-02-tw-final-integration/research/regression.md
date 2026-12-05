# C7 总集成 API 回归

基线：`a05d444`（C1–C6 全部合入）。命令：`node .trellis/tasks/12-02-tw-final-integration/research/regression.mjs`。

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
