# ADR 0007: Redis-backed helpers fail open

- **Status**: Accepted
- **Date**: 2026-12-12

## Context

Redis serves three helpers: the cache, the rate limiter and the job queue. None holds the
source of truth. Treating Redis as a hard dependency would turn a Redis outage into an
outage of every endpoint, and a restart of the pods would not fix it.

## Decision

Each helper degrades instead of failing the request, and fails fast instead of hanging:

- **Cache** (`CacheService`): `get` reports a miss, `set`/`del` become no-ops, `wrap` runs
  its loader, each with a warning log. An error from the loader itself is
  always propagated.
- **Rate limiter** (`FailOpenThrottlerGuard`): a storage failure lets the request through
  and logs a warning at most once every 30 s. Real 429s are always honoured.
  `RATE_LIMIT_FAIL_OPEN=false` switches to fail-closed (HTTP 500) for deployments that
  prefer it.
- **Queue producer** (`EmailQueue`): waits at most 3 s, then logs and returns `false`.
- The cache and rate-limit Redis clients use `disableOfflineQueue: true`, so commands fail
  immediately while disconnected instead of waiting for the connection to return.
- `/livez` and `/readyz` never touch Redis; the health controller is `@SkipThrottle()`.
  `/health` does check the rate-limit Redis and returns 503 when it is down (it is a
  diagnostic, not a probe).

Measured with Redis stopped under a running app: reads and writes 200 in 3-12 ms
(4-10 ms with Redis up), login about 75 ms, registration about 3.1 s (the queue timeout).

## Alternatives considered

- **Fail closed everywhere** - simplest, but a cache outage becomes a total outage.
- **Redis in `/readyz`** - would remove every pod from rotation during a blip; see
  [ADR-0004](./0004-separate-liveness-and-readiness-probes.md).
- **Offline queue (the client default)** - commands wait for reconnection; during an
  outage every request hangs for seconds.

## Consequences

- While Redis is down the rate limit is not enforced (brute-force protection on login is
  gone) and caches are bypassed, so the database takes more load. Alert on the warning
  logs.
- A failed `del` can leave a stale cache entry until its TTL (`CACHE_TTL`, 10 s by
  default) expires; accepted, so a committed write is never reported as failed.
- Verification and reset emails requested during an outage are lost (the user can request
  again), and registration is 3 s slower.
- Tests cover each degraded path (unit tests per helper, e2e for the health probes).

## Revisit when

An abuse or compliance requirement makes the rate limit mandatory (set
`RATE_LIMIT_FAIL_OPEN=false`), or emails must never be lost (write the job to the
database in the same transaction, an outbox, instead of best-effort enqueueing).
