# Architecture overview

A NestJS 12 API on Express. PostgreSQL holds the data through TypeORM, Redis (Valkey locally) backs the cache, the rate limiter and the job queue, and every error leaves the app in one JSON shape.

## Layers

```mermaid
flowchart TD
    client([Client])
    mw["Middleware<br/>Helmet, compression, request ID, HTTP logger"]
    guards["Guards<br/>rate limit, JWT, roles"]
    inter["Interceptors<br/>HTTP cache, serializer"]
    pipe["ValidationPipe"]
    ctrl["Controller"]
    svc["Service"]
    repo["Repository (TypeORM)"]
    db[(PostgreSQL)]
    redis[(Redis)]

    client --> mw --> guards --> inter --> pipe --> ctrl --> svc --> repo --> db
    guards -. "rate-limit counters" .-> redis
    inter -. "cached responses" .-> redis
    svc -. "CacheService, EmailQueue" .-> redis
```

| Layer     | Location                          | Responsibility                                                                |
| --------- | --------------------------------- | ----------------------------------------------------------------------------- |
| Bootstrap | `src/main.ts`, `src/app.setup.ts` | Start telemetry, build the app, apply prefix, CORS, Helmet and shutdown hooks |
| Core      | `src/core/`                       | Infrastructure shared by every feature, registered once in `CoreModule`       |
| Modules   | `src/modules/`                    | Features: controller, service, entities, DTOs                                 |
| Common    | `src/common/`                     | Decorators, DTOs, `BaseEntity` and utilities with no wiring of their own      |
| Config    | `src/configs/`                    | One validated class per domain. See [Configuration](configuration.md)         |

`core/` never imports from `modules/`. See [Project structure](../getting-started/project-structure.md#the-dependency-rule).

## Modules

`CoreModule` is imported before `AuthModule`. That order decides which global guard runs first, so it matters.

```mermaid
flowchart TD
    app[AppModule] --> core[CoreModule]
    app --> health[HealthModule]
    app --> users[UsersModule]
    app --> auth["AuthModule<br/>JwtAuthGuard, RolesGuard"]
    app --> todo[TodoModule]

    core --> shutdown[GracefulShutdownModule]
    core --> config["ConfigModule<br/>global, validated"]
    core --> i18n[InternationalizationModule]
    core --> db[DatabaseModule]
    core --> cache["CacheModule<br/>global, fail-open"]
    core --> rl["RatelimiterModule<br/>FailOpenThrottlerGuard"]
    core --> queue["QueueModule<br/>global"]
    core --> ctx["HttpContextModule<br/>request ID via CLS"]
    core --> obs["ObservabilityModule<br/>Pino"]
    core --> email["EmailModule<br/>EmailQueue, optional worker"]
```

Two ordering rules to keep:

- `ObservabilityModule` comes after `HttpContextModule`, so the request ID exists before the HTTP logger runs.
- `RatelimiterModule` (inside `CoreModule`) registers its guard before `AuthModule` registers the JWT guard. Unauthenticated floods are therefore throttled before any token is verified. `test/rate-limit.e2e-spec.ts` guards this.

The four feature modules:

- **`auth`**: register, login, refresh, logout, email verification and password reset, plus the global `JwtAuthGuard` and `RolesGuard`. See [Authentication](authentication.md).
- **`users`**: the user entity and the admin-only user endpoints.
- **`health`**: `/livez`, `/readyz` and `/health` at the server root. See [Observability](../operations/observability.md#health-checks).
- **`todo`**: the reference CRUD module. It is owner-scoped, paginated, soft-deleted and caches its detail view. Copy its shape; don't extend it. See [Adding a feature module](../guides/adding-a-feature-module.md).

## Request lifecycle

A typical request, `POST /api/todos`:

```mermaid
sequenceDiagram
    participant C as Client
    participant M as Middleware
    participant G as Guards
    participant I as Interceptors
    participant P as ValidationPipe
    participant H as Controller and service
    participant F as GlobalExceptionFilter

    C->>M: HTTP request
    Note over M: Helmet headers, compression<br/>request ID (CLS), Pino request log
    M->>G: continue
    Note over G: 1. FailOpenThrottlerGuard: 429 over the limit<br/>2. JwtAuthGuard: 401 without a token, unless @Public<br/>3. RolesGuard: 403 unless @Roles matches
    G->>I: continue
    Note over I: HttpCacheInterceptor, only for @HttpCache routes
    I->>P: continue
    Note over P: validate and transform body, query, params<br/>422 on failure
    P->>H: run the handler
    H-->>I: result
    Note over I: ClassSerializerInterceptor applies @Exclude and @Expose
    I-->>C: response
    H--xF: thrown error
    F-->>C: application/problem+json, 5xx logged with stack
```

Notes on the steps above:

1. The request ID is the incoming `x-request-id` if it is a valid UUID, otherwise a freshly generated UUIDv7.
2. `ValidationPipe` is global, with `whitelist`, `forbidNonWhitelisted` and `transform` on. Failures are **422**, not Nest's default 400. See [Error handling](error-handling.md).
3. `HttpCacheInterceptor` is registered right before `ClassSerializerInterceptor` in `AppModule`, which makes it the outer one. It stores the already-serialised body, so `@Exclude()` fields can't leak from a cache hit. Don't reorder them. See [ADR 9](../adr/0009-opt-in-http-cache.md).
4. The response log level follows the status: 5xx is `error`, 4xx is `warn`, anything else is `info`.
5. Probe routes (`/livez`, `/readyz`, `/health`) are `@Public()` and `@SkipThrottle()`, and are left out of request logging.

## Principles

- **Fail at boot, not at first use.** Every config domain is validated before the app serves traffic. See [ADR 1](../adr/0001-typed-validated-config-per-domain.md).
- **Migrations, never `synchronize`.** Schema changes are reviewed and applied as their own deploy step. See [ADR 3](../adr/0003-explicit-migrations-not-boot-time-sync.md).
- **Redis is an optimisation, not a dependency.** The cache, rate limiter and queue degrade instead of returning 500s. See [ADR 7](../adr/0007-fail-open-redis-dependencies.md).
- **Private by default.** A route needs a valid token unless it is marked `@Public()`.
- **Liveness is not readiness.** A database outage should take an instance out of rotation, not restart it. See [ADR 4](../adr/0004-separate-liveness-and-readiness-probes.md).
- **One error shape.** Validation failures, health failures and unexpected exceptions all use RFC 9457 Problem Details.
