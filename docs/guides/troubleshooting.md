# Troubleshooting

Common problems and what to check. Each heading is the symptom.

## The app won't boot: "Configuration validation failed"

A required variable is missing or invalid. The message names the property and the constraint (from `formatValidationErrors`). Check:

- **Which file is read.** `NODE_ENV=test` reads `.env.test.local`. Anything else reads `.env`. A missing file isn't an error, because containers use real environment variables.
- **Stale shell variables.** Real environment variables win over the file, so one exported in your shell can override `.env`. `env | grep -E '^(DB|REDIS|JWT|APP)_'` lists them.
- **Secrets.** `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` need 32 or more characters and must differ. With `NODE_ENV=production` or `staging`, a value containing `change-me` is rejected on purpose. Run `make gen-secrets`.

## Wrong tool versions or odd `tsc` output

`make doctor` compares your Node and pnpm with the pins. `pnpm exec tsc -v` should print 7.x and `pnpm exec tsc6 -v` 6.x. A global `tsc` can shadow the project's one on your `PATH`, so always go through `pnpm exec` or `pnpm run`.

## `pnpm install` says packages are "awaiting approval"

pnpm 12 blocks dependency build scripts unless they are listed under `allowBuilds` in `pnpm-workspace.yaml`. The ones the project needs, such as `esbuild` and `@swc/core`, are already allowed. `ultracite` and `msgpackr-extract` are denied on purpose, because they are optional.

## `make e2e` fails immediately

E2E tests need real Postgres and Redis. Check that:

- `.env.test.local` exists,
- `make docker-up` is running, or your own services match the file,
- the `nestjs-boilerplate-test` database exists,
- migrations are applied (`make e2e` does this),
- `DB_ENABLE_SSL=false` is set if your local Postgres has no TLS. The default is `true`, and the example files set it to `false`.

## `docker compose` complains about `JWT_ACCESS_SECRET`

`docker-compose.yaml` requires both JWT variables to be defined for every command. Run `make setup`, which creates `.env` with development placeholders, or export real values. An `app` container with `NODE_ENV=production` refuses to start on the placeholders.

## Redis is down

The app keeps serving:

- `/livez` and `/readyz` stay 200.
- Reads and writes work, uncached.
- Rate limiting is skipped (with `RATE_LIMIT_FAIL_OPEN=true`).
- Emails are not queued.

Expect warnings such as `Cache wrap failed ... The client is offline`, `Rate-limit store unavailable` and `Could not enqueue ... timed out after 3000ms`. `/health` returns 503, and registration takes about 3 seconds longer. With `RATE_LIMIT_FAIL_OPEN=false`, every rate-limited request becomes a 500 instead. See [ADR 7](../adr/0007-fail-open-redis-dependencies.md).

## Verification or reset emails never arrive

- Locally, open Mailpit at <http://localhost:8025> and check that `SMTP_URL=smtp://localhost:1025`.
- Check that a worker is running. If `QUEUE_WORKER_ENABLED=false` on every instance, nobody consumes the queue.
- Look for `Could not enqueue` warnings (Redis was unreachable) and `Email job ... failed (attempt n/5 ...)` (SMTP is failing and the job is retrying).
- RedisInsight at <http://localhost:5540> shows the `bull:email:*` keys, including failed jobs.
- A `preview-email is not installed` warning from the mailer library is harmless.

## Unexpected 401 or 403

- Every route needs `Authorization: Bearer <accessToken>` unless it is `@Public()`.
- `auth.invalid_token` means the token expired (15 minutes by default), was signed with another secret, has the wrong issuer, or is a refresh token used as an access token.
- `auth.refresh_token_reused` means a refresh token was used twice, so its whole session was revoked. Log in again. Clients must store the new refresh token after every refresh, and must not refresh concurrently with the same token.
- A deleted user's access token keeps working until it expires. See [Authentication](../architecture/authentication.md#trade-offs).

## 429 Too Many Requests

Check `RATE_LIMIT_ENABLED`, `RATE_LIMIT_MAX`, `RATE_LIMIT_TTL` and `RATE_LIMIT_BLOCK_DURATION`. A blocked client stays blocked for the block duration. Auth endpoints allow 10 requests per minute per IP.

If everyone is throttled together, or clients can dodge their limit, `APP_TRUST_PROXY` is wrong for your topology. See [Security](../operations/security.md#trusted-proxy).

## A GET returns stale data after a write

- **Service-level cache (`CacheService`).** A failed `del` (Redis down) leaves the entry until `CACHE_TTL`. Otherwise, check that every write path invalidates the key and that keys include the owner id.
- **`@HttpCache()` responses** have no invalidation at all. They expire after their TTL. Remove the decorator from data that must be fresh. See [Caching](../architecture/caching.md).

## The cache never hits

`@keyv/redis` must be 5.x with `cache-manager` 7. Version 6 silently breaks `wrap()`. `test/cache.e2e-spec.ts` fails in that case. See [Caching](../architecture/caching.md#the-two-tiers).

## A 404 keeps happening after creating the resource

A negative lookup was cached. Don't cache not-found results. `TodoService.findOne()` shows the right way.

## `migration:check` fails in CI

Either you changed an entity without generating a migration (the output is the missing SQL), or the CI database wasn't migrated first. Run `make migration-gen NAME=...`, review the result and commit it.

## Database connection fails with an SSL or TLS error

- A managed Postgres that requires TLS, with `DB_ENABLE_SSL=false`: set it to `true`, which is the default.
- A provider whose certificate doesn't chain to a public CA: set `DB_SSL_REJECT_UNAUTHORIZED=false` rather than turning SSL off.
- The Compose database doesn't terminate TLS: set `DB_ENABLE_SSL=false`.

## Entity columns come out as `Object`, or schema errors under tsx or tests

SWC, tsx and esbuild don't emit decorator metadata. Give every `@Column` an explicit `type`.

## OpenTelemetry shows nothing

Check that:

- `OTEL_SDK_DISABLED` is not `true`,
- `OTEL_EXPORTER_OTLP_ENDPOINT` is set (locally `http://localhost:4318`; from the `app` container `http://aspire-dashboard:18890`) and reachable,
- for the dashboard's **Structured logs** page, `APP_LOG_SERVICE=opentelemetry`. With the default `console` nothing is sent as logs,
- telemetry still starts before Nest. `main.ts` imports `opentelemetry.ts` first.

Metrics are pushed over OTLP. There is no `/metrics` endpoint to scrape.

## `/docs` returns 404

Scalar is mounted only when `NODE_ENV=development`. See [API documentation](api-documentation.md).

## Requests are cut off during a deploy

Shutdown drains in-flight requests for 5 seconds by default, and longer ones are terminated. See [Deployment](../operations/deployment.md#graceful-shutdown).
