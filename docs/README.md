# Documentation

Documentation for the NestJS boilerplate: a production-minded API starter with JWT authentication, TypeORM on PostgreSQL, a BullMQ job queue, a Redis-backed cache and rate limiter, structured logging and OpenTelemetry.

All pages are plain Markdown, so they render on GitHub and in any editor. Diagrams use Mermaid, which GitHub renders. Paths such as `src/app.setup.ts` are relative to the repository root.

## Where to start

| You are...                                | Start here                                                                                                                                         |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| New and want it running in five minutes   | [Installation](getting-started/installation.md)                                                                                                    |
| Building a product on top of the template | [Project structure](getting-started/project-structure.md), then [Adding a feature module](guides/adding-a-feature-module.md)                       |
| Deploying it                              | [Deployment](operations/deployment.md), [Docker](operations/docker.md) and the [production checklist](operations/security.md#production-checklist) |
| Sending a pull request                    | [Development workflow](contributing/development-workflow.md)                                                                                       |
| Looking up a variable, script or route    | [Reference](#reference)                                                                                                                            |
| Debugging something                       | [Troubleshooting](guides/troubleshooting.md)                                                                                                       |

## Getting started

- [Installation](getting-started/installation.md): prerequisites, quick start, the first request.
- [Project structure](getting-started/project-structure.md): what lives where and the rules that keep it tidy.

## Architecture and concepts

- [Overview](architecture/overview.md): the layers, the module graph and the request lifecycle.
- [Configuration](architecture/configuration.md): the typed config layer and how to add a setting.
- [Authentication](architecture/authentication.md): tokens, rotation, guards, roles and trade-offs.
- [Data layer](architecture/data-layer.md): TypeORM, the two setups and conventions.
- [Caching](architecture/caching.md): the two-tier cache, `CacheService` and `@HttpCache()`.
- [Rate limiting](architecture/rate-limiting.md): the guard, fail-open behaviour and client IPs.
- [Queues](architecture/queues.md): BullMQ, retries and running the worker.
- [Error handling](architecture/error-handling.md): the Problem Details shape and error codes.

## Guides

- [Adding a feature module](guides/adding-a-feature-module.md): the `todo` module as a template.
- [Database and migrations](guides/database-and-migrations.md): changing the schema and seeding.
- [Email](guides/email.md): sending, templates and providers.
- [Internationalization](guides/internationalization.md): locales and translation keys.
- [API documentation](guides/api-documentation.md): OpenAPI and Scalar.
- [Testing](guides/testing.md): unit and end-to-end tests.
- [Troubleshooting](guides/troubleshooting.md): common errors and fixes.

## Reference

- [Environment variables](reference/environment-variables.md)
- [Scripts](reference/scripts.md)
- [Makefile](reference/makefile.md)
- [Routes and endpoints](reference/routes.md)
- [Database schema](reference/database-schema.md)
- [Configuration files](reference/configuration-files.md)

## Operations

- [Deployment](operations/deployment.md): environment, migrations, probes and shutdown.
- [Docker](operations/docker.md): the image and the Compose stack.
- [CI/CD](operations/ci-cd.md): the pipeline.
- [Security](operations/security.md): built-in controls and the production checklist.
- [Observability](operations/observability.md): logging, tracing, metrics and health checks.
- [Observability audit](operations/observability-audit.md): findings and fixes from the production-readiness review.

## Contributing

- [Development workflow](contributing/development-workflow.md): branches, hooks, commits and pull requests.
- [Code conventions](contributing/code-conventions.md): the rules the codebase follows and why.
- [Writing docs](contributing/writing-docs.md): how to keep this folder accurate.

## Architecture decision records

Decisions that are hard to reverse are recorded in [`adr/`](adr/README.md), one file per decision.

| ADR                                                                  | Decision                                            |
| -------------------------------------------------------------------- | --------------------------------------------------- |
| [1](adr/0001-typed-validated-config-per-domain.md)                   | Typed, validated, per-domain configuration          |
| [2](adr/0002-two-tier-cache.md)                                      | Two-tier cache (memory and Redis)                   |
| [3](adr/0003-opentelemetry-first-observability-contract.md)          | One observability contract: ids, OTel, metrics port |
| [4](adr/0004-separate-liveness-and-readiness-probes.md)              | Separate liveness, readiness and health endpoints   |
| [5](adr/0005-typescript-7-and-6-side-by-side.md)                     | TypeScript 7 for type-checking, 6 for the Nest CLI  |
| [6](adr/0006-stateless-access-tokens-and-database-refresh-tokens.md) | Stateless access tokens, database refresh tokens    |
| [7](adr/0007-fail-open-redis-dependencies.md)                        | Redis-backed helpers fail open                      |
| [8](adr/0008-bullmq-email-queue.md)                                  | Email through a BullMQ queue                        |
| [9](adr/0009-opt-in-http-cache.md)                                   | HTTP response caching is opt-in                     |
| [10](adr/0010-aspire-dashboard-locally-collector-in-production.md)   | Aspire Dashboard locally, Collector in production   |

## Related files in the repository root

- [`README.md`](../README.md): short overview and quick start.
- [`CONTRIBUTING.md`](../CONTRIBUTING.md): contributor summary.
- [`SECURITY.md`](../SECURITY.md): how to report a vulnerability.
- [`CODE_OF_CONDUCT.md`](../CODE_OF_CONDUCT.md): community standards.
