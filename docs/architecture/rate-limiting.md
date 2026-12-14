# Rate limiting

Requests are limited per client IP and route, with counters in Redis so the limit holds across all replicas.

## How it is wired

`RatelimiterModule` (`src/core/ratelimiter/`) registers `FailOpenThrottlerGuard` as a global guard (`APP_GUARD`). It extends `ThrottlerGuard` from `@nestjs/throttler` and stores counters through `RedisThrottlerStorage`.

It runs before `JwtAuthGuard`, because `CoreModule` is imported before `AuthModule`. Unauthenticated floods are throttled before any token is verified. `test/rate-limit.e2e-spec.ts` guards the order.

The limiter has its own Redis connection (`REDIS_RATELIMITER_CONN`, database `RATE_LIMIT_DB`), created with `disableOfflineQueue: true`.

```mermaid
flowchart TD
    req([Request]) --> en{RATE_LIMIT_ENABLED?}
    en -- false --> pass([Allowed])
    en -- true --> skip{"@SkipThrottle()?"}
    skip -- yes --> pass
    skip -- no --> store{Redis reachable?}
    store -- yes --> over{Over the limit?}
    over -- no --> pass
    over -- yes --> r429([429 with Retry-After])
    store -- no --> fo{RATE_LIMIT_FAIL_OPEN?}
    fo -- true --> warn["Allowed, warning logged<br/>at most once every 30 s"]
    fo -- false --> r500([500])
```

## Configuration

| Variable                    | Default | Meaning                                                                      |
| --------------------------- | ------- | ---------------------------------------------------------------------------- |
| `RATE_LIMIT_ENABLED`        | `true`  | Master switch                                                                |
| `RATE_LIMIT_TTL`            | `60`    | Window length in seconds                                                     |
| `RATE_LIMIT_MAX`            | `100`   | Requests allowed per window, per client IP and route                         |
| `RATE_LIMIT_BLOCK_DURATION` | `60`    | Extra seconds a client stays blocked after exceeding the limit               |
| `RATE_LIMIT_DB`             | `1`     | Redis database index (0 to 100)                                              |
| `RATE_LIMIT_FAIL_OPEN`      | `true`  | When Redis is unreachable: `true` lets requests through, `false` answers 500 |

These are validated by `RatelimiterConfig` (`src/configs/ratelimiter.config.ts`). `.env.example` uses the defaults.

`RATE_LIMIT_ENABLED=false` doesn't unregister the guard. It uses the throttler's `skipIf`, so the guard still runs and always allows the request. That's handy for load tests or a quick mitigation without a redeploy. The e2e setup turns the limiter off so test files don't throttle each other. `rate-limit.e2e-spec.ts` turns it on for itself and gives each test its own fake client IP through `X-Forwarded-For`, which works because `APP_TRUST_PROXY=loopback`.

## Fail-open behaviour

If the store errors (Redis down, timeout), the guard lets the request through and logs one warning per 30 seconds. Real 429s are never swallowed. Set `RATE_LIMIT_FAIL_OPEN=false` to fail closed instead, which makes every rate-limited request a 500.

Either way, `/livez`, `/readyz` and `/health` are `@SkipThrottle()`, so probes never depend on the store.

The consequence to plan for: **while Redis is down there is no rate limiting, including on login.** See [ADR 7](../adr/0007-fail-open-redis-dependencies.md).

## Per-route limits

The credential endpoints of `AuthController` (`register`, `login`, `refresh`, `logout`, `verify-email`, `resend-verification`, `forgot-password`, `reset-password`) carry `@Throttle({ default: { limit: 10, ttl: seconds(60) } })`. That is much stricter than the global limit. Use the same decorators for other sensitive routes:

```ts
import { seconds, SkipThrottle, Throttle } from "@nestjs/throttler";

@Throttle({ default: { limit: 5, ttl: seconds(60) } })
@Post("sign-in")
signIn() { /* ... */ }

@SkipThrottle()
@Get("public-status")
publicStatus() { /* ... */ }
```

## Client IP accuracy

Limiting is by IP, so it is only as accurate as `APP_TRUST_PROXY`. If it is wrong for your topology, one of two things happens:

- Every request appears to come from the load balancer, so everyone shares one limit.
- A client spoofs `X-Forwarded-For` and resets its own limit.

See [Security](../operations/security.md#trusted-proxy) for the right value per deployment.
