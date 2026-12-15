# Installation

Get the API running locally with Postgres, Valkey (a Redis-compatible store), a mail catcher and the Aspire Dashboard for traces, logs and metrics.

## Prerequisites

| Tool            | Version | Why                                                                        |
| --------------- | ------- | -------------------------------------------------------------------------- |
| Node.js         | 26.15.0 | pinned in `.node-version`; `engines.node` in `package.json` is `>=26.15.0` |
| pnpm            | 12.29.0 | the only supported package manager (`packageManager` in `package.json`)    |
| Docker          | recent  | runs the local infrastructure from `docker-compose.yaml`                   |
| make (optional) | any     | every target wraps a `pnpm` or `docker` command                            |

`make doctor` compares your Node and pnpm versions with the pins.

## Quick start

```bash
git clone <your-fork-url> && cd nestjs-boilerplate
make setup          # check toolchain, install deps, create .env and .env.test.local
make docker-up      # postgres, valkey, redisinsight, mailpit, aspire dashboard
make migration-run  # create the schema
make seed           # optional: create the admin user
make dev            # watch mode on http://localhost:3000
```

Without `make`:

```bash
pnpm install
cp .env.example .env
pnpm run docker:up
pnpm run migration:run
pnpm run seed
pnpm run start:dev
```

Run `make help` to list every target.

Once the app is up:

| What                   | Where                                                                |
| ---------------------- | -------------------------------------------------------------------- |
| API                    | <http://localhost:3000/api>                                          |
| API docs (Scalar)      | <http://localhost:3000/docs> (development only)                      |
| Liveness and readiness | <http://localhost:3000/livez>, `/readyz`, `/health`                  |
| Mailpit                | <http://localhost:8025>                                              |
| RedisInsight           | <http://localhost:5540> (add a database: host `valkey`, port `6379`) |
| Aspire Dashboard       | <http://localhost:18888>                                             |

The probe routes live at the server root, not under `/api`.

## The steps in detail

### Install

`pnpm install` installs two TypeScript compilers on purpose. `tsc` is TypeScript 7 and does the type-check. `tsc6` is TypeScript 6 and is what the Nest CLI uses to build. See [ADR 5](../adr/0005-typescript-7-and-6-side-by-side.md). If `pnpm exec tsc -v` prints something other than 7.x, a global `tsc` is probably shadowing the project's. Always go through `pnpm exec` or `pnpm run`.

pnpm 12 blocks dependency build scripts unless they are listed under `allowBuilds` in `pnpm-workspace.yaml`. If you add a dependency that needs a build step, add it there.

### Configure

`make setup` copies `.env.example` to `.env`. Every variable is validated at boot, and the app refuses to start on a missing or malformed one. See [Environment variables](../reference/environment-variables.md) and [Configuration](../architecture/configuration.md).

The development JWT secrets in `.env.example` contain `change-me`. They are rejected when `NODE_ENV` is `production` or `staging`. `make gen-secrets` prints a fresh pair.

### Start the infrastructure

`make docker-up` starts:

| Service            | Purpose                                            | Address                                          |
| ------------------ | -------------------------------------------------- | ------------------------------------------------ |
| `postgres`         | primary database (Postgres 18)                     | `127.0.0.1:5432`                                 |
| `valkey`           | cache (db 0), rate limit (db 1), queue (db 2)      | `127.0.0.1:6379`                                 |
| `redis-insight`    | browse Redis keys                                  | `http://localhost:5540`                          |
| `mailpit`          | catches outgoing email                             | `http://localhost:8025`, SMTP `1025`             |
| `aspire-dashboard` | traces, logs and metrics UI, plus an OTLP receiver | `http://localhost:18888`, OTLP `4317` and `4318` |

Compose refuses to run unless `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` are defined, even for infrastructure-only commands. `.env` from `make setup` defines them. See [Docker](../operations/docker.md).

Stop everything with `make docker-down`. `make docker-reset FORCE=1` also deletes the volumes, including the database.

### Migrate and seed

The app never migrates on boot. Apply the schema yourself:

```bash
make migration-run
make seed
```

The seed creates an admin from `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` (at least 10 characters) and `SEED_ADMIN_NAME`. It is safe to run more than once. See [Database and migrations](../guides/database-and-migrations.md#seeding).

### Run

`make dev` runs `pnpm run start:dev`, which watches `src/` and restarts on change.

Try the whole flow:

1. `POST /api/auth/register` with an email, a password and a name.
2. Open the verification email in Mailpit and copy the token from the link.
3. `POST /api/auth/verify-email` with that token. Verification is optional, so you can skip it and log in right away.
4. `POST /api/auth/login`, then call `GET /api/todos` with `Authorization: Bearer <accessToken>`.

See [Authentication](../architecture/authentication.md) for the details of each endpoint.

## Check that it works

```bash
make check    # lint, typecheck and unit tests; needs no services
make cov      # unit tests with coverage thresholds
make e2e      # needs Postgres and Redis and a .env.test.local
make ci       # everything CI runs, except the Docker jobs
```

## When something fails

[Troubleshooting](../guides/troubleshooting.md) covers the common boot errors, the Redis-down behaviour and 401/403/429 surprises.

## Next steps

- Read [Project structure](project-structure.md).
- Add your first feature: [Adding a feature module](../guides/adding-a-feature-module.md).
- Rename the app: change `APP_NAME` and `APP_PREFIX` in `.env`, `name` and `author` in `package.json`, and the image name in the `Makefile` and `docker-compose.yaml`.
