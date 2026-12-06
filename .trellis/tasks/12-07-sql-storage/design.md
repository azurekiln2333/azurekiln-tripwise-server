# Design: SQL database storage

## 1. Lines and ownership

| Line | Owner | Branch / worktree | Files it owns |
|---|---|---|---|
| S store | p2 | `feat/sql-store`, `E:/MyNewProjects/Temp/azurekiln-tripwise-server-wt-sql-store-20261207` | `src/db.js`, new `src/store/*`, `src/server.js` (init and commit wiring), every `src/*` call-site fix, `scripts/grant-admin.js`, `scripts/smoke.js`, `package.json`, `package-lock.json`, `test/**`, the `test` job in `.github/workflows/ci.yml` |
| P deploy | p5 | `feat/sql-deploy`, `E:/MyNewProjects/Temp/azurekiln-tripwise-server-wt-sql-deploy-20261207` | `Dockerfile`, `docker-compose.yml`, new `docker-compose.mysql.yml`, `docker-compose.build.yml`, `scripts/ci-docker-smoke.sh`, the `docker-smoke` and `image` jobs in `ci.yml`, `.env.example`, `docs/*` |
| Integration | Claude | `feat/sql-storage` | merge of S and P, README |

Contract between the lines is §2 and §6. Neither line changes it without telling Claude.

## 2. Configuration contract

| Variable | Where | Meaning |
|---|---|---|
| `DATABASE_URL` | app | `postgres://user:pass@host:5432/db` or `mysql://user:pass@host:3306/db`. Required. |
| `DATABASE_CONNECT_TIMEOUT_MS` | app | Startup retry budget, default `60000`. Retry every 2 s. |
| `TEST_DATABASE_URL` | tests | Admin URL of a server where tests may create and drop databases. |
| `TRIPWISE_DB_USER`, `TRIPWISE_DB_PASSWORD`, `TRIPWISE_DB_NAME` | compose | Bundled database credentials, default `tripwise` / `tripwise` / `tripwise`. |
| `TRIPWISE_POSTGRES_IMAGE` | compose | Default `postgres:17-alpine`. |
| `TRIPWISE_MYSQL_IMAGE` | compose (mysql override) | Default `mysql:8.4`. |
| `TRIPWISE_DB_DIR` | compose | Host directory of the bundled database, default `./postgres` (`./mysql` in the override). |
| `TRIPWISE_POSTGRES_REPLICAS` | compose | `1` by default. `0` disables the bundled PostgreSQL (MySQL override or external database). |

## 3. Store architecture

The working set stays in memory. The database is the durable store.

- Reads stay synchronous from memory. `db.js` keeps its exported function names and signatures, so route code changes only where it mutates records without a helper.
- Writes: helpers mark records dirty (`saveUser`, `createUser`, `deleteUser`, `insertTrip`, `saveTrip`, `deleteTrip`, `setTripOwner`, `setFavorites`, `saveDestination`, `deleteDestination`, `addEvent`, `revokeToken`). `scheduleSave()` marks all settings rows dirty. Audit every caller that mutates a record and then calls only `scheduleSave()` or nothing (known: `sso-users.upsertSsoUser`, `bootstrap`, `routes/admin.js` trip owner at line 189 and `createUser` disabled flag, `auth.invalidateSessions`, `auth.recordLogin`). Fix each to call the record helper.
- `await db.flush()`: writes all dirty rows in one transaction. Upserts use dialect SQL (`INSERT ... ON CONFLICT` / `INSERT ... ON DUPLICATE KEY UPDATE`).
- Verify mode (`TRIPWISE_STORE_VERIFY=1`, set by the test helper): after each flush, serialize the full memory state and compare it with a full read of the database. A mismatch is a hard error. This catches a mutation path that forgot to mark a record dirty.
- Commit before response: `server.js` runs the handlers with the response held back (capture `res.writeHead` / `res.end`, or a `ctx` response buffer that also covers `ctx.res` redirects in `routes/oidc.js`). After the handlers finish it awaits `db.flush()`, then sends the held response.
- Flush swaps the dirty map out before the write, so records marked by other requests during the write stay dirty for the next flush.
- Commit failure is fail-stop (changed 2026-12-07 after review; reload was unsafe). The write is idempotent (whole-document upserts and deletes), so a failed write is retried 3 times (200 ms, 500 ms, 1000 ms). If it still fails, the store enters a failed state: every pending and later flush rejects, every request gets `503 {"error":"storage_unavailable"}`, the server stops listening, waits at most 2 s for in-flight responses, and exits with code 1. The compose restart policy or the process manager restarts it, and startup reloads the state from the database. Losing the instance-lock connection triggers the same fail-stop. Reason: memory is shared by concurrent requests, so a reload would drop other requests' uncommitted changes after they were told 200, and stale objects held across an await would be written back.
- No user input may make a write fail, because a failed write now stops the process: `doc` columns are `TEXT` / `LONGTEXT` (jsonb rejects `\u0000`), `validateAccount` caps length at 120 and rejects control characters, and deletes run before upserts in each transaction.
- Startup `await db.init()` before `listen`: connect with retry, take the instance lock, run migrations, import `db.json` if the database is empty, load all rows, delete expired revoked tokens.
- Shutdown on SIGINT/SIGTERM: stop accepting, await flush, release lock, close pool.
- Background writes outside a request (startup bootstrap code, timers if any) call `await db.flush()` directly.

