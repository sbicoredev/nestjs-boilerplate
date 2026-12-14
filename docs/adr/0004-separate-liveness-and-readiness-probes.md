# 4. Separate liveness, readiness and health endpoints

Date: 2026-01-01

## Status

Accepted

## Context

A single `/health` endpoint that checks every dependency is a common starting point. It mixes two questions an orchestrator needs answered differently: "is this process alive, and should it keep running?" (liveness) and "should this instance receive traffic right now?" (readiness).

If both get the same answer, a short dependency blip such as Redis being briefly unreachable can fail the liveness probe and trigger a pod restart. What was needed was to take the pod out of load-balancer rotation until the dependency recovers. A restart doesn't fix an external outage and only adds churn.

We considered two alternatives:

- **One `/health` endpoint for everything.** Simplest to build, but it forces a choice between restarting too much (liveness tied to full dependency health) and protecting too little (readiness tied to nothing).
- **Including Redis in readiness.** Redis backs caching and rate limiting, so this was tempting. But a rate-limiter Redis blip shouldn't pull an otherwise healthy, database-reachable instance out of rotation the way a real database outage should.

## Decision

We will serve three endpoints from `HealthController`:

- `/livez` returns a static `{ "status": "ok" }` and checks nothing. It answers only "is the process alive".
- `/readyz` checks Postgres only, the one dependency that decides whether this instance can serve traffic correctly.
- `/health` is the full diagnostic: Postgres, Redis (the rate-limiter connection) and memory. It is for dashboards and manual diagnosis, and isn't wired to a probe. It returns 503 when any indicator is down, including the rate-limit Redis.

All three are served at the server root, outside `APP_ROUTE_PREFIX`. They are `@Public()` (no token), `@SkipThrottle()` (so a Redis outage can't block them) and left out of request logging. The 503 body is a Problem Details document with the per-indicator `checks`.

A Redis outage keeps `/livez` and `/readyz` at 200 ([ADR 7](0007-fail-open-redis-dependencies.md)).

## Consequences

Orchestrator behaviour matches the real failure modes. A database outage marks instances not ready and routes traffic elsewhere, without a restart storm.

There are three endpoints to keep correctly scoped. Adding a dependency check means deciding which of them, if any, it belongs in.

We should revisit this when a new dependency should gate readiness, such as another required datastore. Add it to `/readyz`, and think hard before adding anything to `/livez`, which is static on purpose.
