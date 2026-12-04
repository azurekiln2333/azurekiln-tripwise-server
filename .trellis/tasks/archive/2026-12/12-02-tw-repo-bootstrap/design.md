# C1 技术设计

以父任务 `design.md` §1、§2、§10、§11 为准；本文件只补充 C1 专属细节。

## 1. 提交拆分（顺序即执行顺序）

| # | 提交信息 | 内容 |
|---|---|---|
| 0 | `chore(trellis): ...` / `docs(trellis): ...` | 规划者已完成 |
| 1 | `feat(ai): add llm-backed chat and itinerary endpoints` | 现有 WIP 5 个修改文件 + `src/routes/ai.js` |
| 2 | `chore: ignore local editor state and reference exports` | `.gitignore` 追加；`.gitattributes` 追加 `*.sh text eol=lf`、`*.jpg binary`、`*.png binary`、`*.webp binary` |
| 3 | `feat(web): import reference web client` | `web/**`（原样） |
| 4 | `feat(server): serve web client on the api port` | `src/static.js`、`src/server.js`、`src/config.js`、`.env.example` |
| 5 | `test: add node test runner with static hosting coverage` | `test/helpers/server.js`、`test/static.test.js`、`test/health.test.js`、`package.json`、`.node-version`、`scripts/ci-backend.sh` |
| 6 | `ci: add backend test workflow` | `.github/workflows/ci.yml` |
| 7 | `docs(spec): align specs with bootstrap` | 仅在需要修正 spec 时 |

## 2. `.gitignore` 追加

```
# 本地编辑器/工具状态
history.json
.qfli/
# 参考导出原件与早期草稿（已导入 web/）
/588c64fc-*/
/demo/
```

## 3. `src/static.js`

导出 `serveStatic(req, res, pathname) → boolean`（true 表示已响应）。

- 仅处理 `GET`/`HEAD`；`server.js` 在路径**不以 `/api/` 开头**时调用（先判断前缀，API 404 逻辑保持不变）。
- 解码：`decodeURIComponent` 失败 → 400 纯文本；含 `\0`、`\\` 或任一路径段以 `.` 开头 → 404。
- 映射：`/`→`index.html`；`/admin`→`admin.html`；`/share`→`share.html`；`/admin/`、`/share/` → 301 去尾斜杠（保留 query）；`/index.html`、`/admin.html`、`/share.html` 直接可访问。
- `path.resolve(webDir, '.' + rel)` 后必须 `startsWith(webDir + path.sep)`，否则 404；`fs.stat` 非文件 → 404。
- 头：`Content-Type`（MIME 表，未知 → `application/octet-stream`）、`Content-Length`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: same-origin`、`X-Frame-Options: DENY`；HTML 另加 CSP（父 design §2）与 `Cache-Control: no-cache`；其他 `Cache-Control: public, max-age=300` + `ETag: W/"<size>-<mtimeMs>"`，命中 `If-None-Match` → 304 无 body。
- `HEAD` 只发头。`fs.createReadStream(...).pipe(res)`，流错误时 `res.destroy()`。
- 未命中 → 404 `text/plain; charset=utf-8` “Not Found”。
- 参考 HTML 无内联 `<script>`，但有内联 `style=` 属性与 Google Fonts，CSP 中 `style-src 'unsafe-inline'` 与 fonts 域名必须保留；用浏览器实测无 CSP 报错。

## 4. `src/server.js` / `src/config.js`

- `config.host = process.env.HOST || '0.0.0.0'`；`server.listen(config.port, config.host)`，日志行保留原有 listening 字样（smoke 与测试依赖它）。
- `config.webDir = path.resolve(process.env.WEB_DIR || path.join(__dirname, '..', 'web'))`。
- `config.appVersion = process.env.APP_VERSION || require('../package.json').version`；`/api/health` 增加 `version`。
- `config.corsOrigins`：`CORS_ORIGINS` 逗号分隔；空 = 维持现状 `*`；非空 = 仅当请求 `Origin` 命中时回显该 Origin 并加 `Vary: Origin`。
- API 响应同样加 `X-Content-Type-Options: nosniff`。
- `.env.example` 增加 `HOST`、`WEB_DIR`、`CORS_ORIGINS`、`APP_VERSION`（带中文注释）。

## 5. 测试

- `test/helpers/server.js`：`startServer(extraEnv) → Promise<{ base, child, dataDir, stop() }>`；`spawn(process.execPath, ['src/server.js'], { env: { ...process.env, PORT, DATA_DIR, ...extraEnv } })`；端口取法参照 `scripts/smoke.js`；`DATA_DIR` 用 `fs.mkdtempSync(os.tmpdir())`；等待 stdout 出现 listening 行（超时 10s 报错并附 stderr）；`stop()` 杀进程并 `fs.rmSync(dataDir, { recursive: true, force: true })`。**C2/C3 的测试复用此 helper**。
- `test/static.test.js`：逐条覆盖 PRD 验收里的静态路径（穿越、点文件、304、尾斜杠 301、HEAD、API JSON 404 不变）。
- `test/health.test.js`：`version` 字段存在且为非空字符串。
- `package.json`：`"test": "node --test \"test/**/*.test.js\" && node scripts/smoke.js"`，`engines.node: ">=22"`；不加任何依赖。
- `scripts/ci-backend.sh`：`#!/usr/bin/env bash`、`set -euo pipefail`、`node --version`、`npm test`；LF 行尾；`git update-index --chmod=+x scripts/ci-backend.sh`。

## 6. CI（最小版）

```yaml
name: CI
on:
  push:
    branches: ['**']
    tags: ['v*']
  pull_request:
  workflow_dispatch:
permissions:
  contents: read
concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version-file: .node-version
      - run: bash scripts/ci-backend.sh
```

Actions 大版本以 `D:\My2KProjects\cnb2api-panel\.github\workflows\` 为准（它已在用 checkout@v7 / setup-node@v7）。若 `.node-version` 的 26.12.1 在 setup-node 上不可用，改为 cnb2api-panel 实际可用的版本，并同步 Dockerfile 的 `NODE_VERSION`（C6）。

## 7. GitHub

> 2026-12-04 更正：以下私有创建命令与禁止公开条目是已作废的规划假设，仅保留历史记录。当前仓库与现有 GHCR 包均为 public，默认匿名拉取；改变可见性须用户同意。

- `git branch -m master main`
- `gh repo create azurekiln2333/azurekiln-tripwise-server --private --source . --remote origin --push --description "行程有谱 tripwise 服务端与 Web 前端"`
- 确认默认分支为 `main`（`gh repo view --json defaultBranchRef`）；`gh run watch` 等首次运行结束；失败则修复、提交、再推。
- **不得**把仓库或 GHCR 包设为 public（需用户决定）。
