# Troubleshooting

## App won't boot: "Configuration validation failed"

A required variable is missing or invalid. The message names the property and constraint
(`formatValidationErrors`). Check:

- **Which file is read.** `NODE_ENV=test` reads `.env.test.local`; anything else reads
  `.env`. A missing file is not an error (containers use real environment variables).
- **Real environment variables win** over the file, so a stale variable exported in your
  shell can override `.env`. `env | grep -E '^(DB|REDIS|JWT|APP)_'` shows them.
- **Secrets.** `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` need 32+ characters and must
  differ. With `NODE_ENV=production` or `staging` a value containing `change-me` is
  rejected on purpose: run `make gen-secrets`.

## Wrong tool versions, odd `tsc` output

`make doctor` compares your Node and pnpm with the pins. `pnpm exec tsc -v` must print 7.x
and `pnpm exec tsc6 -v` 6.x. A globally installed `tsc` can shadow the project's on `PATH`;
always go through `pnpm exec` or `pnpm run`.

## `pnpm install` says packages are "awaiting approval"

pnpm 12 blocks dependency build scripts unless listed under `allowBuilds` in
`pnpm-workspace.yaml`. Builds that are needed are allowed there (`esbuild`, `@swc/core`
and others); `ultracite` and `msgpackr-extract` are explicitly denied (optional).

## `make e2e` / `pnpm run test:e2e` fails immediately

E2E needs real Postgres and Redis ([Testing](./testing.md)). Confirm `.env.test.local`
exists, `make docker-up` is running (or your own services match the file), the
`nestjs-boilerplate-test` database exists, and migrations are applied (`make e2e` does
that). `DB_ENABLE_SSL` defaults to `true`, so a non-TLS local Postgres needs
`DB_ENABLE_SSL=false` (the example files set it).

## `docker compose` complains about `JWT_ACCESS_SECRET`

`docker-compose.yaml` requires both JWT variables to be defined for every command. Run
`make setup` (creates `.env` with development placeholders) or export real values. The
`app` container refuses to start on the placeholders when `NODE_ENV=production`.

## Redis is down

The app keeps serving: `/livez` and `/readyz` stay 200, reads and writes work uncached,
rate limiting is skipped (`RATE_LIMIT_FAIL_OPEN=true`), and emails are not queued.
Expect warnings (`Cache wrap failed ... The client is offline`, `Rate-limit store
unavailable`, `Could not enqueue ... timed out after 3000ms`). `/health` returns 503, and
registration is about 3 seconds slower. With `RATE_LIMIT_FAIL_OPEN=false` every
rate-limited request is a 500 instead. See
[ADR-0007](./adr/0007-fail-open-redis-dependencies.md).

## Verification or reset emails never arrive

- Locally: open Mailpit (`http://localhost:8025`) and check `SMTP_URL=smtp://localhost:1025`.
- Is the worker running? `QUEUE_WORKER_ENABLED=false` on every instance means nobody
  consumes the queue.
- Look for `Could not enqueue` warnings (Redis unreachable at the time) and
  `Email job ... failed (attempt n/5 ...)` (SMTP failing; retried with backoff).
- RedisInsight (`http://localhost:5540`) shows `bull:email:*` keys, including failed jobs.
- A `preview-email is not installed` warning from the mailer library is harmless noise.

## 401 / 403 surprises

- Every route needs `Authorization: Bearer <accessToken>` unless it is `@Public()`.
- `auth.invalid_token`: expired (15 minutes by default), signed with another secret, wrong
  issuer, or a refresh token used as an access token.
- `auth.refresh_token_reused`: a refresh token was used twice, so its whole session was
  revoked. Log in again. Clients must store the _new_ refresh token after every refresh and
  must not refresh concurrently with the same token.
- A deleted user's access token keeps working until it expires
  ([Authentication](./authentication.md#known-trade-offs)).

## 429 Too Many Requests

Check `RATE_LIMIT_ENABLED`, `RATE_LIMIT_MAX`, `RATE_LIMIT_TTL` and `RATE_LIMIT_BLOCK_DURATION`
(a blocked client stays blocked for the block duration). Auth endpoints allow 10 requests
per minute per IP. If everyone is throttled together, or clients can dodge their limit,
`APP_TRUST_PROXY` is wrong for your topology
([`SECURITY.md`](../SECURITY.md#trusted-proxy-app_trust_proxy)).

## A `GET` returns stale data after a write

- Service-level cache (`CacheService`): a failed `del` (Redis down) leaves the entry until
  `CACHE_TTL`. Otherwise check that every write path invalidates the key, and that keys
  include the owner id.
- `@HttpCache()` responses have no invalidation at all; they expire after their TTL. Remove
  the decorator from data that must be fresh ([Caching](./caching.md)).

## The cache never hits

`@keyv/redis` must be 5.x with `cache-manager` 7; 6.x silently breaks `wrap()`
([Caching](./caching.md#two-tier-design)). `test/cache.e2e-spec.ts` fails in that case.

## A 404 keeps happening after creating the resource

A negative lookup was cached. Do not cache not-found results; see `TodoService.findOne()`.

## `migration:check` fails in CI

You changed an entity without generating a migration (the output is the missing SQL).
`make migration-gen NAME=...`, review, commit. Or the CI database was not migrated first.

## Database connection fails with an SSL/TLS error

Managed Postgres that requires TLS with `DB_ENABLE_SSL=false`: set it `true` (the
default). A provider whose certificate does not chain to a public CA:
`DB_SSL_REJECT_UNAUTHORIZED=false` rather than disabling SSL. The compose database does not
terminate TLS: `DB_ENABLE_SSL=false`.

## Entity columns come out as `Object` / schema errors under tsx or tests

SWC, tsx and esbuild do not emit decorator metadata. Give every `@Column` an explicit
`type`.

## OpenTelemetry shows nothing

Confirm `OTEL_SDK_DISABLED` is not `true`, `OTEL_EXPORTER_OTLP_ENDPOINT` is set
(locally `http://localhost:4318`) and reachable, and that telemetry is still started before
Nest (`main.ts` imports `opentelemetry.ts` first). Metrics are pushed over OTLP; there is no
`/metrics` endpoint to scrape.

## `/docs` returns 404

The Scalar docs are mounted only when `NODE_ENV=development`
([API Documentation](./api-documentation.md)).

## Requests are cut off during a deploy

Shutdown drains in-flight requests for 5 seconds by default; longer requests are
terminated ([Deployment](./deployment.md#graceful-shutdown)).
