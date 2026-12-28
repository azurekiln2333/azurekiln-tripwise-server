# Container deployment contract

## 1. Scope / trigger

Applies to Tripwise's single-port Docker runtime, both Compose variants, GHCR publication and deployment guide. Keep the application dependency-free; container validation runs in GitHub Actions when a local Docker daemon is unavailable.

## 2. Signatures

- Runtime command: `docker-entrypoint.sh <command...>`; root invocation prepares `DATA_DIR`, best-effort assigns it to `node:node`, then uses `setpriv` to execute as `node`. Non-root invocation executes the command directly.
- Exactly two Compose files: `docker-compose.yml` (pull) and `docker-compose.build.yml` (build override). Both use the `.yml` extension; there is no private-image override.
- Pull deployment: `docker compose -f docker-compose.yml up -d`. The default GHCR package is public and pulls anonymously without Docker login.
- Source build: `docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build`.
- Admin recovery: stop `tripwise`, run `docker compose -f docker-compose.yml run --rm --no-deps tripwise node scripts/grant-admin.js <account>`, then start it again. Never access the JSON store concurrently from this one-off writer.

## 3. Contracts

- Every tunable Compose value is a `${VAR:-default}` reference, read from `.env` or the shell environment. Never hard-code a value that a deployer could need to change. The `.env` file is optional (`env_file: [{path: .env, required: false}]`, Docker Compose ≥ 2.24): with no `.env`, with the template copied verbatim, or with any variable left empty, Compose must resolve to the defaults below and the stack must start.
- Application defaults: `HOST=0.0.0.0`, `PORT=17652`, `DATA_DIR=/app/data` in the image. Compose passes the same `${HOST:-0.0.0.0}`, `${PORT:-17652}` and `${DATA_DIR:-/app/data}` into `environment`, and uses `${PORT}` as the container side of the port mapping and `${DATA_DIR}` as the mount target. One variable therefore drives both the server and the wiring around it, whether it comes from `.env` or the shell. The image `HEALTHCHECK` reads `process.env.PORT`.
- Host-side variables: `TRIPWISE_BIND_HOST` (`127.0.0.1`), `TRIPWISE_PORT` (`17652`), `TRIPWISE_DATA_DIR` (`./data`), `TRIPWISE_IMAGE` (GHCR `latest`; use `sha-<short-commit>` to pin a rollback), `TRIPWISE_BUILD_IMAGE` (`tripwise:local`), `TRIPWISE_RESTART` (`unless-stopped`), `TRIPWISE_AUTO_UPDATE` (`true`), `TRIPWISE_LOG_MAX_SIZE` (`10m`), `TRIPWISE_LOG_MAX_FILE` (`3`).
- Watchtower variables: `COMPOSE_PROJECT_NAME` (`tripwise`, also the Watchtower scope), `WATCHTOWER_IMAGE` (`nickfedor/watchtower:1.23.2`), `WATCHTOWER_RESTART`, `WATCHTOWER_POLL_INTERVAL` (`600` s), `WATCHTOWER_CLEANUP` (`true`), `DOCKER_SOCKET` (`/var/run/docker.sock`). `WATCHTOWER_LABEL_ENABLE` stays fixed at `true`; making it configurable would let one setting update every container on the host. Watchtower mounts only the Docker socket and reads no credential file. The build override disables Watchtower for the app and puts the Watchtower service behind the `auto-update` profile.
- `JWT_SECRET` is required for production. `SETTINGS_ENCRYPTION_KEY` is recommended. Behind a TLS reverse proxy set `PUBLIC_URL=https://<host>` and `TRUST_PROXY=1`.
- `.env.example` leaves `APP_VERSION` commented out. Compose `env_file: .env` injects empty values too, so an uncommented empty `APP_VERSION` would override the version baked into the image. Override only with an explicit value; the template path is asserted in the smoke test and the published image.
- The Dockerfile builds the web in a separate `web` stage on the build platform (`npm ci`, then `npm run build`). The runtime image receives only `web/dist` plus `web/assets/destinations.js` and `web/assets/planning.js`, which the server loads; Vue, Vite and the web source stay out of it.
- `.dockerignore` is allowlist-based. The image includes only app files and the explicitly approved scripts; runtime `data/`, `.env`, `.trellis/`, reference material, and test-only scripts must not enter the image.
- On `main` pushes, explicitly publish `latest`, `main`, and `sha-<7>` tags. `docker/metadata-action` automatic latest generation stays disabled so version tags do not acquire an unintended latest alias. The `sha-<7>` tag is restricted to the default branch (`enable={{is_default_branch}}`) so no version release can rewrite a tag used for rollback. Version tags publish semver tags only and do not publish latest or sha tags.
- Image publication depends on both `docker-smoke` and `e2e` (`needs: [docker-smoke, e2e]` in `.github/workflows/ci.yml`). `docker-smoke` already depends on both database test jobs. A browser or browser-fixture cleanup failure must block publication, including on main and version tags.
- The source repository and GHCR package are public. The earlier private constraint was a planner assumption and was revoked by the user's December 4, 2026 correction. Obtain user consent before changing visibility, adding collaborators or adding a Deploy Key. Publication verification is read-only: use the workflow token to verify the repository is public, that package visibility is exactly `public` (any other value, including `private` or empty, fails the job without being "fixed"), tags attached to the just-built digest, amd64+arm64 manifests, the image file allowlist and an exact `APP_VERSION`; emit only non-sensitive conclusions to the Actions summary. The job also proves anonymous access with an empty `DOCKER_CONFIG`. Release CLI calls must pass the repository explicitly because that job does not check out the repository.