## 4. Schema (both dialects)

`doc` is `jsonb` on PostgreSQL and `JSON` on MySQL. IDs are `VARCHAR(64)`. `account` is `VARCHAR(191)` so a utf8mb4 unique index fits.

| Table | Columns | Keys |
|---|---|---|
| `tw_meta` | `name`, `value` | PK `name` (holds `schema_version`) |
| `tw_users` | `id`, `account`, `doc`, `updated_at` | PK `id`, UNIQUE `account` |
| `tw_trips` | `id`, `user_id`, `doc`, `updated_at` | PK `id`, INDEX `user_id` |
| `tw_favorites` | `user_id`, `doc` | PK `user_id` |
| `tw_destinations` | `id`, `doc` | PK `id` |
| `tw_settings` | `name`, `doc` | PK `name` |
| `tw_events` | `id`, `at`, `doc` | PK `id`, INDEX `at`; keep the newest 1000 |
| `tw_revoked_tokens` | `jti`, `expires_at` (unix seconds) | PK `jti`; delete only rows whose `expires_at` has passed |

`revokeToken(jti, exp)` takes the token expiry. The callers in `routes/auth.js` pass `payload.exp`. This also removes the old "keep the last 2500" pruning, which revived revoked refresh tokens.

## 5. Tests

- `test/helpers/db.js`: creates a unique database per server start (`tw_t_<pid>_<counter>`) on `TEST_DATABASE_URL`, returns its `DATABASE_URL`, drops it on stop. `startServer` uses it. `initialData` and seed keep working through the one-time import (write `db.json` into the fresh `DATA_DIR`).
- In-process tests that `require('../src/db')` call `await db.init()` against their own test database.
- Without `TEST_DATABASE_URL`, database tests are skipped with a loud message. With `CI=true`, a missing `TEST_DATABASE_URL` is an error, so CI never skips.
- CI `test` job: matrix `postgres:17-alpine` and `mysql:8.4` service containers.
- New tests: no runtime `db.json`; 503 on commit failure and memory equals database afterward; second instance refused; restart keeps data; revoked token stays revoked after expiry-based pruning; verify mode on for the whole suite.

## 6. Compose shape

- `docker-compose.yml`: services `tripwise`, `postgres`, `watchtower`. `postgres` uses `deploy.replicas: ${TRIPWISE_POSTGRES_REPLICAS:-1}`, a `pg_isready` healthcheck, no published port, data at `${TRIPWISE_DB_DIR:-./postgres}`. Watchtower never updates the database image. The app gets `DATABASE_URL` with a default that points to the bundled service. The app retries the connection, so it does not need `depends_on` conditions.
- `docker-compose.mysql.yml`: override that sets `TRIPWISE_POSTGRES_REPLICAS` default `0` behavior for `postgres`, adds `mysql` with `mysqladmin ping` healthcheck, and changes the app default `DATABASE_URL` to `mysql://...@mysql:3306/...`.
- Verify in docker-smoke that nested defaults like `${DATABASE_URL:-postgres://${TRIPWISE_DB_USER:-tripwise}:...}` resolve as expected. If they do not, build the default URL another way and record why.

## 7. Backup (for docs)

- Database dump: `docker compose exec -T postgres pg_dump -U tripwise -Fc tripwise > tripwise.dump`, restore with `pg_restore --clean`. MySQL: `mysqldump --single-transaction`.
- `.env` (database password, `JWT_SECRET`, `SETTINGS_ENCRYPTION_KEY`).
- `DATA_DIR` only if the keys were auto-generated (`master.key`, `.dev-jwt-secret`). Without the encryption key, saved AI, Huawei and SSO secrets cannot be decrypted.
