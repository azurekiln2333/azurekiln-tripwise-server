# azurekiln-tripwise-server

行程有谱(tripwise)后端服务:行程/待办/行李/预算/收藏 REST API + 认证。
**零第三方依赖**(仅 Node 18+ 内置模块),数据存 JSON 文件,可直接 `npm start` 跑起来。

## 启动

```bash
npm start          # 默认 0.0.0.0:8787
npm run smoke      # 冒烟测试:含本地 fake OpenAI-compatible 服务,不调用外部模型
PORT=9000 npm start
```

## OpenAI-compatible itinerary assistant

The assistant uses the provider configured in the server runtime. Set
LLM_API_BASE_URL, LLM_API_KEY, and LLM_MODEL before starting the service;
the key must stay in the server environment and must never be added to the
Flutter app. The base URL defaults to https://api.openai.com/v1. If the key
or model is unset, authenticated AI status reports unavailable and all other
server APIs continue to work. LLM_TIMEOUT_MS defaults to 60000 and is bounded
to 1000..120000 milliseconds.

For a shell session, configure the variables and then run npm start:

    PowerShell:
    $env:LLM_API_BASE_URL = 'https://api.openai.com/v1'
    $env:LLM_API_KEY = 'your-server-side-key'
    $env:LLM_MODEL = 'your-model-name'
    npm start

    POSIX shell:
    export LLM_API_BASE_URL=https://api.openai.com/v1
    export LLM_API_KEY='your-server-side-key'
    export LLM_MODEL='your-model-name'
    npm start

Authenticated endpoints:

    GET  /api/ai/status      -> {configured, model}
    POST /api/ai/chat        {message, locale} -> {reply, model}
    POST /api/ai/itinerary   {prompt, locale} -> {itinerary, model}

The status response never contains the provider key. Provider errors are
returned with stable sanitized error codes; prompts, authorization headers,
and provider response bodies are not logged.

## 与 azurekiln-oauth2 登录网关联动

设置以下环境变量即进入 **gateway 模式**(不配置则为内置 **local 模式**,契约完全一致):

| 变量 | 作用 |
|---|---|
| `OAUTH2_TOKEN_URL` | 网关令牌端点;配置后登录/刷新转发(OAuth2 密码授权 / refresh_token 授权) |
| `OAUTH2_INTROSPECTION_URL` | RFC 7662 自省端点;校验网关签发的 access_token(带 30s 缓存) |
| `OAUTH2_REGISTER_URL` | 网关注册端点(约定 JSON `{account,password,nickname}`;不配置则注册落在本地档案) |
| `OAUTH2_REVOCATION_URL` | 网关吊销端点,登出时转发 |
| `OAUTH2_CLIENT_ID` / `OAUTH2_CLIENT_SECRET` | 网关客户端凭据(Basic / form 均携带) |

联动行为:
- **登录**:账号密码 → 网关 `grant_type=password` → 令牌原样返回给客户端,本地补齐用户档案;
- **校验**:所有受保护接口对 Bearer 令牌做自省(`active:true` 即通过,`sub` 即用户标识);
- **刷新/登出**:分别转发 `refresh_token` 授权与吊销端点;
- **客户端**:Flutter 端只对接本服务(`POST /api/auth/login` 等),不感知网关存在——网关地址变更只改服务端配置。

## 接口一览

认证(契约与 OAuth2 对齐):
```
POST /api/auth/register    {account(手机号/邮箱), nickname, password}
POST /api/auth/login       {account, password}            → access_token/refresh_token/expires_in + user
POST /api/auth/huawei      {authorizationCode}            → access_token/refresh_token/expires_in + user
POST /api/auth/refresh     {refresh_token}                → 新令牌对(旋转,旧 refresh 作废)
POST /api/auth/logout      {refresh_token?, access_token?}
POST /api/introspect       {token}                        → RFC 7662 形状 {active, sub, username...}
GET  /api/me               Bearer
```

华为账号接口只接受 HarmonyOS Account Kit 返回的一次性授权码。服务端需要配置 `HUAWEI_CLIENT_ID`、`HUAWEI_CLIENT_SECRET`，可选覆盖 `HUAWEI_ACCOUNT_TOKEN_URL` 和 `HUAWEI_ACCOUNT_USERINFO_URL`；未配置时返回 501，不信任客户端直接提交的 UnionID/OpenID。

行程(全部需 Bearer,按用户隔离):
```
GET    /api/trips?scope=upcoming|past
POST   /api/trips                                {title,destination,startDate,endDate,note?,budget?}
GET    /api/trips/:id
PUT    /api/trips/:id
DELETE /api/trips/:id
PUT    /api/trips/:id/budget                     {budget|null}
POST   /api/trips/:id/activities                 {dayIndex,title,time?}
PUT    /api/trips/:id/activities/:activityId     {title?,time?,done?}
DELETE /api/trips/:id/activities/:activityId
POST   /api/trips/:id/todos                      {title}
PUT    /api/trips/:id/todos/:todoId              {title?,done?}
DELETE /api/trips/:id/todos/:todoId
POST   /api/trips/:id/packing                    {name}
POST   /api/trips/:id/packing/template           按 10 项模板补齐
PUT    /api/trips/:id/packing/:itemId            {name?,done?}
DELETE /api/trips/:id/packing/:itemId
POST   /api/trips/:id/expenses                   {title,amount,category(transport|hotel|food|ticket|shopping|other)}
DELETE /api/trips/:id/expenses/:expenseId
```

收藏 / 目录 / 统计:
```
GET    /api/favorites                  Bearer
PUT    /api/favorites                  {ids:[...]} 全量覆盖
POST   /api/favorites/:destinationId
DELETE /api/favorites/:destinationId
GET    /api/destinations               公开,目的地目录
GET    /api/destinations/:id
GET    /api/stats                      Bearer,行程/足迹/待办/收藏/累计花费
GET    /api/health
```

## 存储与安全

- 数据:`data/db.json`(原子写);生产替换存储时只需重写 `src/db.js`,业务层不感知。
- 口令:scrypt + 随机盐;令牌:HS256 JWT(开发密钥自动生成于 `data/.dev-jwt-secret`,生产务必设 `JWT_SECRET`)。
- 吊销:refresh 旋转 + jti 黑名单;登出后访问令牌立即失效。
