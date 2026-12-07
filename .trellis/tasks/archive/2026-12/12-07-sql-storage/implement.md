# Implement: SQL database storage

## Steps

- [ ] 1. S: add `pg` and `mysql2`, `src/store/` dialect adapters (connect, lock, migrate, load, upsert, delete, transaction) and migrations.
- [ ] 2. S: `db.js` on top of the store: init, dirty tracking, flush, reload, verify mode, one-time import, expiry-based revoked tokens.
- [ ] 3. S: `server.js` init before listen, commit before response, 503 on commit failure, shutdown flush. Fix every mutation call site.
- [ ] 4. S: test helpers with per-test databases, update tests, new tests from design §5, CI `test` matrix (PostgreSQL, MySQL).
- [ ] 5. P: Dockerfile `npm ci --omit=dev`, compose with bundled PostgreSQL, MySQL override, docker-smoke for both, `.env.example`.
- [ ] 6. P: docs: deploy, backup, restore, external database.
- [ ] 7. Claude: merge S and P into `feat/sql-storage`, README, PR, CI green, merge to `main`, watch `main` CI.

## Rules

- One commit per verifiable step. Conventional Commits, no attribution trailers.
- Local machine has no database server. Push the branch and use `gh run watch <id> --exit-status` for database tests. Run `node --check` and database-free tests locally before each push.
- Do not change the contract in design §2 or §6 without telling Claude.

## Validation

- CI `test` green for PostgreSQL and MySQL, `docker-smoke` green for both compose variants, `image` green on `main`.
