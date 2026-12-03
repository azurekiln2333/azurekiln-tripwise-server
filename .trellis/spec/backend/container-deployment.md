# Container deployment contract

## 1. Scope / trigger

Applies to Tripwise's single-port Docker runtime, both Compose variants, GHCR publication and deployment guide. Keep the application dependency-free; container validation runs in GitHub Actions when a local Docker daemon is unavailable.

## 2. Signatures

- Runtime command: `docker-entrypoint.sh <command...>`; root invocation prepares `DATA_DIR`, best-effort assigns it to `node:node`, then uses `setpriv` to execute as `node`. Non-root invocation executes the command directly.
- Pull deployment: `docker compose -f docker-compose.yaml up -d`.
- Source build: `docker compose -f docker-compose.yaml -f docker-compose.build.yaml up -d --build`.
- Admin recovery: stop `tripwise`, run `docker compose -f docker-compose.yaml run --rm --no-deps tripwise node scripts/grant-admin.js <account>`, then start it again. Never access the JSON store concurrently from this one-off writer.

## 3. Contracts

- Image listens on container port `8787`; `HOST=0.0.0.0`, `PORT=8787`, `DATA_DIR=/app/data`. Persistent host data is `./data`.
- `TRIPWISE_IMAGE` selects the pull image; unset or empty uses the GHCR `latest` default. Use `sha-<short-commit>` for a fixed rollback image.
- `TRIPWISE_BIND_HOST` defaults to `127.0.0.1`; `TRIPWISE_PORT` defaults to `8787`.
- `COMPOSE_PROJECT_NAME` defaults to `tripwise` and is also the Watchtower scope. `WATCHTOWER_POLL_INTERVAL` defaults to `600` seconds. The pull deployment enables Watchtower for the Tripwise service; the build override disables it and places the Watchtower service behind the `auto-update` profile.
- `DOCKER_CONFIG_DIR` must point to the host directory containing `config.json` when the private GHCR credential is needed by Watchtower. Log in with a credential that has package-read access; do not store the token in the project `.env`.- `JWT_SECRET` is required for production. `SETTINGS_ENCRYPTION_KEY` is recommended. Behind a TLS reverse proxy set `PUBLIC_URL=https://<host>` and `TRUST_PROXY=1`.
- `.env.example` leaves `APP_VERSION` commented out. Compose `env_file: .env` injects empty values too, so an uncommented empty `APP_VERSION` would override the version baked into the image. Override only with an explicit value; the template path is asserted in the smoke test and the published image.
- `.dockerignore` is allowlist-based. The image includes only app files and the explicitly approved scripts; runtime `data/`, `.env`, `.trellis/`, reference material, and test-only scripts must not enter the image.
- On `main` pushes, explicitly publish `latest`, `main`, and `sha-<7>` tags. `docker/metadata-action` automatic latest generation stays disabled so version tags do not acquire an unintended latest alias. The `sha-<7>` tag is restricted to the default branch (`enable={{is_default_branch}}`) so no version release can rewrite a tag used for rollback. Version tags publish semver tags only and do not publish latest or sha tags.
- The source repository is public; the GHCR package stays private. Publication verification is read-only: use the workflow token to verify repository visibility is public, package visibility is private, tags attached to the just-built digest, amd64+arm64 manifests and the image file allowlist plus a non-empty `APP_VERSION`; emit only non-sensitive conclusions to the Actions summary. Release CLI calls must pass the repository explicitly because that job does not check out the repository.

## 4. Validation & error matrix

| Condition | Expected handling |
|---|---|
| Container starts as root | Create `DATA_DIR`; attempt `chown`; if unsupported, warn and continue to `setpriv` as `node` |
| Container starts non-root | Execute command without chown or privilege escalation |
| Bind-mounted data cannot be chowned | Emit an actionable host ownership warning; smoke test must fail if actual data ownership is not `node:node` |
| CI registration data invalid | Smoke test uses an email accepted by the real auth validator and fails on non-2xx |
| Image has an unapproved root/script file | Fail the image allowlist assertion |
| Template `.env.example` used as compose `env_file` | `APP_VERSION` stays absent from the resolved environment; an explicit value still overrides |
| Published package or repository is not public/private as expected, expected tag missing from digest, or either architecture missing | Fail the publication check; do not attempt to change visibility |
| Release target already exists | Skip creation; otherwise create it using explicit `--repo` and `--verify-tag` |

## 5. Good / base / bad cases

- Good: pull deployment authenticates to private GHCR, persists `./data`, and Watchtower can read the same Docker credential configuration.
- Base: build deployment works offline from source and does not run Watchtower by default.
- Bad: bind `./data` without checking `db.json` ownership, or execute `grant-admin.js` beside the live server; concurrent JSON writes can lose data.
- Bad: use broad `!scripts/**` dockerignore exceptions. Exclude `scripts/**` first, then re-include only approved files to keep test scripts out of production images.

## 6. Tests required

- `npm test` remains green before each commit.
- `bash -n scripts/ci-docker-smoke.sh`; parse `.github/workflows/ci.yml` as YAML and statically verify the image conditions, explicit latest flavor, default-branch-only sha tag, explicit GH repo, and email test fixture.
- GitHub Actions `docker-smoke`: build image; assert image and script allowlist; verify root and non-root entrypoint behavior, application PID 1 UID, persistent directory and DB ownership, healthcheck, HTML/API routes, both Compose configurations, and that the template `.env.example` does not inject `APP_VERSION`.
- On main/tag publication, verify repository public / package private, actual digest tags, amd64+arm64, image payload and a non-empty `APP_VERSION`, then write the redacted summary.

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
