# C4 技术设计

契约：父 `design.md` §6、§8。前端规范：`.trellis/spec/frontend/index.md`、`quality-guidelines.md`。

## 1. api.js 连接状态机

```
C = { mode: 'pending'|'remote'|'offline'|'demo', base, authMode, service, checkedAt, sameOrigin, explicitBase }
```

- `initialBase()`：`?api=` → 显式（`explicitBase = true`）；`location.protocol` 为 `http:`/`https:` → `location.origin`；否则 `store.get('tw.base') || 'http://localhost:8787'`。同源时**不读** `tw.base`（避免旧值把部署站点指到 localhost）。
- `wantsDemo()`：`?demo=1` 或 `sessionStorage['tw.demo.optin'] === '1'`。
- `connect(base)`：`wantsDemo()` → 直接 `demo`；否则探测 `/api/health`（超时 1800ms → 改为 4000ms，部署环境首包可能慢）；成功 `remote`；失败时 `file://` → `demo`，其余 → `offline`。
- `offline` 下 `raw()` 抛 `ApiError(0, 'offline', '连不上服务，请稍后重试')`，不进入演示路由。
- `TW.useDemo()`：写 `sessionStorage['tw.demo.optin']='1'` 后 `connect()`；`TW.leaveDemo()` 清除后 `connect()`。
- `sessionKey()` 保持 `tw.session.remote@<base>` / `tw.session.demo`，不迁移已有键。

## 2. SSO 回跳（api.js 顶层，同步执行）

```js
const pending = { code: null, error: null };
(function captureSsoReturn() {
  const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
  const code = hash.get('sso_code');
  const q = new URLSearchParams(location.search);
  const err = q.get('auth_error');
  if (!code && !err) return;
  pending.code = code; pending.error = err;
  q.delete('auth_error');
  const search = q.toString();
  history.replaceState(null, '', location.pathname + (search ? '?' + search : ''));  // 去掉 fragment
})();
```

- `finishSsoReturn()`：`pending.error` → 返回 `{ ok: false, code, message: SSO_ERRORS[code] || 默认 }` 并清空；`pending.code` → 需 `C.mode === 'remote'`，`POST /api/auth/sso/exchange`（不带令牌）→ `setSession(data)` → `{ ok: true, user: data.user }`；交换失败返回 `{ ok: false, code: e.code, message: e.message }`。只执行一次。
- `SSO_ERRORS`（中文）：
  | code | 文案 |
  |---|---|
  | sso_disabled | SSO 登录未开启 |
  | transaction_expired | 登录请求已过期，请重新发起 SSO 登录 |
  | state_mismatch | 登录校验失败，请重新发起 SSO 登录 |
  | missing_code | 认证服务没有返回授权码，请重试 |
  | provider_error | 认证服务拒绝了本次登录 |
  | not_allowed | 该账号不允许登录本站，请联系管理员 |
  | account_disabled | 账号已停用，请联系管理员 |
  | discovery_failed | 无法连接认证服务，请稍后重试 |
  | token_exchange_failed | 认证服务换取令牌失败，请重试 |
  | invalid_id_token | 认证结果校验失败，请重试 |
  | invalid_grant | SSO 登录凭证无效或已过期，请重新登录 |
  | internal_error | SSO 登录失败，请稍后重试 |

## 3. authConfig

```js
let authCfg = null;
async function authConfig({ force } = {}) {
  if (authCfg && !force) return authCfg;
  if (C.mode === 'demo') return (authCfg = DEMO_AUTH_CONFIG);
  try { authCfg = await raw('GET', '/api/auth/config').then(r => r.status === 200 ? r.data : r.status === 404 ? LEGACY_AUTH_CONFIG : Promise.reject(...)); }
  catch (e) { throw e; }   // offline 时由调用方显示连接错误
  return authCfg;
}
```

`connect()` 时清空 `authCfg`。导出新增：`authConfig`、`ssoLogin`、`finishSsoReturn`、`useDemo`、`leaveDemo`、`SSO_ERRORS`。保留原导出（含 `sso`、`demoAdmin`），保证 admin.js 在 C5 合并前仍可运行。

## 4. app.js 改动点（参考 demo 行号，导入后行号相同）

| 位置 | 改动 |
|---|---|
| 启动（约 L451） | `S.conn = await TW.connect(); const sso = await TW.finishSsoReturn(); S.auth = await TW.authConfig().catch(() => null);` 成功则 `S.user = sso.user` 并 `showApp()` |
| `connText`（约 L466） | 新文案；`offline` 分支 |
| `loginHTML`（约 L485–518） | 按 `S.auth.methods` 组装区块：`formBlock`、`ssoBlock`、`huaweiBlock`、分隔线仅在表单与其它方式同时存在时出现；只剩 SSO 时 `btn-primary btn-block` |
| `connCardHTML`（约 L520） | 同源已连接时简化；`offline` 显示“使用离线演示”按钮（`data-act="use-demo"`） |
| 菜单（约 L593） | 管理后台入口条件渲染，`href="/admin"` |
| `openSso`（约 L652） | 删除；`'sso-login'` 动作改为 `TW.ssoLogin('/')`；删除 `'sso-password'` 动作 |
| 账号信息（约 L1599） | `src` 映射加 `sso: 'SSO 单点登录'`；显示角色“管理员/普通用户” |
| 重新连接（约 L1693–1714） | 文案替换“本地服务”；`offline` 不再提示“继续使用演示数据” |
| `onAuthLost` | 若原因是 `account_disabled` 显示对应文案 |

切换登录/注册标签时若 `register=false` 强制 `S.authMode = 'login'`。

## 5. 测试沙箱（`test/helpers/web-sandbox.js`）

`loadApi({ href, fetchImpl, storage })` → 创建 `vm` 上下文：`window`（=globalThis）、`location`（由 `new URL(href)` 生成可写对象）、`history.replaceState`（更新 location 并记录调用）、`localStorage`/`sessionStorage`（Map 实现）、`fetch`（由测试提供，返回 `{ ok, status, json() }`）、`AbortController`、`setTimeout`、`URLSearchParams`、`URL`、`crypto.randomUUID`。读取 `web/assets/api.js` 源码 `vm.runInContext`，返回 `context.TW` 与记录。`test/web-api.test.js` 用例：

1. `https://trip.example.com/` → `connect()` 请求 `https://trip.example.com/api/health`，成功 `remote`。
2. 同上 fetch 抛错 → `offline`，`TW.session()` 为 null，`localStorage` 无 `tw.session.demo`。
3. `https://trip.example.com/?demo=1` → `demo`。
4. `file:///C:/web/index.html` 且 fetch 失败 → `demo`。
5. `https://trip.example.com/#sso_code=abc` → 加载后 `location.hash === ''`；`finishSsoReturn()` POST `/api/auth/sso/exchange` body `{code:'abc'}`，返回 `ok: true`，会话已保存；再次调用返回 `null`。
6. `https://trip.example.com/admin?auth_error=state_mismatch&x=1` → `location.search === '?x=1'`，`finishSsoReturn()` 返回中文 message。
7. `/api/auth/config` 404 → 退回旧版配置。

## 6. 兼容

- Flutter/HarmonyOS 客户端不受影响（只改 web/）。
- 旧浏览器存的 `tw.base=http://localhost:8787` 在同源部署下被忽略。
