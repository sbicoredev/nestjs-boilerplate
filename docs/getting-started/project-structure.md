# Project structure

What lives where, and the rules that keep it tidy. Paths are relative to the repository root.

```text
src/
├── main.ts                   bootstrap: telemetry, create app, configureApp(), listen
├── app.setup.ts              configureApp(): prefix, versioning, CORS, Helmet, docs, shutdown
├── app.module.ts             root module, global pipe, interceptors and filter
├── configs/                  one validated, typed config class per domain
├── common/                   constants, decorators, DTOs, base entity, small utilities
├── core/                     cross-cutting infrastructure, imported once through CoreModule
│   ├── cache/                two-tier cache, CacheService, opt-in HTTP cache
│   ├── database/             TypeORM module and the standalone DataSource for the CLI
│   ├── email/                EmailQueue, EmailProcessor, EmailService, templates
│   ├── filters/              global exception filter (Problem Details)
│   ├── http-context/         request-scoped context (request ID)
│   ├── internationalization/ i18n setup and translation files
│   ├── observability/        OpenTelemetry and Pino logging
│   ├── queue/                BullMQ connection
│   └── ratelimiter/          Redis-backed, fail-open rate limiting
├── database/                 migrations/ and seeds/, run by the CLI and outside Nest's DI
├── generated/                i18n key types, generated; do not edit
└── modules/                  feature modules, where product work happens
    ├── auth/                 register, login, refresh, logout, verify, reset; guards
    ├── users/                user entity, admin-only user management
    ├── health/               /livez, /readyz, /health
    └── todo/                 reference CRUD module: copy this pattern
test/                         e2e tests and helpers
scripts/check-pins.sh         checks that every Node and pnpm pin agrees
Dockerfile                    multi-stage production image
docker-compose.yaml           local infrastructure, plus optional migrate and app services
.github/                      CI, CodeQL, Dependabot, shared setup action
docs/                         this documentation
```

## The dependency rule

`core/` knows nothing about `modules/`. `modules/` depends on `core/`, never the other way round. If you catch yourself importing a feature module into `core/`, the code you are writing belongs in `common/` or in a new `core/` submodule.

## What goes in each folder

| Folder      | Put here                                                                                    | Don't put here                           |
| ----------- | ------------------------------------------------------------------------------------------- | ---------------------------------------- |
| `configs/`  | A `registerAs()` class with `class-validator` decorators for one domain                     | Reading `process.env` anywhere else      |
| `common/`   | Stateless building blocks: decorators, DTOs, `BaseEntity`, pure utilities, shared constants | Providers that need dependency injection |
| `core/`     | Infrastructure every feature relies on: database, cache, queue, logging, errors             | Business rules                           |
| `modules/`  | A feature's controller, service, entities, DTOs and tests                                   | Infrastructure other features share      |
| `database/` | Migrations and seed scripts                                                                 | Nest providers (the CLI runs without DI) |

## Path alias

`~/` maps to `src/`. It is configured in `tsconfig.json` and in both Vitest configs, and `nest build` rewrites it in the output. Use it for imports that cross folders.

## Where to look next

- How a request moves through these layers: [Architecture overview](../architecture/overview.md).
- Adding a feature: [Adding a feature module](../guides/adding-a-feature-module.md).
- Every config file at the repository root: [Configuration files](../reference/configuration-files.md).
