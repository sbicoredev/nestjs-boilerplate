# Testing

## Unit tests

```bash
make test          # pnpm run test      (run once)
make test-watch    # pnpm run test:watch
make cov           # pnpm run test:cov  (coverage + thresholds)
```

Everything matching `*.spec.ts` under `src/` (config in `vitest.config.ts`, compiled with
SWC). No external services needed: config specs call `validatedConfig()` with in-memory env
objects, and unit specs mock their dependencies.

**Convention**: every non-trivial file gets a co-located `.spec.ts` (decorators, utils,
config classes, filters, guards, services, controllers).

### Coverage

`make cov` fails when coverage drops below the thresholds in `vitest.config.ts`: lines and
statements 85 %, functions 80 %, branches 70 %. Excluded on purpose: modules, entities,
controllers, DTOs, types, `main.ts`, `src/database/**` (migrations and seeds are proven by
applying them, `migration:check` and `make seed`, not by unit tests),
`core/database/data-source.ts`, the OpenTelemetry bootstrap and the OpenAPI setup. Raise the
thresholds as coverage grows; do not chase 100 % on wiring code.

## E2E tests

```bash
make e2e           # applies migrations to the test database, then pnpm run test:e2e
```

E2E tests boot the real `AppModule` against **real Postgres and Redis**; there is no
in-memory substitute. Test files run one after another (`fileParallelism: false` in
`vitest.config.e2e.ts`) because they share one database and one Redis.

### Setup

```bash
cp .env.test.local.example .env.test.local      # make setup does this
make docker-up                                   # or any Postgres + Redis on the addresses in the file
```

Under `NODE_ENV=test` the app reads `.env.test.local` instead of `.env`. The example points
at `127.0.0.1:5432/nestjs-boilerplate-test` and Redis on `127.0.0.1:6379`, sets
`RATE_LIMIT_ENABLED=false`, `OTEL_SDK_DISABLED=true`, `QUEUE_WORKER_ENABLED=false`, two
different test JWT secrets and `QUEUE_DB=3`. Create the `nestjs-boilerplate-test`
database first (CI's Postgres service creates it). Real environment variables, if set,
override the file.

### Helpers (`test/utils/`)

- `createTestApp()` (`bootstrap-app.ts`): compiles `AppModule` and calls the same
  `configureApp()` as `main.ts` (`src/app.setup.ts`), so tests see the production HTTP
  surface (prefix, versioning, CORS, Helmet, filters). It replaces `EmailQueue` with a
  capturing `FakeEmailQueue` unless told not to; an optional hook can override other
  providers.
- `FakeEmailQueue`: records messages so a test can read the action URL and token from the
  "email"; reach it with `getEmailQueue(app)`.
- `auth-helpers.ts`: `registerUser`, `loginUser`, `registerAndLogin`, `createAdmin` (inserts
  an admin directly in the database), `authed(app, token)`, `uniqueEmail()`, and
  `purgeTestUsers()`.

### What is covered

| File                                  | Covers                                                                                                                                           |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `auth.e2e-spec.ts`                    | register, verify, login, bad tokens, refresh rotation, reuse detection, concurrent refresh, logout, forgot/reset, roles, soft-deleted users      |
| `users.e2e-spec.ts`                   | admin-only access, list/paginate/sort, get, soft delete                                                                                          |
| `todo.e2e-spec.ts`                    | CRUD, per-user isolation, pagination, detail cache, `PATCH {}` is a 200 no-op                                                                    |
| `health.e2e-spec.ts`                  | probes at the root, 503 Problem Details with `checks` when the database is down (the `TypeOrmHealthIndicator` is overridden to reject), recovery |
| `rate-limit.e2e-spec.ts`              | 429 with `Retry-After`, per-client counting, throttler-before-JWT order, strict auth routes, probes never throttled                              |
| `http-cache.e2e-spec.ts`              | opt-in caching, per-user keys, serializer order                                                                                                  |
| `cache.e2e-spec.ts`                   | `CacheService` against the real stores                                                                                                           |
| `queue.e2e-spec.ts`                   | real BullMQ producer and worker with `MailerService` faked: delivery and retry                                                                   |
| `cors.e2e-spec.ts`, `app.e2e-spec.ts` | CORS, request id, 404 shape, default-deny auth, security headers, docs not mounted                                                               |

The rate-limit suite turns the limiter on for itself and gives every test its own fake
client IP through `X-Forwarded-For` (honoured because `APP_TRUST_PROXY=loopback`), so
counters never collide with other tests or files.

## CI

`.github/workflows/ci.yaml` runs on every PR and push to `main`:

1. `pins` - Node/pnpm versions agree everywhere (`scripts/check-pins.sh`)
2. `lint`, `typecheck` (prints `tsc -v`), `unit` (with coverage thresholds, report uploaded),
   `build` (checks `dist/` contains migrations, templates and locale files), `audit`
3. `e2e` - Postgres 18.7 and Valkey service containers, `.env.test.local` copied from the
   example, migrations applied, then the suite
4. `migrations` - apply to an empty database, `migration:check` (drift), revert and
   re-apply the latest migration
5. `docker` - build the production image, run migrations and seed inside it, start it,
   smoke-test `/livez`, `/readyz` and a login, assert a clean `SIGTERM` exit

If you add a required env var, add it to `.env.test.local.example` (and `.env.example`,
and `.env.docker` if the container needs it).

The sandbox that produced this setup ran the tests against PostgreSQL 16, not 18.7.

## Linting & formatting

```bash
make lint       # pnpm run lint       (ultracite check, Biome)
make lint-fix   # pnpm run lint:fix
make typecheck  # pnpm run typecheck  (tsc 7 over src/ and test/)
```

Git hooks (Husky): `pre-commit` validates the branch name (`main` or
`<type>/<description>`, anchored) and runs `lint-staged`; `commit-msg` enforces
Conventional Commits; `pre-push` runs the type-check and the unit tests.

## Writing a good test here

- Config: copy `src/configs/database.config.spec.ts` (defaults, required vs optional,
  coercion, ranges).
- Services: mock the repository and assert behaviour (`todo.service.spec.ts`).
- Anything with HTTP semantics (status codes, guards, headers, ordering) belongs in an e2e
  test; unit tests cannot see global guards and interceptors.
- Every entity column needs an explicit `type`; SWC does not emit decorator metadata.
