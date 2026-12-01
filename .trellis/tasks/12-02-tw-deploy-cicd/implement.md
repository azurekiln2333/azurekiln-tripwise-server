# C6 执行清单（tw-pi-4）

工作目录：`../tripwise-wt/tw-deploy-cicd`（分支 `feat/tw-deploy-cicd`，基于 C1 合并后的 `main`）。每步提交（Conventional Commits，无署名）并 `git push`。

- [ ] 0. `python ./.trellis/scripts/task.py start .trellis/tasks/12-02-tw-deploy-cicd`；读 AGENTS.md 项目规则、父 prd/design §9 §10 §11、本任务 prd/design、design 列出的 cnb2api-panel 参考文件
- [ ] 1. `build(docker): add runtime image with privilege-dropping entrypoint`：`Dockerfile`、`docker-entrypoint.sh`（可执行位）、`.dockerignore`、`.gitattributes`
- [ ] 2. `build(compose): add pull and build compose files with watchtower`：两份 compose
- [ ] 3. `ci: add docker smoke test job`：`scripts/ci-docker-smoke.sh` + `ci.yml` 的 `docker-smoke`
- [ ] 4. `ci: publish multi-arch images to ghcr and releases on tags`：`image`、`release` 作业、`concurrency`
- [ ] 5. `docs(deploy): add nginx example and deployment guide`：`nginx.conf`、`docs/deploy.md`、`.env.example` 段落
- [ ] 6. 推送分支，`gh run watch` 直到结束；`test`、`docker-smoke` success，`image`/`release` skipped
- [ ] 7. 回报 `DONE tw-deploy-cicd: <commits> | tests: pass | ci: <url> | notes: 合并到 main 后需确认 image 作业与 GHCR 标签`
- [ ] 8. （codex 合并后）协助确认 main 上 `image` 成功：`gh run list --branch main --limit 1`；`gh api /user/packages/container/azurekiln-tripwise-server/versions --jq '.[0].metadata.container.tags'`

## 验证命令

```bash
bash scripts/ci-docker-smoke.sh          # 需要 Docker
docker compose -f docker-compose.yaml config -q
docker compose -f docker-compose.yaml -f docker-compose.build.yaml config -q
gh run list --branch feat/tw-deploy-cicd --limit 3
gh run view <id> --json jobs --jq '.jobs[] | "\(.name): \(.conclusion)"'
git log --format=%B main..HEAD | grep -iE "co-authored-by|signed-off-by|generated with" && echo BAD || echo OK
```

## 回滚点

- 新增文件为主；`ci.yml` 改动可单独 revert。镜像问题时固定旧 `sha-` 标签。
