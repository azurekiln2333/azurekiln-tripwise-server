# Implementation plan

Executor: pi in herdr `wA8:p2`. Planner and reviewer: Claude (`wA8:p1`), who also merges into `main` and handles wrap-up (user decision, 2026-12-06).

Branch `feat/env-deploy-only`, worktree `E:/MyNewProjects/Temp/azurekiln-tripwise-server-wt-env-deploy-only-20261206`. Work only inside that worktree.

Read before coding: `prd.md`, `design.md`, and the specs listed in `implement.jsonl`.

## Rules

- Commit after each step that passes: Conventional Commits, English lowercase imperative subject, **no attribution trailers** (no Co-Authored-By, Signed-off-by or Generated-with).
- `npm test` must pass before every commit. Run `node --check` on each changed `web/assets/*.js` file.
- No new npm dependencies. CommonJS, `'use strict';`, short Chinese comments that explain *why*, Chinese user-facing messages.
- Never print, log, return or commit a secret. Test secrets are dummy literals only.
- Do not touch `docker-compose*.yml`, `Dockerfile` or `.github/` unless a step says so.
- Push the branch after step 3 and again at the end, so CI runs (`git push -u origin feat/env-deploy-only`). Open a PR at the end, not earlier.
- If a step reveals a PRD/design defect, stop and report `BLOCKED env-deploy-only: <reason>`. Do not improvise the scope.

## Steps

- [x] **1. Settings store.** Add `src/app-settings.js` per design §2–§3. Add the db defaults in `db.load()`, plus `test/app-settings.test.js` covering the validation matrix, secret keep/clear/replace, sanitize, and audit without secrets. Nothing calls the store yet.
  Commit: `feat(settings): add admin-managed app settings store`
- [x] **2. Switch runtime reads.** Make AI, Huawei, CORS, CSP and TTL read from `app-settings` (design §3 table). Remove those keys from `config.js`. Add tests for: a change applies without restart, and moved env vars are ignored.
  Commit: `refactor(config): read app settings from the admin store`
- [x] **3. Admin API.** Add `src/routes/admin-settings.js` with the routes in design §4, extend `GET /api/admin/settings`, and add integration tests. Push the branch.
  Commit: `feat(admin): add settings endpoints for ai, huawei, access and sessions`
- [x] **4. Remove SSO env seeding.** Delete `envSeed`/`seedFromEnv`/`applySeed` and their caller. Convert `test/oidc.test.js` to seed `settings.sso` via a helper (design §8).
  Commit: `refactor(sso): drop environment seeding`
- [x] **5. Bootstrap admin.** Remove `ADMIN_ACCOUNTS` everywhere and add the bootstrap code (design §5), `bootstrapOpen` in `/api/auth/config`, and tests. Convert every test that used `ADMIN_ACCOUNTS`.
  Commit: `feat(auth): replace admin_accounts with one-time bootstrap code`
- [x] **6. Remove gateway mode** (design §6). Delete the files and branches and the gateway tests. Add the legacy-`db.json` load test.
  Commit: `refactor(auth): remove oauth2 gateway mode`
- [x] **7. Admin panel UI** (design §7). Add the panels, the bootstrap form and the `admin-api.js` methods. Extend `test/web-admin-api.test.js` for the new client methods and demo stubs. Check layout at 390 px and 1280 px in light and dark by reading the CSS classes used. No screenshots are required, but report which classes you used.
  Commit: `feat(admin): manage ai, huawei, access and session settings in panel`
- [x] **8. Smoke + docs + spec.** Switch `scripts/smoke.js` to configure AI through the panel API. Trim `.env.example` to the PRD R1 list. Update README, `docs/*.md` and the "升级说明" section. Update the Trellis specs: in `backend/index.md`, replace "New settings get a line in `.env.example`" with the panel rule and remove the gateway testing note. Update `platform-auth-admin.md` and `static-hosting.md`.
  Commit: `docs: document panel-managed settings and trim env template`
- [x] **9. Final check.** Run the PRD grep acceptance command (below), the full `npm test` 3 times in a row, and `git log --format=%B main..HEAD | grep -iE "co-authored-by|signed-off-by|generated with"`, which must print nothing. Push, then open the PR: `gh pr create --base main --head feat/env-deploy-only --title "feat: move admin settings out of env" --body "<summary>"`. Wait for `gh pr checks --watch`.

Grep acceptance (must print nothing):

```bash
git grep -n -E "LLM_|HUAWEI_|CORS_ORIGINS|WEB_API_ORIGINS|ACCESS_TOKEN_TTL|REFRESH_TOKEN_TTL|ADMIN_ACCOUNTS|SSO_ENABLED|SSO_PROVIDER_NAME|OIDC_ISSUER|OIDC_CLIENT_|OIDC_SCOPES|OIDC_ADMIN_|OAUTH2_|INTROSPECTION_CACHE_MS" -- src .env.example README.md docs
```

## Review gates (Claude)

- After step 3: review the store, the runtime switch and the API (secrets, validation, no-restart behaviour).
- After step 6: review the gateway removal diff for leftover branches and legacy data loading.
- After step 9: full review, then Claude merges with `git merge --no-ff -m "chore(merge): merge feat/env-deploy-only into main"`, runs `npm test`, pushes, watches the `main` CI, and cleans up the branch and worktree.

## Report format

At each gate, and at the end:

```
DONE env-deploy-only step <n>: <commit sha> <one line>
tests: <pass>/<total>, smoke <x>/120
notes: <anything the reviewer must look at>
```

or `BLOCKED env-deploy-only: <reason>`.

## Rollback points

- Each step is a separate commit. Revert a single step with `git revert <sha>` on the branch.
- After merge: `git revert -m 1 <merge-sha>`, and pin `TRIPWISE_IMAGE=…:sha-547cd5b` (the last image built before this task).
