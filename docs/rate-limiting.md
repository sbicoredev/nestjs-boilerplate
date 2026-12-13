# Rate Limiting

## How it's wired

`RatelimiterModule` (`core/ratelimiter/`) registers a global guard
(`FailOpenThrottlerGuard`, a subclass of `@nestjs/throttler`'s `ThrottlerGuard`, via
`APP_GUARD`) backed by `RedisThrottlerStorage`, so limits hold across all replicas, not
per process. It runs **before** `JwtAuthGuard` (`CoreModule` is imported before
`AuthModule`), so unauthenticated floods are throttled before any token is verified
(`test/rate-limit.e2e-spec.ts` guards the order).

It uses its **own** Redis connection (`REDIS_RATELIMITER_CONN`, database `RATE_LIMIT_DB`),
created with `disableOfflineQueue: true`.

## Configuration

All via `RatelimiterConfig` (`configs/ratelimiter.config.ts`):

| Env var                     | Meaning                                                     | Default |
| --------------------------- | ----------------------------------------------------------- | ------- |
| `RATE_LIMIT_ENABLED`        | master on/off switch                                        | `true`  |
| `RATE_LIMIT_TTL`            | window size, seconds                                        | `60`    |
| `RATE_LIMIT_MAX`            | max requests per window, per client IP and route            | `100`   |
| `RATE_LIMIT_BLOCK_DURATION` | extra block time after exceeding, seconds                   | `60`    |
| `RATE_LIMIT_DB`             | Redis DB index (0-100)                                      | `1`     |
| `RATE_LIMIT_FAIL_OPEN`      | when Redis is unreachable: `true` allow, `false` answer 500 | `true`  |

`.env.example` uses the same values as the defaults (100 requests per 60 s). The e2e
setup turns the limiter off (`RATE_LIMIT_ENABLED=false`) so test files do not throttle each
other; `rate-limit.e2e-spec.ts` turns it on for itself and gives each test its own fake
client IP (via `X-Forwarded-For` and `APP_TRUST_PROXY`) so counters never collide.

`RATE_LIMIT_ENABLED=false` does not unregister the guard; it uses the throttler's `skipIf`,
so the guard still runs and always lets the request through. Useful for load tests or a
temporary mitigation without a redeploy.

## Fail-open

If the store errors (Redis down, timeout) the guard lets the request through and logs one
warning per 30 s; real `429`s are never swallowed. Set `RATE_LIMIT_FAIL_OPEN=false` to fail
closed instead (the request gets a 500). Either way `/livez`, `/readyz` and `/health` are
`@SkipThrottle()`, so probes never depend on the store. Note the consequence: while Redis
is down there is **no rate limiting**, including on login. See
[ADR-0007](./adr/0007-fail-open-redis-dependencies.md).

## Per-route limits

The credential endpoints of `AuthController` (`register`, `login`, `refresh`, `logout`,
`verify-email`, `resend-verification`, `forgot-password`, `reset-password`) carry
`@Throttle({ default: { limit: 10, ttl: seconds(60) } })`, much stricter than the global
tier. Use the same decorators for other sensitive routes:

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

Rate limiting is IP-based by default, so its accuracy depends entirely on
`APP_TRUST_PROXY` being configured correctly for your deployment — see
[`SECURITY.md`](../SECURITY.md#trusted-proxy-app_trust_proxy). A
misconfigured trust-proxy setting is the most common way a rate limiter
silently stops working (every request appears to come from the load
balancer's IP, or a client can spoof `X-Forwarded-For` to reset their own
limit).
