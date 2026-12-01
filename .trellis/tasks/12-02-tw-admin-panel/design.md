# C5 技术设计

契约：父 `design.md` §5、§6、§8。前端规范：`.trellis/spec/frontend/index.md`、`quality-guidelines.md`。参考实现：`web/assets/admin.js`（参考 demo 原样导入，248 行，长行风格）。

## 1. 结构

- `admin.html`：脚本顺序 `api.js` → `admin-api.js` → `admin.js`；`#admin-main` 初始文案改为“正在连接服务…”；侧栏底部演示文案改为由 JS 按模式渲染；`<noscript>` 文案去掉“本地演示”。
- `admin.js` 状态：

```js
const S = {
  phase: 'boot' | 'offline' | 'login' | 'forbidden' | 'ready',
  me: null, auth: null, view: 'overview',
  list: { q: '', filter: 'all', page: 1, data: null, loading: false, error: null },
  settings: null, settingsDraft: null, ssoDraft: null, ssoTest: null,
  events: { items: [], done: false },
  dialog: null,
};
```

- 视图注册表 `meta` 增加 `events: ['操作记录', '查看管理员与登录相关的操作。', 'history']`（图标用现有图标集中最接近的，没有就加一个 24px 线性图标，风格与现有一致）。
- 数据读取改为每个视图 `load()` 异步（取代 `refresh = () => TW.demoAdmin.snapshot()`）；`render()` 渲染骨架 + 当前视图三态。请求竞态：每次加载递增 `S.seq`，返回时比对。
- 允许把 admin.js 拆成更易读的多行格式；保持 IIFE、`esc()`、`data-action` 委托模式。

## 2. admin-api.js

```js
(function () {
  'use strict';
  const qs = (o) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o || {})) if (v !== '' && v != null && v !== 'all') p.set(k, v); const s = p.toString(); return s ? '?' + s : ''; };
  const isDemo = () => TW.conn().mode === 'demo';
  const remote = {
    overview: () => TW.get('/api/admin/overview'),
    users: { list: (o) => TW.get('/api/admin/users' + qs(o)), create: (b) => TW.post('/api/admin/users', b),
             update: (id, b) => TW.put('/api/admin/users/' + encodeURIComponent(id), b), remove: (id) => TW.del('/api/admin/users/' + encodeURIComponent(id)) },
    // trips / destinations 同理；settings.get/updateLoginMethods/updateSso/testSso；events.list({ limit, before })
  };
  const demo = { /* 基于 TW.demoAdmin.snapshot() 做筛选/分页，save*/remove* 调 demoAdmin；settings/events 抛 demo_unsupported */ };
  window.TW.admin = new Proxy({}, { get: (_, k) => (isDemo() ? demo : remote)[k] });  // 或显式包装函数，避免 Proxy 也可
})();
```

演示适配：`snapshot()` 中的 user 映射为 `{ id, account, nickname, source: 'local', role: 'admin'|'user'（演示账号视为 admin）, disabled, email: null, createdAt, updatedAt, lastLoginAt: null, tripCount }`；trip 映射为 AdminTrip（counts 由数组长度计算）。分页/搜索在内存完成，规则与服务端一致（不区分大小写包含）。

## 3. 登录门

- 复用 `TW.authConfig()` 与 `TW.SSO_ERRORS`（C4 导出）。若 C4 尚未合并，先在 admin.js 内做存在性判断（`TW.authConfig ? ... : 默认仅账号密码`），合并 C4 后删除兜底。
- 登录卡片使用 admin.css 新增 `.admin-auth` 容器（居中、最大宽 400px、1px 描边、圆角 12px、无阴影），内部复用 style.css 的 `field/input/btn` 类。
- 登录成功或 SSO 回跳成功后 `TW.me()`；`TW.onAuthLost` → 回到 `login` 阶段并提示“登录已过期，请重新登录”。

## 4. 设置页细节

- `GET /api/admin/settings` → `{ loginMethods, effectiveMethods, sso, callbackUrl, ai, huaweiConfigured, authMode }`。
- 生效原因：`huawei && !huaweiConfigured` → “服务端未配置华为凭据”；`register && authMode === 'gateway' && !effectiveMethods.register` → “网关模式需配置注册地址”；`password === false` 时注册开关禁用并提示“关闭账号密码登录后注册自动失效”。
- SSO 保存体：`{ enabled, providerName, issuer, clientId, scope, autoCreateUsers, allowedEmailDomains, adminSubjects, adminEmails, callbackUrl? }`；`clientSecret` 仅在输入非空时带上；勾选“清除”时 `clientSecret: null`。多行文本 → `split(/\r?\n/).map(trim).filter(Boolean)`。
- 测试连接对草稿执行（发送同样的体）；结果区显示 `ok`/错误码 + 中文。
- SSO 管理员检测：`TW.admin.users.list({ role: 'admin', status: 'active', pageSize: 100 })` 中 `source === 'sso'` 的数量。
- C3 合并前 `PUT /sso` 返回 404：表单显示“服务端尚未支持 SSO 设置”，不报未捕获错误。

## 5. 动作中文名（操作记录）

| action | 文案 |
|---|---|
| user.create / user.update / user.disable / user.delete | 新增用户 / 修改用户 / 停用用户 / 删除用户 |
| trip.update / trip.delete | 修改行程 / 删除行程 |
| destination.create / destination.update / destination.delete | 新增目的地 / 修改目的地 / 删除目的地 |
| settings.login_methods / settings.sso | 修改登录方式 / 修改 SSO 设置 |
| auth.sso_login | SSO 登录 |
| 其它 | 原样显示 |

## 6. 测试

`test/web-admin-api.test.js`：沙箱加载 api.js + admin-api.js（`remote` 模式，fetch 记录请求）：
1. `users.list({ q: 'a', role: 'admin', status: 'all', page: 2 })` → `GET /api/admin/users?q=a&role=admin&page=2`，带 `Authorization`。
2. `users.update('u 1', {...})` → `PUT /api/admin/users/u%201`。
3. `settings.updateSso` 不传空 `clientSecret`（由 admin.js 组装，单独测组装函数 `buildSsoPayload` —— 从 admin.js 中导出到 `window.TWAdminInternals` 仅供测试，或放 admin-api.js 内）。
4. 演示模式：`users.list()` 返回 `{ items, total }` 且 item 含 `tripCount`；`settings.get()` 拒绝 `demo_unsupported`。
