# 2. Two-tier cache (in-memory LRU and Redis)

Date: 2026-01-01

## Status

Accepted

## Context

A cache should be fast, which favours process memory, and shared across replicas, which favours a network store such as Redis. Neither does both. Memory alone gives every replica its own view and a cold start on each deploy. Redis alone costs a network round trip on every hit.

We considered the two single-tier options:

- **Redis only.** One source of truth and no cross-replica staleness window. But every read pays a round trip, even for very hot keys, and cache reads depend on Redis being reachable.
- **Memory only.** The fastest reads. But replicas can't share entries, each pod builds its cache from cold, and a write on one pod can't invalidate another pod's entry.

## Decision

We will stack two `cache-manager` stores behind one `CacheService`. L1 is an in-memory LRU (`CacheableMemory`, bounded by `CACHE_LRU_SIZE`). L2 is Redis (`@keyv/redis`, on its own database index). Reads check L1 first and fall through to L2.

Keys and TTLs are managed through `CacheService`. Keys are declared in `src/core/cache/constants.ts` and prefixed with the app prefix, so apps sharing a Redis don't collide.

The cache is an optimisation, not a dependency. `CacheService` fails open when Redis is unavailable ([ADR 7](0007-fail-open-redis-dependencies.md)), and HTTP response caching is opt-in ([ADR 9](0009-opt-in-http-cache.md)). `@keyv/redis` must stay on 5.x, because `cache-manager` 7 is built on Keyv 5.

## Consequences

Hot keys are served from memory with no network cost, and the cache is still shared across replicas through Redis.

There are two layers to reason about when debugging. A stale value can sit in L1 on one replica after L2 was correctly invalidated elsewhere. `CacheService.del()` doesn't purge L1 on other replicas. Those entries expire on their own TTL, which caps the staleness window at the L1 TTL but doesn't remove it.

We should revisit this if L1 and L2 disagreeing across replicas becomes a real operational problem rather than a theoretical one. Then consider a pub/sub invalidation signal, or Redis only for the affected keys.
