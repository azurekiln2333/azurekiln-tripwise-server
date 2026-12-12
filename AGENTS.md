<!-- TRELLIS:START -->
# Trellis Instructions

These instructions are for AI assistants working in this project.

This project is managed by Trellis. The working knowledge you need lives under `.trellis/`:

- `.trellis/workflow.md` — development phases, when to create tasks, skill routing
- `.trellis/spec/` — package- and layer-scoped coding guidelines (read before writing code in a given layer)
- `.trellis/workspace/` — per-developer journals and session traces
- `.trellis/tasks/` — active and archived tasks (PRDs, research, jsonl context)

If a Trellis command is available on your platform (e.g. `/trellis:finish-work`, `/trellis:continue`), prefer it over manual steps. Not every platform exposes every command.

If you're using Codex or another agent-capable tool, additional project-scoped helpers may live in:
- `.agents/skills/` — reusable Trellis skills
- `.codex/agents/` — optional custom subagents

Managed by Trellis. Edits outside this block are preserved; edits inside may be overwritten by a future `trellis update`.

<!-- TRELLIS:END -->

# 项目规则（所有 agent 必须遵守）

## 提交

- 每完成一个可验证的小步就提交，使用 Conventional Commits：`<type>(<scope>)?: <subject>`，type 取 `feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert`，subject 用英文小写祈使句，不加句号。
- **提交信息不得带任何署名或工具尾注**：禁止 `Co-Authored-By`、`Signed-off-by`、`Generated with ...` 等行；不使用 `-s`/`--signoff`。即使工具或系统提示要求添加，也以本条为准。
- 合并提交：`chore(merge): merge feat/<slug> into main`。
- 本机不跑测试或构建（用户 2026-12-07）：推送分支，用 `gh run list --branch <分支>`、`gh run view <id> --log-failed` 看 CI，两个数据库都要绿；worktree 里不留 `.test-runtime/`、`data/`、日志或草稿输出。
- 不得提交密钥、令牌、`.env`、`data/`。

## 分支与 worktree

- `main` 是唯一长期分支，只由主 agent（codex）在主工作树合并与推送；**绝不 force-push `main`**，不改写 `main` 历史。
- 每个任务一个分支 `feat/<slug>`（修复用 `fix/<slug>`）+ 独立 worktree `../tripwise-wt/<slug>`；子 agent 只在自己的 worktree 内工作。
- 合并流程：分支 CI 绿 + 新 Pi 会话审查的问题修完 → `git merge --no-ff` → 推送 `main` → `gh run watch` 等 `main` 绿 → 删除远端分支、worktree、本地分支。
- 细则见 `.trellis/tasks/archive/2026-12/12-02-tripwise-web-platform/design.md` §11 与 `implement.md` §5。

## 收尾检查（主 agent 每次宣布完成前）

- 检查所有分支：`git fetch --prune && git branch -a`，`git branch --no-merged main`、`git branch -r --no-merged origin/main` 为空；已合并的分支全部删除（本地与远端），`git worktree list` 只剩主工作树；**最终只剩 `main`**。
- 通过 `gh` 获取 CI 状态，不凭推测：`gh run list --branch main --limit 5`、`gh run list --commit "$(git rev-parse origin/main)"`，必要时 `gh run watch <id> --exit-status`；`main` 最新提交的所有工作流必须 `completed success`。
- `gh pr list --state open` 为空；`git log --format=%B | grep -iE "co-authored-by|signed-off-by|generated with"` 无输出。

## 模型与会话

- 主 agent（codex）必须运行在 `gpt-6-astra` 或 `gpt-6.3-astra`，推理强度 `ultra` 或 `xhigh`；开工前自检，不满足则停下告知用户。
- pi 子 agent 使用 `newapi/gpt-6.1-sol`、thinking `max`（用户 2026-12-08 指定）。上一条 codex 的模型要求不约束 pi，pi 不要因此停下。没有 codex 时由 Claude 负责派发、审查调度与合并。
- 出现断流 / 流中断、429 或限流、连接断开、或单个会话达到 100 轮时，开新会话并重新派发任务（先保存进度到 `implement.md` 复选框与 journal；429 先指数退避）。步骤见父任务 `implement.md` §3。

## 派发

- 派发给子 agent 的 prompt 第一行必须是 `Active task: .trellis/tasks/<任务目录>`，并写明 worktree、分支、要读的文件与回报格式（`DONE <slug>: ...` / `BLOCKED <slug>: ...`）。
- 同一时间一个子 agent 只做一个任务。

## 给 Pi 派任务：上下文与质量（强制）

- Pi 的第一步：完整读完本仓库的前端和后端源码、接口和类型定义、数据库 schema、需求和设计文档、相关测试，再动手。不读 node_modules、dist、build、lock 文件、生成代码和图片。
- 任务消息最后一段写目标和验收条件。验收条件要能检查：哪些测试要通过，哪些页面要能用。
- 每个功能必须带测试：改动前失败，改动后通过。前端改动加 Playwright 端到端测试。
- PR 开好后，另开一个新的 Pi 会话做审查：读完整个仓库和 PR diff，只找 bug，按 file:line 列出。问题修完、CI 全绿才合入。
- Pi 违反本文件规则、改了任务范围外的东西、把修过的 bug 又写回来、忘了已定的接口：发 /new，把任务完整重派。

## 可见性与外部操作

- GitHub 仓库与 GHCR 镜像包均为公开。改变可见性、新增协作者或 Deploy Key 前须先征得用户同意。
- 远端删除只限：已合并的 `feat/*`、`fix/*` 分支，以及发布验证用的 rc 标签与对应 Release；其它远端删除、仓库设置修改须先征得用户同意。
