# Testing

Unit tests run with Vitest and SWC and need no services. End-to-end tests boot the real app against real Postgres and Redis.

## Unit tests

```bash
make test          # pnpm run test      (run once)
make test-watch    # pnpm run test:watch
make cov           # pnpm run test:cov  (coverage with thresholds)
```

Every file matching `*.spec.ts` under `src/` is a unit test. Configuration is in `vitest.config.ts`. Config specs call `validatedConfig()` with in-memory env objects, and other specs mock their dependencies, so nothing external is needed.

Convention: every non-trivial file gets a `.spec.ts` next to it. That covers decorators, utilities, config classes, filters, guards, services and controllers.

### Coverage

`make cov` fails when coverage drops below the thresholds in `vitest.config.ts`:

| Metric               | Threshold |
| -------------------- | --------- |
| lines and statements | 85 %      |
| functions            | 80 %      |
| branches             | 70 %      |

Some files are excluded on purpose: modules, entities, controllers, DTOs, types, `main.ts`, `src/database/**`, `core/database/data-source.ts`, the OpenTelemetry bootstrap and the OpenAPI setup. Migrations and seeds are proven by applying them (`migration:run`, `migration:check`, `make seed`), not by unit tests. Raise the thresholds as coverage grows, but don't chase 100 % on wiring code.

## End-to-end tests

```bash
make e2e           # applies migrations to the test database, then pnpm run test:e2e
```

E2E tests boot the real `AppModule` against **real Postgres and Redis**. There is no in-memory substitute. Files run one after another (`fileParallelism: false` in `vitest.config.e2e.ts`) because they share one database and one Redis.

### Setup

```bash
cp .env.test.local.example .env.test.local      # make setup does this
make docker-up                                   # or any Postgres and Redis at the addresses in the file
```

Under `NODE_ENV=test` the app reads `.env.test.local` instead of `.env`. The example file:

- points at `127.0.0.1:5432/nestjs-boilerplate-test` and Redis on `127.0.0.1:6379`,
- sets `RATE_LIMIT_ENABLED=false`, `OTEL_SDK_DISABLED=true` and `QUEUE_WORKER_ENABLED=false`,
- uses two different test JWT secrets and `QUEUE_DB=3`.

Create the `nestjs-boilerplate-test` database first. CI's Postgres service creates it. Real environment variables, if set, override the file.

### Helpers

They live in `test/utils/`.

- **`createTestApp()`** (`bootstrap-app.ts`) compiles `AppModule` and calls the same `configureApp()` as `main.ts`, so tests see the production HTTP surface: prefix, versioning, CORS, Helmet and filters. It replaces `EmailQueue` with a capturing `FakeEmailQueue` unless told not to, and accepts a hook to override other providers.
- **`FakeEmailQueue`** records messages so a test can read the action URL and token from the "email". Get it with `getEmailQueue(app)`.
- **`auth-helpers.ts`** has `registerUser`, `loginUser`, `registerAndLogin`, `createAdmin` (inserts an admin straight into the database), `authed(app, token)`, `uniqueEmail()` and `purgeTestUsers()`.

### What is covered

| File                                  | Covers                                                                                                                                           |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `auth.e2e-spec.ts`                    | register, verify, login, bad tokens, refresh rotation, reuse detection, concurrent refresh, logout, forgot and reset, roles, soft-deleted users  |
| `users.e2e-spec.ts`                   | admin-only access, list, paginate and sort, get, soft delete                                                                                     |
| `todo.e2e-spec.ts`                    | CRUD, per-user isolation, pagination, detail cache, `PATCH {}` as a 200 no-op                                                                    |
| `health.e2e-spec.ts`                  | probes at the root, 503 Problem Details with `checks` when the database is down (the `TypeOrmHealthIndicator` is overridden to reject), recovery |
| `rate-limit.e2e-spec.ts`              | 429 with `Retry-After`, per-client counting, throttler before JWT, strict auth routes, probes never throttled                                    |
| `http-cache.e2e-spec.ts`              | opt-in caching, per-user keys, serializer order                                                                                                  |
| `cache.e2e-spec.ts`                   | `CacheService` against the real stores                                                                                                           |
| `queue.e2e-spec.ts`                   | real BullMQ producer and worker with `MailerService` faked: delivery and retry                                                                   |
| `cors.e2e-spec.ts`, `app.e2e-spec.ts` | CORS, request ID, 404 shape, default-deny auth, security headers, docs not mounted                                                               |

The rate-limit suite turns the limiter on for itself and gives every test its own fake client IP through `X-Forwarded-For`, so counters never collide.

## Lint, format and type-check

```bash
make lint       # pnpm run lint       (ultracite check, Biome)
make lint-fix   # pnpm run lint:fix
make typecheck  # pnpm run typecheck  (tsc 7 over src/ and test/)
```

Git hooks run these for you. See [Development workflow](../contributing/development-workflow.md#git-hooks).

## Writing a good test here

- **Config:** copy `src/configs/database.config.spec.ts`. It checks defaults, required versus optional, coercion and ranges.
- **Services:** mock the repository and assert behaviour. See `todo.service.spec.ts`.
- **HTTP behaviour** (status codes, guards, headers, ordering) belongs in an e2e test. Unit tests can't see global guards and interceptors.
- **Entities:** every column needs an explicit `type`, because SWC doesn't emit decorator metadata.
- **If you add a required env var,** add it to `.env.test.local.example`, `.env.example` and, if the container needs it, `.env.docker`.

CI runs all of this. See [CI/CD](../operations/ci-cd.md).
