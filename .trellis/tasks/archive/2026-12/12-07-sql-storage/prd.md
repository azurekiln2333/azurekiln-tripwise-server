# PRD: SQL database storage (PostgreSQL / MySQL)

## Goal

Tripwise stores all persistent business data in a SQL database. The deployer selects PostgreSQL or MySQL. No business data stays in files.

User decisions (2026-12-07):

- "全部数据给我存进数据库去": all business data goes into the database.
- "postgresql+mysql二选一": support both PostgreSQL and MySQL. The deployment selects one.
- "用在生产环境的东西不要乱来": production-grade behavior. No silent fallbacks, no data loss paths.
- Tripwise was never deployed in production. Old `db.json` data does not need a long-term migration path. A one-time import is still provided for the current test deployment.

## Requirements

- R1 Data in the database: users, trips with all sub-resources, favorites, destinations, settings (login methods, SSO, AI, Huawei, access, sessions, bootstrap code hash), audit events, revoked tokens.
- R2 `DATABASE_URL` selects the driver by scheme: `postgres://` or `postgresql://` for PostgreSQL 14 or later, `mysql://` for MySQL 8.0 or later. Without a valid `DATABASE_URL` the server does not start. The error message names the variable. There is no file fallback.
- R3 Durability: the changes of one request commit in one database transaction before the response (JSON or redirect) is sent. A failed commit is retried. If it still fails, the request gets `503 storage_unavailable` and the process exits non-zero, so the supervisor restarts it with state loaded from the database. A 200 response is never sent for a change that is not committed.
- R3a No user input can make a commit fail.
- R4 One Tripwise instance per database. Startup takes a database lock (PostgreSQL advisory lock, MySQL `GET_LOCK`). A second instance, or `scripts/grant-admin.js` while the server runs, exits with a clear message.
- R5 Versioned schema migrations per dialect run at startup inside a transaction where the dialect allows it.
- R6 One-time import: if the database has no data and `DATA_DIR/db.json` exists, import it, then rename it to `db.json.imported-<timestamp>`.
- R7 Keys stay out of the database: `JWT_SECRET` and `SETTINGS_ENCRYPTION_KEY` come from the environment. If they are not set, the server generates them into `DATA_DIR` files as before.
- R8 Compose: `docker-compose.yml` alone, with no `.env`, starts Tripwise and PostgreSQL. The database has no published port. `docker-compose.mysql.yml` is an override that switches to MySQL. An external database works by setting `DATABASE_URL` and disabling the bundled database. Every value is env-referenced with a default.
- R9 New runtime npm dependencies: `pg` and `mysql2` only. `package-lock.json` is committed. The Docker image installs with `npm ci --omit=dev`.
- R10 Docs list what to back up and how to restore, for both databases.

## Acceptance criteria

- [ ] CI runs the full test suite against PostgreSQL and against MySQL (service containers). No test is skipped in CI.
- [ ] docker-smoke: default compose (PostgreSQL) with and without `.env`; the MySQL override; data survives a restart; a second app instance is refused.
- [ ] A test proves that no `db.json` is written at runtime.
- [ ] A test proves that a failed commit returns 503 and exits non-zero, and that after restart the database holds every change that got 200 and none from the failed request.
- [ ] A test proves that concurrent writes are all persisted.
- [ ] A property test proves that random strings (NUL, control characters, lone surrogates, very long) in user fields never make a commit fail, on both databases.
- [ ] A test proves that every mutation path persists (store verify mode compares memory with the database after each commit).
- [ ] Docs: deploy, backup and restore for both databases; `.env.example` updated.

## Out of scope

- Horizontal scaling with several app instances on one database (blocked by R4).
- API shape changes.
