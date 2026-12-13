# NestJS Boilerplate

[![CI](https://github.com/sbicoredev/nestjs-boilerplate/actions/workflows/ci.yaml/badge.svg)](https://github.com/sbicoredev/nestjs-boilerplate/actions/workflows/ci.yaml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-26.15.0-brightgreen.svg)](https://nodejs.org)

A production-grade NestJS 12 starter for backend services, built with authentication, observability, resilience and operational readiness in from day one rather than bolted on later.

Instead of a bare `nest new` scaffold, this ships with JWT authentication, a background job queue, validated config, a two-tier cache, Redis-backed rate limiting, request-correlated structured logging, OpenTelemetry tracing/metrics, i18n, email and health probes, all wired together, so feature work can start immediately.

📖 **Full documentation:** [`docs/`](./docs/README.md): architecture, per-subsystem guides, and [ADRs](./docs/adr/) for the decisions baked into this starter.

## Features

- **Authentication** — register, login, refresh, logout, email verification and password reset. Short-lived stateless access JWTs, database-backed rotating refresh tokens with reuse detection, scrypt password hashing, `user`/`admin` roles. Every route is private unless marked `@Public()`. See [Authentication](docs/authentication.md).
- **Background jobs** — BullMQ on Redis. Verification and reset emails are queued and retried with backoff; the worker can run in the API process or as its own deployment. See [Queues](docs/queues.md).
- **PostgreSQL via TypeORM** — pooling, TLS, explicit migrations (never run at boot), a CI drift check, an idempotent admin seed, soft deletes, UUIDv7 primary keys.
- **Two-tier caching** — in-memory LRU + Redis behind `CacheService` (fail-open), plus an opt-in `@HttpCache()` for whole-response caching.
- **Rate limiting** — global `@nestjs/throttler` on its own Redis connection, stricter limits on auth routes, fail-open when Redis is down.
- **Request context & structured logging** — Pino with request-ID correlation, secret redaction, and stack traces on every logged 5xx.
- **Tracing & metrics** — OpenTelemetry auto-instrumentation exported over OTLP (push), with a local Grafana LGTM stack in `docker-compose.yaml`.
- **Error handling** — one RFC 9457 Problem Details shape for every error and validation failure.
- **Health probes** — `/livez` (static), `/readyz` (Postgres) and `/health` (Postgres, Redis, memory), served at the server root, outside the API prefix.
- **Validated configuration** — one typed config class per domain, fail-fast at boot; placeholder secrets are rejected in production and staging.
- **Pagination convention** — `PaginationQueryDto` / `Paginated<T>` / `@ApiPaginatedResponse()`.
- **i18n** — `nestjs-i18n` with generated key types.
- **Email** — Handlebars templates over SMTP (Mailpit locally) or SendGrid's SMTP relay.
- **OpenAPI docs** — Scalar UI at `/docs`, mounted in development only.
- **Security defaults** — strict Helmet CSP for the API, configurable CORS, explicit trust-proxy, whitelist validation, compression. See [`SECURITY.md`](SECURITY.md).
- **Graceful shutdown** — always on: stops accepting work, drains in-flight requests, closes the queue worker, flushes telemetry.
- **Tooling** — Biome via Ultracite, Husky + lint-staged + commitlint, Vitest unit and supertest e2e, a Makefile, GitHub Actions CI and CodeQL, Dependabot.
- **Docker** — a multi-stage production `Dockerfile` and a Compose stack: Postgres, Valkey, RedisInsight, Mailpit, Grafana LGTM, plus optional `migrate` and `app` services.

## Tech stack

| Concern                       | Choice                                                                                                                             |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Framework                     | [NestJS](https://nestjs.com) 12 (Express)                                                                                          |
| Language                      | TypeScript 7 for type-checking, TypeScript 6 for the Nest CLI build ([ADR-0005](docs/adr/0005-typescript-7-and-6-side-by-side.md)) |
| Runtime / package manager     | Node.js 26.15.0, [pnpm](https://pnpm.io) 12.29.0 (pinned in `package.json`)                                                        |
| Database                      | PostgreSQL 18 + TypeORM                                                                                                            |
| Auth                          | `@nestjs/jwt`, scrypt (`node:crypto`)                                                                                              |
| Queue                         | BullMQ + `@nestjs/bullmq`                                                                                                          |
| Cache                         | `cache-manager` + `cacheable` + `@keyv/redis`                                                                                      |
| Rate limiting                 | `@nestjs/throttler` + `@nestjs-redis/throttler-storage`                                                                            |
| Redis (local)                 | Valkey (Redis-compatible)                                                                                                          |
| Logging                       | `nestjs-pino` (JSON, pretty-printed in dev)                                                                                        |
| Tracing / metrics             | OpenTelemetry SDK, OTLP export                                                                                                     |
| Observability backend (local) | `grafana/otel-lgtm`                                                                                                                |
| i18n                          | `nestjs-i18n`                                                                                                                      |
| Email                         | `@nestjs-modules/mailer` + Handlebars, Mailpit (local)                                                                             |
| API docs                      | `@nestjs/swagger` + Scalar                                                                                                         |
| Validation                    | `class-validator` / `class-transformer`                                                                                            |
| Health checks                 | `@nestjs/terminus`                                                                                                                 |
| Testing                       | Vitest + Supertest                                                                                                                 |
| Lint/format                   | [Biome](https://biomejs.dev) via [Ultracite](https://ultracite.dev)                                                                |
| Git hooks                     | Husky, Commitlint (Conventional Commits), lint-staged                                                                              |

## Project structure

```text
src/
├── main.ts                   # bootstrap: telemetry, create app, configureApp(), listen
├── app.setup.ts              # configureApp(): prefix, versioning, CORS, Helmet, docs, shutdown
├── app.module.ts             # root module, global pipe / interceptors / filter
├── configs/                  # one validated, typed config class per domain
├── common/                   # constants, decorators, DTOs (pagination), base entity, utils
├── core/                     # cross-cutting infrastructure, imported once via CoreModule
│   ├── cache/                # two-tier cache, CacheService, opt-in HTTP cache
│   ├── database/             # TypeORM module + standalone DataSource for the CLI
│   ├── email/                # EmailQueue (producer), EmailProcessor (worker), EmailService, templates
│   ├── filters/              # global exception filter (Problem Details)
│   ├── http-context/         # request-scoped context (request ID)
│   ├── internationalization/ # i18n setup + translation files
│   ├── observability/        # OpenTelemetry + Pino logging
│   ├── queue/                # BullMQ connection
│   └── ratelimiter/          # Redis-backed, fail-open rate limiting
├── database/                 # migrations/ and seeds/ (run by the CLI, not by the app's DI graph)
└── modules/                  # feature modules: where product work happens
    ├── auth/                 # register, login, refresh, logout, verify, reset; guards
    ├── users/                # user entity, admin-only user management
    ├── health/               # /livez /readyz /health
    └── todo/                 # reference CRUD module: copy this pattern
test/                         # e2e tests and helpers
scripts/check-pins.sh         # verifies that every Node/pnpm pin agrees
Dockerfile                    # multi-stage production image
docker-compose.yaml           # local infrastructure (+ optional app and migrate profiles)
.github/                      # CI, CodeQL, Dependabot, shared setup action
```

## Prerequisites

- Node.js 26.15.0 and pnpm 12.29.0 (`.node-version`, `package.json` `packageManager`; `make doctor` checks them)
- Docker + Docker Compose, for local Postgres, Valkey, Mailpit and the observability stack
- `make` (optional: every target wraps a `pnpm` script or `docker` command)

## Getting started

```bash
git clone https://github.com/sbicoredev/nestjs-boilerplate.git
cd nestjs-boilerplate

make setup          # check toolchain, install deps, create .env and .env.test.local
make docker-up      # Postgres, Valkey, RedisInsight, Mailpit, Grafana LGTM
make migration-run  # create the schema (the app never migrates at boot)
make seed           # optional: create the admin user from SEED_ADMIN_*
make dev            # watch mode
```

Without `make`, the same steps are `pnpm install`, `cp .env.example .env`, `pnpm run docker:up`, `pnpm run migration:run`, `pnpm run seed`, `pnpm run start:dev`. Run `make help` for every target.

The app listens on `APP_PORT` (default `3000`) under the route prefix `APP_ROUTE_PREFIX` (default `/api`). `DB_SYNC` defaults to `false`: the schema is created by migrations only.

Once running:

- **API docs (Scalar):** `http://localhost:3000/docs` (development only)
- **Liveness / readiness / health:** `http://localhost:3000/livez`, `/readyz`, `/health` (not under `/api`)
- **Mailpit (verification and reset emails):** `http://localhost:8025`
- **RedisInsight:** `http://localhost:5540` (add a database: host `valkey`, port `6379`)
- **Grafana (traces, logs, metrics):** `http://localhost:3001`

Try it: `POST /api/auth/register`, open the verification email in Mailpit, `POST /api/auth/login`, then call `/api/todos` with the access token.

## Environment variables

All configuration is validated at startup; see [`.env.example`](.env.example) for the full list with descriptions. Real environment variables always win over the env file. Groups: application, database, Redis, cache, rate limiting, authentication (JWT secrets/TTLs, `FRONTEND_URL`), queue, seed, observability, email. See [Configuration](docs/configuration.md).

- `.env.example` — local development (copy to `.env`)
- `.env.test.local.example` — e2e tests (copy to `.env.test.local`)
- `.env.docker` — the `app`/`migrate` Compose services (service hostnames; secrets come from your shell or `.env`)

## Available scripts

| Command                                | Purpose                                                   |
| -------------------------------------- | --------------------------------------------------------- |
| `pnpm run start:dev`                   | Start the app in watch mode                               |
| `pnpm run start:debug`                 | Watch mode with the Node inspector                        |
| `pnpm run build`                       | Compile to `dist/` (also copies i18n and email assets)    |
| `pnpm run start:prod`                  | Run the compiled app                                      |
| `pnpm run typecheck`                   | Type-check `src/` and `test/` (TypeScript 7)              |
| `pnpm run lint` / `lint:fix`           | Biome via Ultracite                                       |
| `pnpm run test`                        | Unit tests                                                |
| `pnpm run test:cov`                    | Unit tests with coverage thresholds                       |
| `pnpm run test:e2e`                    | End-to-end tests (needs Postgres + Redis)                 |
| `pnpm run migration:generate <path>`   | Generate a migration from entity changes                  |
| `pnpm run migration:create <path>`     | Create an empty migration                                 |
| `pnpm run migration:run`               | Apply pending migrations                                  |
| `pnpm run migration:revert`            | Roll back the last migration                              |
| `pnpm run migration:show`              | List migrations and their status                          |
| `pnpm run migration:check`             | Exit non-zero if entities and migrations have drifted     |
| `pnpm run migration:run:prod`          | Apply migrations from `dist/` with plain `node` (no tsx)  |
| `pnpm run seed` / `seed:prod`          | Create the admin user (idempotent) from `src/` or `dist/` |
| `pnpm run docker:up` / `down` / `logs` | Manage the local infrastructure                           |

## Testing

```bash
make check     # lint + typecheck + unit tests, no services needed
make cov       # unit tests with coverage thresholds
make e2e       # needs Postgres + Redis; applies migrations to the test database first
make ci        # everything CI runs, except the Docker jobs
```

E2e tests run against a real database and Redis, serially. They need a git-ignored `.env.test.local` (`make setup` creates it from `.env.test.local.example`). See [Testing](docs/testing.md).

## Deployment

```bash
make docker-build                      # production image
docker compose --profile app up -d     # migrations, then the app (needs real JWT secrets)
```

The image runs plain `node dist/main.js` as an unprivileged user under `tini`, with production dependencies only. Migrations run as a separate step (`node node_modules/typeorm/cli.js -d dist/core/database/data-source.js migration:run`), never at app boot. See [Deployment](docs/deployment.md).

## Code quality & git workflow

- **Biome** (via Ultracite) does linting and formatting; there is no ESLint or Prettier config. Run `make lint` or `make lint-fix`.
- **Commit messages** follow [Conventional Commits](https://www.conventionalcommits.org/), enforced by Commitlint.
- **Branch names** must be `main` or `<type>/<description>` (`feature`, `hotfix`, `bugfix`, `refactor`, `test`, `chore`, `docs`), enforced by the pre-commit hook.
- **Pre-push** runs the type-check and the unit tests.

See [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md).

## License

[MIT licensed](LICENSE).
