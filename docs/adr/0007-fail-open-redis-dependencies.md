# 7. Redis-backed helpers fail open

Date: 2026-12-12

## Status

Accepted

## Context

Redis serves three helpers: the cache, the rate limiter and the job queue. None of them holds the source of truth. If Redis were a hard dependency, a Redis outage would become an outage of every endpoint, and restarting the pods wouldn't fix it.

We considered:

- **Failing closed everywhere.** The simplest option, but a cache outage becomes a total outage.
- **Putting Redis in `/readyz`.** That would remove every pod from rotation during a blip. See [ADR 4](0004-separate-liveness-and-readiness-probes.md).
- **The client's default offline queue.** Commands wait for the connection to return, so during an outage every request hangs for seconds.

## Decision

We will make each helper degrade instead of failing the request, and fail fast instead of hanging.

- **Cache (`CacheService`).** `get` reports a miss, `set` and `del` do nothing, and `wrap` runs its loader, each with a warning in the log. An error from the loader itself is always propagated.
- **Rate limiter (`FailOpenThrottlerGuard`).** A storage failure lets the request through and logs a warning at most once every 30 seconds. Real 429s are always honoured. Setting `RATE_LIMIT_FAIL_OPEN=false` switches to failing closed (HTTP 500) for deployments that prefer that.
- **Queue producer (`EmailQueue`).** It waits at most 3 seconds, then logs and returns `false`.
- The cache and rate-limit Redis clients use `disableOfflineQueue: true`, so commands fail immediately while disconnected.
- `/livez` and `/readyz` never touch Redis, and the health controller is `@SkipThrottle()`. `/health` does check the rate-limit Redis and returns 503 when it is down, because it is a diagnostic and not a probe.

## Consequences

While Redis is down the rate limit isn't enforced, so brute-force protection on login is gone, and caches are bypassed, so the database takes more load. Alert on the warning logs.

A failed `del` can leave a stale cache entry until its TTL (`CACHE_TTL`, 10 seconds by default) expires. We accept that so a committed write is never reported as failed.

Verification and reset emails requested during an outage are lost, and the user has to ask again. Registration is about 3 seconds slower, which is the queue timeout.

Each degraded path is covered by tests: unit tests per helper, and e2e tests for the health probes.

We should revisit this if an abuse or compliance requirement makes the rate limit mandatory (set `RATE_LIMIT_FAIL_OPEN=false`), or if emails must never be lost, in which case write the job to the database in the same transaction (an outbox) instead of enqueueing on a best-effort basis.
