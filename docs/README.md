# Documentation

Reference documentation for this boilerplate, organized by concern. Start
with **Getting Started**, then read **Architecture** for the mental model
before diving into any one subsystem.

| #   | Doc                                                     | What it covers                                                  |
| --- | ------------------------------------------------------- | --------------------------------------------------------------- |
| 1   | [Getting Started](./getting-started.md)                 | Prerequisites, local setup, running the app                     |
| 2   | [Architecture](./architecture.md)                       | Layering (`core` vs `modules`), module graph, request lifecycle |
| 3   | [Configuration](./configuration.md)                     | The typed config layer, env files, adding a new env var         |
| 4   | [Database & Migrations](./database.md)                  | TypeORM setup, migrations, drift check, seeding                 |
| 5   | [Authentication](./authentication.md)                   | JWT access + rotating refresh tokens, roles, trade-offs         |
| 6   | [Queues](./queues.md)                                   | BullMQ email queue, retries, running the worker                 |
| 7   | [Caching](./caching.md)                                 | Two-tier fail-open cache, `CacheService`, opt-in `@HttpCache()` |
| 8   | [Rate Limiting](./rate-limiting.md)                     | Redis-backed, fail-open throttling                              |
| 9   | [Observability](./observability.md)                     | Logging, request correlation, tracing/metrics                   |
| 10  | [Internationalization](./internationalization.md)       | `nestjs-i18n`, adding translations                              |
| 11  | [Email](./email.md)                                     | `EmailQueue`, `EmailService`, templates, providers              |
| 12  | [Error Handling](./error-handling.md)                   | The RFC 9457 Problem Details shape, error codes                 |
| 13  | [API Documentation](./api-documentation.md)             | OpenAPI/Scalar setup                                            |
| 14  | [Testing](./testing.md)                                 | Unit vs e2e, coverage, CI                                       |
| 15  | [Deployment](./deployment.md)                           | Docker image, Compose, migrations, probes, shutdown, pins       |
| 16  | [Adding a Feature Module](./adding-a-feature-module.md) | Step-by-step, using `todo` as the template                      |
| 17  | [Troubleshooting](./troubleshooting.md)                 | Common errors and their fixes                                   |

See also, at the repo root:

- [`README.md`](../README.md) — project overview, feature list, quick start
- [`SECURITY.md`](../SECURITY.md) — security defaults and reporting
- [`CONTRIBUTING.md`](../CONTRIBUTING.md) — contribution workflow, commit/branch conventions
- [`CODE_OF_CONDUCT.md`](../CODE_OF_CONDUCT.md) — community standards

## Architecture Decision Records

Significant, hard-to-reverse decisions are recorded under [`adr/`](./adr/),
one file per decision, using the format in
[`adr/0000-template.md`](./adr/0000-template.md). Add a new ADR when you
make a decision future contributors will otherwise re-litigate — don't
retroactively write one for everything that already exists.

| ADR                                                                       | Decision                                           |
| ------------------------------------------------------------------------- | -------------------------------------------------- |
| [0001](./adr/0001-typed-validated-config-per-domain.md)                   | Typed, validated, per-domain configuration         |
| [0002](./adr/0002-two-tier-cache.md)                                      | Two-tier cache (memory + Redis)                    |
| [0003](./adr/0003-explicit-migrations-not-boot-time-sync.md)              | Explicit migrations, never at boot                 |
| [0004](./adr/0004-separate-liveness-and-readiness-probes.md)              | Separate liveness, readiness and health            |
| [0005](./adr/0005-typescript-7-and-6-side-by-side.md)                     | TypeScript 7 for type-checking, 6 for the Nest CLI |
| [0006](./adr/0006-stateless-access-tokens-and-database-refresh-tokens.md) | Stateless access tokens, database refresh tokens   |
| [0007](./adr/0007-fail-open-redis-dependencies.md)                        | Redis-backed helpers fail open                     |
| [0008](./adr/0008-bullmq-email-queue.md)                                  | Email through a BullMQ queue                       |
| [0009](./adr/0009-opt-in-http-cache.md)                                   | HTTP response caching is opt-in                    |
