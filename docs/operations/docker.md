# Docker

The production image and the local Compose stack.

## The production image

```bash
make docker-build        # docker build --target production, with the pinned versions
docker run --rm -p 3000:3000 --env-file .env.docker \
  -e DB_URL=... -e JWT_ACCESS_SECRET=... -e JWT_REFRESH_SECRET=... nestjs-boilerplate:local
```

The `Dockerfile` is a multi-stage build that follows [pnpm.io/docker](https://pnpm.io/docker).

```mermaid
flowchart LR
    base["base<br/>node slim + pinned pnpm"] --> deps["deps<br/>all dependencies"]
    deps --> build["build<br/>nest build to dist/"]
    base --> prod["prod-deps<br/>production dependencies only"]
    node["node slim + security updates + tini"] --> production
    build -- dist --> production
    prod -- node_modules --> production["production<br/>unprivileged user, node dist/main.js"]
```

| Stage        | What it does                                                                                                                           |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `base`       | `node:<NODE_VERSION>-trixie-slim` plus a pinned pnpm. Current Node releases no longer bundle Corepack, so pnpm is installed explicitly |
| `deps`       | All dependencies from the lockfile (`pnpm install --frozen-lockfile`), cached until `package.json` or the lockfile change              |
| `build`      | `pnpm run build`. `nest build` also copies the i18n JSON and `.hbs` templates into `dist/`, so no extra `COPY` lines are needed        |
| `prod-deps`  | A fresh `pnpm install --prod --frozen-lockfile`, not a prune of the full tree                                                          |
| `production` | The runtime image, described below                                                                                                     |

The `production` stage:

- starts from the Node slim image with Debian security updates applied at build time,
- uses `tini` as PID 1, so signals reach Node and zombie processes are reaped,
- contains `dist/`, production `node_modules` and `package.json`, and nothing else: no pnpm, npm, sources or dev dependencies,
- runs as the unprivileged user `nestjs` (uid 1001),
- sets `NODE_ENV=production` and starts `node dist/main.js`,
- has a `HEALTHCHECK` that calls `/livez` on `APP_PORT`.

One-off tasks reuse the same image and override the command, for example migrations or the seed. See [Deployment](deployment.md#migrations).

`NODE_VERSION` and `PNPM_VERSION` are build arguments. `make docker-build` passes the values from `.node-version` and `package.json`. See [Configuration files](../reference/configuration-files.md#version-pins).

## Local Compose stack

```bash
make docker-up                                       # infrastructure only (what `make dev` needs)
make docker-run                                      # plus migrations, then the built app (profile `app`)
docker compose --profile migrate run --rm migrate    # migrations only
```

| Service            | Image (pinned in the file)                  | Local address                                                       |
| ------------------ | ------------------------------------------- | ------------------------------------------------------------------- |
| `postgres`         | `postgres:18.7-alpine`                      | `127.0.0.1:5432`                                                    |
| `valkey`           | `valkey/valkey:9.2.2-alpine`                | `127.0.0.1:6379` (cache, rate limit and queue)                      |
| `redis-insight`    | `redis/redisinsight:3.10.2`                 | `http://localhost:5540`                                             |
| `mailpit`          | `axllent/mailpit:v1.35.0`                   | `http://localhost:8025` (UI), `1025` (SMTP)                         |
| `aspire-dashboard` | `mcr.microsoft.com/aspire/dashboard:17.0.1` | `http://localhost:18888` (UI), OTLP `4317` (gRPC) and `4318` (HTTP) |
| `migrate`, `app`   | built from the `Dockerfile`                 | `app` on `127.0.0.1:3000`                                           |

`migrate` and `app` sit behind Compose profiles, so `docker compose up` starts only the infrastructure. `app` waits for `migrate` to complete successfully.

Notes:

- Everything is published on `127.0.0.1` only. The default credentials are for development, and the Aspire Dashboard runs without a login.
- Postgres 18 images keep data in a version-specific subdirectory of `/var/lib/postgresql`, so the volume is mounted there and not at `.../data`.
- The `valkey` instance serves three databases: cache (0), rate limit (1) and queue (2).

## Secrets

Compose resolves `${JWT_ACCESS_SECRET:?...}` for the whole file. Both secrets must therefore be **defined** for any `docker compose` command, even infrastructure-only ones. `make setup` creates `.env` with development placeholders, which is enough for `make docker-up`.

The `app` container runs with `NODE_ENV=production`, so it refuses to boot on those placeholders. Replace them before `make docker-run`. `make gen-secrets` prints a fresh pair.

`.env.docker` holds service-hostname defaults for the `app` and `migrate` services (`postgres`, `valkey`, `mailpit`, `aspire-dashboard`) and no secrets. Its values are deliberately unquoted, because `docker run --env-file` keeps quotes as part of the value, while Compose and dotenv strip them.

The compose file builds `DB_URL` from `DB_USER`, `DB_PASSWORD` and `DB_NAME`, so the app and the database can't disagree.

## Variables

Compose-only variables, such as the published ports, are listed in [Environment variables](../reference/environment-variables.md#docker-compose-variables).

## Build context

`.dockerignore` excludes `node_modules`, `dist`, `.git`, `.github`, `.husky`, `.env` files (except `.env.example`), `test` and `README.md`. That keeps secrets out of the image and the build context small.
