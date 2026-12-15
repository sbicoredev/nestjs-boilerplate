# NestJS Boilerplate

[![CI](https://github.com/sbicoredev/nestjs-boilerplate/actions/workflows/ci.yaml/badge.svg)](https://github.com/sbicoredev/nestjs-boilerplate/actions/workflows/ci.yaml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-26.15.0-brightgreen.svg)](https://nodejs.org)

A NestJS 12 starter for backend services. Authentication, background jobs, caching, rate limiting, logging, tracing, i18n, email and health probes are already wired together, so you can start on features instead of plumbing.

Full documentation is in [`docs/`](docs/README.md): architecture, guides, reference tables, operations and the [decision records](docs/adr/README.md).

## Features

- **Authentication.** Register, login, refresh, logout, email verification and password reset. Short-lived access JWTs, database-backed rotating refresh tokens with reuse detection, scrypt password hashing and `user` and `admin` roles. Every route is private unless marked `@Public()`. See [Authentication](docs/architecture/authentication.md).
- **Background jobs.** BullMQ on Redis. Verification and reset emails are queued and retried with backoff. The worker runs in the API process or as its own deployment. See [Queues](docs/architecture/queues.md).
- **PostgreSQL with TypeORM.** Pooling, TLS, explicit migrations that never run at boot, a CI drift check, an idempotent admin seed, soft deletes and UUIDv7 primary keys.
- **Two-tier caching.** An in-memory LRU plus Redis behind `CacheService`, and an opt-in `@HttpCache()` for whole responses. See [Caching](docs/architecture/caching.md).
- **Rate limiting.** A global `@nestjs/throttler` guard on its own Redis connection, stricter limits on auth routes, and fail-open behaviour when Redis is down.
- **Structured logging.** Pino with request-ID correlation, secret redaction, and a stack trace on every logged 5xx.
- **Tracing and metrics.** OpenTelemetry auto-instrumentation exported over OTLP, with the [Aspire Dashboard](https://aspire.dev/dashboard/standalone/) as the local backend in `docker-compose.yaml`.
- **One error format.** Every error and validation failure is an RFC 9457 Problem Details response.
- **Health probes.** `/livez`, `/readyz` and `/health` at the server root.
- **Validated configuration.** One typed class per domain, checked at boot. Placeholder secrets are rejected in production and staging.
- **Pagination.** `PaginationQueryDto`, `Paginated<T>` and `@ApiPaginatedResponse()`.
- **i18n.** `nestjs-i18n` with generated key types.
- **Email.** Handlebars templates over SMTP (Mailpit locally) or SendGrid's SMTP relay.
- **OpenAPI docs.** Scalar UI at `/docs`, in development only.
- **Security defaults.** A strict Helmet CSP, configurable CORS, an explicit trust-proxy setting, whitelist validation and compression. See [Security](docs/operations/security.md).
- **Graceful shutdown.** Always on. It stops accepting work, drains in-flight requests, closes the queue worker and flushes telemetry.
- **Tooling.** Biome through Ultracite, Husky with lint-staged and commitlint, Vitest and Supertest, a Makefile, GitHub Actions with CodeQL, and Dependabot.
- **Docker.** A multi-stage production `Dockerfile` and a Compose stack with Postgres, Valkey, RedisInsight, Mailpit and the Aspire Dashboard, plus optional `migrate` and `app` services.

## Tech stack

| Concern                       | Choice                                                                                                                          |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Framework                     | [NestJS](https://nestjs.com) 12 on Express                                                                                      |
| Language                      | TypeScript 7 for type-checking, TypeScript 6 for the Nest CLI build ([ADR 5](docs/adr/0005-typescript-7-and-6-side-by-side.md)) |
| Runtime and package manager   | Node.js 26.15.0, [pnpm](https://pnpm.io) 12.29.0                                                                                |
| Database                      | PostgreSQL 18 with TypeORM                                                                                                      |
| Auth                          | `@nestjs/jwt`, scrypt from `node:crypto`                                                                                        |
| Queue                         | BullMQ with `@nestjs/bullmq`                                                                                                    |
| Cache                         | `cache-manager`, `cacheable` and `@keyv/redis`                                                                                  |
| Rate limiting                 | `@nestjs/throttler` with `@nestjs-redis/throttler-storage`                                                                      |
| Redis (local)                 | Valkey                                                                                                                          |
| Logging                       | `nestjs-pino`                                                                                                                   |
| Tracing and metrics           | OpenTelemetry SDK with OTLP export                                                                                              |
| Observability backend (local) | Aspire Dashboard (`mcr.microsoft.com/aspire/dashboard`)                                                                         |
| i18n                          | `nestjs-i18n`                                                                                                                   |
| Email                         | `@nestjs-modules/mailer` with Handlebars                                                                                        |
| API docs                      | `@nestjs/swagger` with Scalar                                                                                                   |
| Validation                    | `class-validator` and `class-transformer`                                                                                       |
| Health checks                 | `@nestjs/terminus`                                                                                                              |
| Testing                       | Vitest and Supertest                                                                                                            |
| Lint and format               | [Biome](https://biomejs.dev) through [Ultracite](https://ultracite.dev)                                                         |
| Git hooks                     | Husky, Commitlint (Conventional Commits), lint-staged                                                                           |

## Quick start

You need Node.js 26.15.0, pnpm 12.29.0 and Docker. `make` is optional.

```bash
git clone https://github.com/sbicoredev/nestjs-boilerplate.git
cd nestjs-boilerplate

make setup          # check toolchain, install deps, create .env and .env.test.local
make docker-up      # Postgres, Valkey, RedisInsight, Mailpit, Aspire Dashboard
make migration-run  # create the schema (the app never migrates at boot)
make seed           # optional: create the admin user from SEED_ADMIN_*
make dev            # watch mode
```

Without `make`, run `pnpm install`, `cp .env.example .env`, `pnpm run docker:up`, `pnpm run migration:run`, `pnpm run seed` and `pnpm run start:dev`. `make help` lists every target.

The app listens on `APP_PORT` (default `3000`) under `APP_ROUTE_PREFIX` (default `/api`). Once it's running:

| What              | Where                                                                  |
| ----------------- | ---------------------------------------------------------------------- |
| API docs (Scalar) | <http://localhost:3000/docs> (development only)                        |
| Probes            | <http://localhost:3000/livez>, `/readyz`, `/health` (not under `/api`) |
| Mailpit           | <http://localhost:8025>                                                |
| RedisInsight      | <http://localhost:5540>                                                |
| Aspire Dashboard  | <http://localhost:18888> (traces, logs, metrics)                       |

Try it: `POST /api/auth/register`, open the verification email in Mailpit, `POST /api/auth/login`, then call `/api/todos` with the access token. More in [Installation](docs/getting-started/installation.md).

## Project structure

```text
src/
├── main.ts           bootstrap
├── app.setup.ts      configureApp(): prefix, versioning, CORS, Helmet, docs, shutdown
├── app.module.ts     root module, global pipe, interceptors and filter
├── configs/          one validated config class per domain
├── common/           constants, decorators, DTOs, base entity, utilities
├── core/             cross-cutting infrastructure (cache, database, email, queue, ...)
├── database/         migrations and seeds
└── modules/          feature modules: auth, users, health, todo
test/                 e2e tests and helpers
docs/                 documentation
```

See [Project structure](docs/getting-started/project-structure.md) for the full tree.

## Configuration

Every variable is validated at startup. [`.env.example`](.env.example) lists them with comments, and [Environment variables](docs/reference/environment-variables.md) documents each one. Real environment variables always win over the env file.

| File                      | Used for                                       |
| ------------------------- | ---------------------------------------------- |
| `.env.example`            | Local development. Copy it to `.env`           |
| `.env.test.local.example` | End-to-end tests. Copy it to `.env.test.local` |
| `.env.docker`             | The `app` and `migrate` Compose services       |

## Scripts

| Command                                | Purpose                                      |
| -------------------------------------- | -------------------------------------------- |
| `pnpm run start:dev`                   | Start in watch mode                          |
| `pnpm run build`                       | Compile to `dist/`                           |
| `pnpm run start:prod`                  | Run the compiled app                         |
| `pnpm run typecheck`                   | Type-check `src/` and `test/`                |
| `pnpm run lint` and `lint:fix`         | Biome through Ultracite                      |
| `pnpm run test`                        | Unit tests                                   |
| `pnpm run test:cov`                    | Unit tests with coverage thresholds          |
| `pnpm run test:e2e`                    | End-to-end tests (need Postgres and Redis)   |
| `pnpm run migration:generate <path>`   | Generate a migration from entity changes     |
| `pnpm run migration:run`               | Apply pending migrations                     |
| `pnpm run migration:revert`            | Roll back the last migration                 |
| `pnpm run migration:check`             | Fail if entities and migrations have drifted |
| `pnpm run seed`                        | Create the admin user (idempotent)           |
| `pnpm run docker:up` and `docker:down` | Start and stop the local infrastructure      |

The full list is in [Scripts](docs/reference/scripts.md) and [Makefile](docs/reference/makefile.md).

## Testing

```bash
make check     # lint, typecheck and unit tests; needs no services
make cov       # unit tests with coverage thresholds
make e2e       # needs Postgres and Redis; migrates the test database first
make ci        # everything CI runs, except the Docker jobs
```

E2E tests run serially against a real database and Redis, and need a git-ignored `.env.test.local`. See [Testing](docs/guides/testing.md).

## Deployment

```bash
make docker-build                      # production image
docker compose --profile app up -d     # migrations, then the app (needs real JWT secrets)
```

The image runs `node dist/main.js` as an unprivileged user under `tini`, with production dependencies only. Migrations run as a separate step and never at app boot. See [Deployment](docs/operations/deployment.md) and [Docker](docs/operations/docker.md).

## Contributing

- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/), enforced by Commitlint.
- Branch names are `main` or `<type>/<description>`, enforced by the pre-commit hook.
- Biome handles linting and formatting. There is no ESLint or Prettier config.

See [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE)
