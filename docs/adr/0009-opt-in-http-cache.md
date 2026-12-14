# 9. HTTP response caching is opt-in

Date: 2026-12-12

## Status

Accepted

## Context

The first version registered Nest's `CacheInterceptor` globally, keyed by URL, with a `@SkipCache()` escape hatch. Once routes became authenticated, that default was unsafe for three reasons:

- The key didn't include the user, so one user's response could be served to another.
- Every new controller was cached unless someone remembered to opt out.
- The interceptor ran inside the serializer, so a cache hit replayed objects without applying `@Exclude()`.

We also considered keeping it global with `@SkipCache()` (an unsafe default), caching only in services (correct, but verbose for read-mostly public endpoints), and using HTTP cache headers such as `Cache-Control` and ETag. The headers complement this decision, but aren't implemented here.

## Decision

We will cache nothing over HTTP unless a route or controller has `@HttpCache(ttlSeconds, { varyHeaders })`.

- The key is `<prefix>:http:GET:<url>:<user id or anon>` plus the values of any `varyHeaders`, for example `accept-language`.
- Only GET is cached.
- `@SkipCache()` is deleted.
- `HttpCacheInterceptor` is registered in `AppModule` immediately before `ClassSerializerInterceptor`, so it sits outside it and stores the already-serialised body. `test/http-cache.e2e-spec.ts` guards this order.
- Data that must be correct right after a write is cached in the service layer with `CacheService` and invalidated on write, as the `todo` detail view does. Lists are never cached.

## Consequences

The default is safe. A developer has to choose a TTL and accept staleness for that route.

There is no invalidation for `@HttpCache()` responses. They expire by TTL only.

Like the rest of the cache, it fails open ([ADR 7](0007-fail-open-redis-dependencies.md)).

We should revisit this if routes need event-driven invalidation of whole responses, for example tag-based keys, or conditional requests with ETag support.
