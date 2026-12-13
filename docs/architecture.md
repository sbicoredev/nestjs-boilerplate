# Architecture

## Layering

```text
src/
├── main.ts           # bootstrap: telemetry, create app, configureApp(), listen
├── app.setup.ts      # configureApp(): prefix, versioning, CORS, Helmet, docs, shutdown
├── app.module.ts     # root module + global pipe, interceptors, filter
├── configs/          # one validated, typed config class per domain
├── common/           # shared constants, decorators, DTOs, utils, global types
├── core/              # cross-cutting infrastructure, imported once via CoreModule
└── modules/           # feature modules — this is where product work happens
```

The rule of thumb: **`core/` knows nothing about `modules/`; `modules/`
depends on `core/`, never the other way round.** If you find yourself
importing something from a feature module into `core/`, that's a sign the
thing you're building belongs in `common/` or its own `core/` submodule
instead.

### `core/` — cross-cutting infrastructure

Everything here is registered once, in `CoreModule`, and (mostly) marked
`@Global()` so feature modules never need to import it directly:

| Submodule               | Responsibility                                                                                 |
| ----------------------- | ---------------------------------------------------------------------------------------------- |
| `database/`             | The app's actual TypeORM connection (`DatabaseModule`) and the CLI `data-source.ts`            |
| `cache/`                | Two-tier (memory + Redis) fail-open cache, `CacheService`, opt-in HTTP cache interceptor       |
| `ratelimiter/`          | Redis-backed, fail-open request throttling                                                     |
| `queue/`                | BullMQ connection (`QueueModule`)                                                              |
| `http-context/`         | Per-request context (request ID) via `nestjs-cls`                                              |
| `internationalization/` | `nestjs-i18n` setup                                                                            |
| `observability/`        | Pino logging + OpenTelemetry                                                                   |
| `email/`                | `EmailQueue` (producer), `EmailProcessor` (worker), `EmailService`, Handlebars templates       |
| `filters/`              | Global exception handling (not itself a module — providers registered directly in `AppModule`) |

Probes and `configureApp()` live outside this table: see [Deployment](./deployment.md).
The per-topic docs describe each subsystem.

### `modules/` — feature/product code

This is where your application's actual domain logic lives. Four modules ship:

- **`auth/`**: register, login, refresh, logout, email verification, password reset, and the
  global `JwtAuthGuard` / `RolesGuard` ([Authentication](./authentication.md)).
- **`users/`**: the user entity and the admin-only user endpoints.
- **`health/`**: `/livez`, `/readyz`, `/health` at the server root
  ([Deployment](./deployment.md#health-checks)).
- **`todo/`**: the reference CRUD module (owner-scoped, paginated, soft delete, cached
  detail view). Copy its pattern, do not extend it ([Adding a Feature
Module](./adding-a-feature-module.md)).

### `common/`

Shared, stateless building blocks with no DI wiring of their own:
constants (`config.ts` tokens, `mappings.ts` enums-as-objects,
`security.ts` Helmet options), decorators (`@Public()`, `@Roles()`, `@CurrentUser()`,
`@HttpCache()`, `@AsBoolean()`, `@IsCorsOrigin()`), the pagination and `ProblemDetails`
DTOs, `BaseEntity`, and small pure utilities (`load-env.ts`, `validate-config.ts`,
`uuidv7.ts`).

## Module graph

```text
AppModule
├── CoreModule
│   ├── GracefulShutdownModule   (flushes telemetry in its cleanup hook)
│   ├── ConfigModule             (global, validated per-domain config)
│   ├── InternationalizationModule
│   ├── DatabaseModule           (TypeORM)
│   ├── CacheModule              (global: memory + Redis, fail-open)
│   ├── RatelimiterModule        (APP_GUARD: FailOpenThrottlerGuard)
│   ├── QueueModule              (global: BullMQ connection)
│   ├── HttpContextModule.forRoot()  (global: request id via CLS)
│   ├── ObservabilityModule      (Pino logger)
│   └── EmailModule              (EmailQueue, optional EmailWorkerModule)
├── HealthModule
├── UsersModule
├── AuthModule                   (APP_GUARDs: JwtAuthGuard, then RolesGuard)
└── TodoModule
```

`ObservabilityModule` is imported _after_ `HttpContextModule` so the request id exists
before the HTTP logger runs. `CoreModule` is imported before `AuthModule`, which is why the
throttler guard runs before the JWT guard.

## Request lifecycle

For a typical request (e.g. `POST /api/todos`):

1. **Helmet** applies the strict API security headers; **compression** is negotiated.
2. **CLS middleware** assigns or reads the request id (`x-request-id` if it is a UUID,
   otherwise a generated UUIDv7).
3. **Pino HTTP middleware** logs the request with that id.
4. **Guards**, in order: `FailOpenThrottlerGuard` (rate limit), `JwtAuthGuard` (401 without
   a valid access token unless `@Public()`), `RolesGuard` (403 unless the role matches
   `@Roles()`).
5. **Interceptors**: `HttpCacheInterceptor` (outer; acts only on routes with
   `@HttpCache()`), then `ClassSerializerInterceptor` (applies `@Exclude()`/`@Expose()`).
6. **Global `ValidationPipe`** validates and transforms the body, query and params;
   failures are 422 (not Nest's default 400), see [Error Handling](./error-handling.md).
7. **Controller, service, repository**: your code runs.
8. On error, **`GlobalExceptionFilter`** builds the RFC 9457 Problem Details response
   (`application/problem+json`) and logs 5xx with their stack.
9. The response is logged at a status-derived level (5xx `error`, 4xx `warn`, else `info`).

Probes (`/livez`, `/readyz`, `/health`) are `@Public()` and `@SkipThrottle()` and skip
request logging.

## Design principles this boilerplate follows

- **Fail fast at boot, not at first use.** Every config domain is
  validated with `class-validator` before the app starts serving traffic
  (see [Configuration](./configuration.md)).
- **Migrations, not `synchronize`, outside local dev.** Schema changes are
  reviewable and applied explicitly, never as a side effect of app
  startup or of multiple replicas racing each other (see
  [Database & Migrations](./database.md)).
- **Optional dependencies fail open.** Redis serves the cache, the rate limiter and the
  queue; none of them may turn an outage into 500s
  ([ADR-0007](./adr/0007-fail-open-redis-dependencies.md)).
- **Private by default.** Routes need a valid token unless marked `@Public()`.
- **Liveness ≠ readiness.** A downed dependency should pull a pod out of
  load-balancer rotation (readiness), not restart it (liveness) — see
  `HealthController` and [Deployment](./deployment.md).
- **One consistent error shape.** Every error response — validation
  failure, health-check failure, or unhandled exception — is the same
  RFC 9457 `ProblemDetails` envelope (`application/problem+json`), built
  once and layered on where needed (see
  [Error Handling](./error-handling.md)).
