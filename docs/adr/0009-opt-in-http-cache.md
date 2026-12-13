# ADR 0009: HTTP response caching is opt-in

- **Status**: Accepted
- **Date**: 2026-12-12

## Context

The first version registered Nest's `CacheInterceptor` globally, keyed by URL, with a
`@SkipCache()` escape hatch. Once routes became authenticated that default was unsafe: the
key did not include the user, so one user's response could be served to another; every
new controller was cached unless someone remembered to opt out; and the interceptor ran
inside the serializer, so a cache hit replayed objects without applying `@Exclude()`.

## Decision

Nothing is cached over HTTP unless a route (or controller) has `@HttpCache(ttlSeconds,
{ varyHeaders })`. The key is `<prefix>:http:GET:<url>:<user id | anon>` plus any
`varyHeaders` (for example `accept-language`). Only GET is cached. `@SkipCache()` is
deleted. `HttpCacheInterceptor` is registered in `AppModule` immediately before
`ClassSerializerInterceptor`, so it sits outside it and stores the already-serialised
body; `test/http-cache.e2e-spec.ts` guards this order. Data that must be right after a
write is cached in the service layer with `CacheService` and invalidated on write (the
`todo` detail pattern); lists are never cached.

## Alternatives considered

- **Keep it global with `@SkipCache()`** - an unsafe default, see above.
- **Cache only in services** - correct but verbose for read-mostly public endpoints.
- **HTTP cache headers (`Cache-Control`, ETag)** - complementary, not implemented here.

## Consequences

- Safe by default; a developer must choose a TTL and accept staleness for that route.
- There is no invalidation for `@HttpCache()` responses: they expire by TTL only.
- Like the rest of the cache it is fail-open
  ([ADR-0007](./0007-fail-open-redis-dependencies.md)).

## Revisit when

Routes need event-driven invalidation of whole responses (tag-based keys) or conditional
requests (ETag support).
