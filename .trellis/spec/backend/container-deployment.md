# Container deployment contract

## 1. Scope / trigger

Applies to Tripwise's single-port Docker runtime, both Compose variants, GHCR publication and deployment guide. Keep the application dependency-free; container validation runs in GitHub Actions when a local Docker daemon is unavailable.

## 2. Signatures

- Runtime command: `docker-entrypoint.sh <command...>`; root invocation prepares `DATA_DIR`, best-effort assigns it to `node:node`, then uses `setpriv` to execute as `node`. Non-root invocation executes the command directly.
- Pull deployment: `docker compose -f docker-compose.yaml up -d`. The default GHCR package is public and pulls anonymously without Docker login.
- Optional custom private image: add `-f docker-compose.private.yaml` so Watchtower can read `config.json`.
- Source build: `docker compose -f docker-compose.yaml -f docker-compose.build.yaml up -d --build`.
- Admin recovery: stop `tripwise`, run `docker compose -f docker-compose.yaml run --rm --no-deps tripwise node scripts/grant-admin.js <account>`, then start it again. Never access the JSON store concurrently from this one-off writer.

## 3. Contracts

- Image listens on container port `8787`; `HOST=0.0.0.0`, `PORT=8787`, `DATA_DIR=/app/data`. Persistent host data is `./data`.
- `TRIPWISE_IMAGE` selects the pull image; unset or empty uses the GHCR `latest` default. Use `sha-<short-commit>` for a fixed rollback image.
- `TRIPWISE_BIND_HOST` defaults to `127.0.0.1`; `TRIPWISE_PORT` defaults to `8787`.
- `COMPOSE_PROJECT_NAME` defaults to `tripwise` and is also the Watchtower scope. `WATCHTOWER_POLL_INTERVAL` defaults to `600` seconds. The pull deployment enables Watchtower for the Tripwise service; the build override disables it and places the Watchtower service behind the `auto-update` profile.
- `DOCKER_CONFIG_DIR` is optional. It only matters when the GHCR package is private and `docker-compose.private.yaml` is layered on; it then points at the host directory containing `config.json`, and Watchtower reads that file at `/config.json`. Log in with a credential that has package-read access; do not store the token in the project `.env`. The default `docker-compose.yaml` must not reference `config.json`, so a public image runs out of the box without any Docker credential file.
- `JWT_SECRET` is required for production. `SETTINGS_ENCRYPTION_KEY` is recommended. Behind a TLS reverse proxy set `PUBLIC_URL=https://<host>` and `TRUST_PROXY=1`.
- `.env.example` leaves `APP_VERSION` commented out. Compose `env_file: .env` injects empty values too, so an uncommented empty `APP_VERSION` would override the version baked into the image. Override only with an explicit value; the template path is asserted in the smoke test and the published image.
- `.dockerignore` is allowlist-based. The image includes only app files and the explicitly approved scripts; runtime `data/`, `.env`, `.trellis/`, reference material, and test-only scripts must not enter the image.
- On `main` pushes, explicitly publish `latest`, `main`, and `sha-<7>` tags. `docker/metadata-action` automatic latest generation stays disabled so version tags do not acquire an unintended latest alias. The `sha-<7>` tag is restricted to the default branch (`enable={{is_default_branch}}`) so no version release can rewrite a tag used for rollback. Version tags publish semver tags only and do not publish latest or sha tags.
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
| Published package is not public, expected tag missing from digest, or either architecture missing | Fail the publication check; do not attempt to change visibility |
| Package is public | Default pull deployment and Watchtower update anonymously; publication check pulls with an empty Docker credential config |
| Release target already exists | Skip creation; otherwise create it using explicit `--repo` and `--verify-tag` |

## 5. Good / base / bad cases

- Good: pull deployment starts with `docker compose -f docker-compose.yaml up -d` and persists `./data`; a public image needs no login, a private one adds `docker-compose.private.yaml` so Watchtower can read the same Docker credential configuration.
- Base: build deployment works offline from source and does not run Watchtower by default.
- Bad: bind `./data` without checking `db.json` ownership, or execute `grant-admin.js` beside the live server; concurrent JSON writes can lose data.
- Bad: use broad `!scripts/**` dockerignore exceptions. Exclude `scripts/**` first, then re-include only approved files to keep test scripts out of production images.

## 6. Tests required

- `npm test` remains green before each commit.
- `bash -n scripts/ci-docker-smoke.sh`; parse `.github/workflows/ci.yml` as YAML and statically verify the image conditions, explicit latest flavor, default-branch-only sha tag, explicit GH repo, and email test fixture.
- GitHub Actions `docker-smoke`: build image; assert image and script allowlist; verify root and non-root entrypoint behavior, application PID 1 UID, persistent directory and DB ownership, healthcheck, HTML/API routes, both Compose configurations plus the private override, that the template `.env.example` does not inject `APP_VERSION`, that the default Compose Watchtower mounts only the Docker socket, and that only the private override mounts `config.json`.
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
