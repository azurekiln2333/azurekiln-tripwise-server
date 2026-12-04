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
- 提交前 `npm test` 通过；不得提交密钥、令牌、`.env`、`data/`。

## 分支与 worktree

- `main` 是唯一长期分支，只由主 agent（codex）在主工作树合并与推送；**绝不 force-push `main`**，不改写 `main` 历史。
- 每个任务一个分支 `feat/<slug>`（修复用 `fix/<slug>`）+ 独立 worktree `../tripwise-wt/<slug>`；子 agent 只在自己的 worktree 内工作。
- 合并流程：分支 CI 绿 + 审查通过 → `git merge --no-ff` → `npm test` → 推送 `main` → `gh run watch` 等 `main` 绿 → 删除远端分支、worktree、本地分支。
- 细则见 `.trellis/tasks/12-02-tripwise-web-platform/design.md` §11 与 `implement.md` §5。

## 收尾检查（主 agent 每次宣布完成前）

- 检查所有分支：`git fetch --prune && git branch -a`，`git branch --no-merged main`、`git branch -r --no-merged origin/main` 为空；已合并的分支全部删除（本地与远端），`git worktree list` 只剩主工作树；**最终只剩 `main`**。
- 通过 `gh` 获取 CI 状态，不凭推测：`gh run list --branch main --limit 5`、`gh run list --commit "$(git rev-parse origin/main)"`，必要时 `gh run watch <id> --exit-status`；`main` 最新提交的所有工作流必须 `completed success`。
- `gh pr list --state open` 为空；`git log --format=%B | grep -iE "co-authored-by|signed-off-by|generated with"` 无输出。

## 模型与会话

- 主 agent（codex）必须运行在 `gpt-6-astra`，推理强度 `ultra` 或 `xhigh`；开工前自检，不满足则停下告知用户。
- 按用户 2026-12-04 本任务专项指令，同工作区四个 pi 子 agent 全部使用 `newapi/deepseek-v4.1-flash`、thinking `max`；主 agent 负责切换与核对。
- 出现断流 / 流中断、429 或限流、连接断开、或单个会话达到 100 轮时，开新会话并重新派发任务（先保存进度到 `implement.md` 复选框与 journal；429 先指数退避）。步骤见父任务 `implement.md` §3。

## 派发

- 派发给子 agent 的 prompt 第一行必须是 `Active task: .trellis/tasks/<任务目录>`，并写明 worktree、分支、要读的文件与回报格式（`DONE <slug>: ...` / `BLOCKED <slug>: ...`）。
- 同一时间一个子 agent 只做一个任务。

## 可见性与外部操作

- GitHub 仓库已按用户 2026-12-04 指令改为**公开**；GHCR 镜像包独立保持私有，公开镜像须经用户明确授权。不得新增协作者或 Deploy Key。
- 远端删除只限：已合并的 `feat/*`、`fix/*` 分支，以及发布验证用的 rc 标签与对应 Release；其它远端删除、仓库设置修改须先征得用户同意。