## 4. Validation & error matrix

| Condition | Expected handling |
|---|---|
| Container starts as root | Create `DATA_DIR`; attempt `chown`; if unsupported, warn and continue to `setpriv` as `node` |
| Container starts non-root | Execute command without chown or privilege escalation |
| Bind-mounted data cannot be chowned | Emit an actionable host ownership warning; smoke test must fail if actual data ownership is not `node:node` |
| CI registration data invalid | Smoke test uses an email accepted by the real auth validator and fails on non-2xx |
| Image has an unapproved root/script file | Fail the image allowlist assertion |
| Template `.env.example` used as compose `env_file` | `APP_VERSION` stays absent from the resolved environment; an explicit value still overrides |
| No `.env` file at all | Both Compose files still parse; every value resolves to its default and the service becomes healthy |
| `.env` sets `PORT` / `DATA_DIR` | Container env, port-mapping target and mount target all follow the same value; HEALTHCHECK stays healthy |
| Published package is not public, expected tag missing from digest, or either architecture missing | Fail the publication check; do not attempt to change visibility |
| Package is public | Default pull deployment and Watchtower update anonymously; publication check pulls with an empty Docker credential config |
| Release target already exists | Skip creation; otherwise create it using explicit `--repo` and `--verify-tag` |
| Browser test or browser-fixture cleanup fails | Fail `e2e`; skip dependent image publication |

## 5. Good / base / bad cases

- Good: pull deployment starts with `docker compose -f docker-compose.yml up -d`, with or without `.env`, and persists `TRIPWISE_DATA_DIR`; the public image needs no login.
- Bad: hard-code `PORT: "17652"` in Compose `environment` or as the mapping target. A `.env` `PORT` is then silently overridden, or the server listens on a port nothing maps to.
- Base: build deployment works offline from source and does not run Watchtower by default.
- Bad: run `grant-admin.js` beside the live server, or start a second Tripwise instance on the same database. Both are refused by the database instance lock; do not work around it.
- Bad: a MySQL `DATABASE_URL` without TLS and without `allowPublicKeyRetrieval=true`. MySQL 8 uses `caching_sha2_password`; the first connection (and every connection after a MySQL restart) then fails authentication and the app cannot start. Tests can miss this because a root healthcheck warms the server's auth cache; the Docker smoke connects as the app user and catches it. The bundled MySQL default URL carries `?allowPublicKeyRetrieval=true` (compose-internal network only).
- Bad: let Watchtower update the bundled PostgreSQL / MySQL image. Database major upgrades need a manual dump and restore, so database services carry `com.centurylinklabs.watchtower.enable: "false"`.
- Bad: use broad `!scripts/**` dockerignore exceptions. Exclude `scripts/**` first, then re-include only approved files to keep test scripts out of production images.

## 6. Tests required

- Branch CI is green before merge (tests and builds run in CI only, not on the developer machine).
- The `e2e` job runs `npx --no-install playwright test`, then `node e2e/verify-cleanup.js` with `if: always()`. Its isolated PostgreSQL service must have no `tw_t_%` database left; system temp must have no `tripwise-e2e-*` data directory; fixture listeners on ports 17652/17653 must be stopped. See [browser quality contracts](../frontend/quality-guidelines.md#browser-ci-contract).
- `docker compose config` omits services whose profile is not active: a check for a profiled service (for example Watchtower in the build overlay) must accept “absent” as well as “present with that profile”.
- `bash -n scripts/ci-docker-smoke.sh`; parse `.github/workflows/ci.yml` as YAML and statically verify the image conditions, explicit latest flavor, default-branch-only sha tag, explicit GH repo, and email test fixture.
- GitHub Actions `docker-smoke`: build image; assert image and script allowlist; verify root and non-root entrypoint behavior, application PID 1 UID, persistent directory and DB ownership, healthcheck, HTML/API routes; resolve both Compose files with no `.env`, with the template, and with a custom `.env` (defaults, `APP_VERSION` absent unless set, port/mount/env following `PORT`/`DATA_DIR`, Watchtower mounting only the Docker socket); then `compose up` the built image with no `.env` and with a custom `PORT` until healthy.
- On main/tag publication, verify repository public, package visibility exactly `public`, actual digest tags, amd64+arm64, image payload and an exact `APP_VERSION`, then write the redacted summary.

## 7. Wrong vs correct

### Wrong

```dockerignore
!scripts/
!scripts/ci-backend.sh
```

The directory-level exception can expose unrelated scripts from the build context.

### Correct

```dockerignore
!scripts/
scripts/**
!scripts/ci-backend.sh
!scripts/grant-admin.js
```

Keep the directory available for explicitly re-included files but exclude its contents before individual file allowlisting.
