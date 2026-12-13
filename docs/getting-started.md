# Getting Started

## Prerequisites

- Node.js `26.15.0` and pnpm `12.29.0` (pinned in `.node-version` and
  `package.json#packageManager`; `engines` requires at least those). `make doctor` checks
  your installed versions.
- Docker + Docker Compose for local Postgres, Valkey (Redis), Mailpit and the
  observability stack
- `make` (optional convenience; every target wraps a `pnpm` or `docker` command)

## The short version

```bash
git clone <your-fork-url> && cd nestjs-boilerplate
make setup          # doctor + install + create .env and .env.test.local
make docker-up
make migration-run
make seed           # optional: admin from SEED_ADMIN_*
make dev
```

`make help` lists every target. The rest of this page explains each step.

## 1. Install

```bash
pnpm install        # make install
```

Two TypeScript compilers are installed on purpose: `tsc` is TypeScript 7 (type-check) and
`tsc6` is TypeScript 6 (used by the Nest CLI). See
[ADR-0005](./adr/0005-typescript-7-and-6-side-by-side.md). If `pnpm exec tsc -v` prints 6.x
or something unexpected, a globally installed `tsc` may be shadowing the project's.

## 2. Configure

```bash
cp .env.example .env        # make setup does this if the file is missing
```

Every variable is validated at boot; the app refuses to start on a missing or malformed
one ([Configuration](./configuration.md)). The development JWT secrets in `.env.example`
contain `change-me` and are rejected when `NODE_ENV` is `production` or `staging`; make
real ones with `make gen-secrets`.

## 3. Start the infrastructure

```bash
make docker-up              # pnpm run docker:up
```

| Service      | Purpose                                       | Address                              |
| ------------ | --------------------------------------------- | ------------------------------------ |
| Postgres 18  | primary database                              | `127.0.0.1:5432`                     |
| Valkey       | cache (db 0), rate limit (db 1), queue (db 2) | `127.0.0.1:6379`                     |
| RedisInsight | browse the Redis/Valkey keys                  | `http://localhost:5540`              |
| Mailpit      | catches outgoing email                        | `http://localhost:8025`, SMTP `1025` |
| Grafana LGTM | traces, logs, metrics (OTLP `4317`/`4318`)    | `http://localhost:3001`              |

Compose needs the JWT variables to be defined; `.env` provides them. Stop with
`make docker-down`; `make docker-reset FORCE=1` also deletes the volumes.

## 4. Migrate and seed

The app never migrates at boot ([Database](./database.md)):

```bash
make migration-run          # pnpm run migration:run
make seed                   # admin user from SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD
```

`DB_SYNC` defaults to `false`. Setting it to `true` lets TypeORM sync the schema from
entities in `development` only (never in production), but then the database no longer
matches the migrations; use migrations.

## 5. Run

```bash
make dev                    # pnpm run start:dev (watch mode)
```

- API: `http://localhost:3000/api`
- API docs (Scalar, development only): `http://localhost:3000/docs`
- Probes: `http://localhost:3000/livez`, `/readyz`, `/health` (root, not under `/api`)

Try the flow: `POST /api/auth/register`, open the verification email in Mailpit, call
`POST /api/auth/login`, then `GET /api/todos` with `Authorization: Bearer <accessToken>`.
([Authentication](./authentication.md)).

## 6. Verify

```bash
make check                  # lint + typecheck + unit tests, no services needed
make cov                    # unit tests with coverage thresholds
make e2e                    # needs Postgres + Redis and .env.test.local
make ci                     # everything CI runs except Docker
```

## Next

- [Architecture](./architecture.md)
- [Adding a Feature Module](./adding-a-feature-module.md)
- [Troubleshooting](./troubleshooting.md)
