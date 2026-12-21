# Caching

Two mechanisms share one two-tier store.

| Mechanism      | Where                       | Use it for                                              |
| -------------- | --------------------------- | ------------------------------------------------------- |
| `CacheService` | the service layer           | data that must be correct right after a write           |
| `@HttpCache()` | a controller route or class | whole GET responses that can be a little stale (opt-in) |

Both fail open: a Redis outage turns them into "no cache", never into a 500. See [ADR 7](../adr/0007-fail-open-redis-dependencies.md).

## The two tiers

`CacheModule` (`src/core/cache/`) stacks two `cache-manager` stores behind one interface.

```mermaid
flowchart LR
    get([cache.get / wrap]) --> l1{"L1 memory<br/>(LRU, per process)"}
    l1 -- hit --> done([return value])
    l1 -- miss --> l2{"L2 Redis<br/>(shared)"}
    l2 -- hit --> done
    l2 -- miss --> load[Run the loader<br/>or return undefined]
    l2 -. error .-> load
```

1. **L1** is in memory (`CacheableMemory`, an LRU bounded by `CACHE_LRU_SIZE`). It is the fastest, but it is per process and disappears on restart.
2. **L2** is Redis (`@keyv/redis`, database `CACHE_DB`). All replicas share it.

Reads check L1, then L2. Both use `CACHE_TTL` (seconds) as the default TTL. The L2 client is created with `disableOfflineQueue: true`, so while Redis is down, commands fail at once instead of queueing.

`@keyv/redis` must stay on **5.x**. `cache-manager` 7 is built on Keyv 5, and with `@keyv/redis` 6 `wrap()` silently never hits the cache. `test/cache.e2e-spec.ts` fails if that happens, and Dependabot is told to skip that major. See [ADR 2](../adr/0002-two-tier-cache.md).

## CacheService

```ts
constructor(private readonly cache: CacheService) {}

await this.cache.get<Todo>(CacheKeys.todoDetail(ownerId, id));
await this.cache.set(CacheKeys.todoDetail(ownerId, id), todo);
await this.cache.del(CacheKeys.todoDetail(ownerId, id));
await this.cache.wrap(CacheKeys.todoDetail(ownerId, id), () => load());
```

Keys are declared once in `src/core/cache/constants.ts` and prefixed with `APP_PREFIX`, so apps that share a Redis don't collide. Each key is a function of the ids that identify the entry, and `CacheService` only accepts what those functions return, so a wrong argument is a compile error and keys can't be assembled from loose strings:

```ts
export const CacheKeys = {
  todoDetail: (ownerId: string, todoId: string) =>
    key(`todo:${ownerId}:${todoId}`),
};
```

To add a key, add a function to `CacheKeys`. Any key for user-scoped data must include the owner or tenant id.

### What comes back is JSON

Both tiers store JSON, so a cache hit, in memory too, returns `Date`s as ISO strings. `wrap()` returns the loader's own value on a miss and the serialized form afterwards, and its type, `Cached<T>`, says so. The compiler therefore stops you calling `todo.createdAt.getTime()` on a cached read. Convert dates when you need them as dates, as `TodoResponseDto.from` does. `test/cache.e2e-spec.ts` pins this behaviour.

When Redis is unavailable:

| Call   | Result                            |
| ------ | --------------------------------- |
| `get`  | `undefined`, as if it were a miss |
| `set`  | does nothing                      |
| `del`  | does nothing                      |
| `wrap` | runs the loader                   |

Each case logs a warning. An error thrown by the loader itself is always rethrown. A failed `del` can leave a stale entry until its TTL runs out. That is the accepted cost of not failing a write that already committed.

## The invalidation pattern

`TodoService` is the model.

- **Cache the detail view only.** Lists aren't cached. Page, sort and filter combinations can't be invalidated by key, and pagination already bounds them.
- **Never cache a 404.** `cache-manager` would store the `null` and replay it as a hit for the whole TTL, even after the record exists. Look up first and cache only successes.
- **Writes invalidate, they don't patch.** `update()` and `remove()` call `del()` for that todo's key.
- **Keys include the owner id**, and the service only loads rows for that owner, so one user is never served another's cached todo.

## HTTP response caching

Nothing is cached over HTTP unless a route opts in ([ADR 9](../adr/0009-opt-in-http-cache.md)):

```ts
@Get("countries")
@HttpCache(300, { varyHeaders: ["accept-language"] })   // 5 minutes
countries() { /* ... */ }
```

- Only `GET` responses are cached. The key is `<prefix>:http:GET:<url>:<user id or anon>`, plus the values of any `varyHeaders`. Responses are never shared between users, and authentication still runs before the cache, so no token means no cached body.
- A decorator on a handler beats one on the class. Without a TTL, the global `CACHE_TTL` applies.
- **There is no invalidation.** The entry just expires. Don't use it for data that must be right after a write.
- `HttpCacheInterceptor` sits right before `ClassSerializerInterceptor` in `AppModule`, which makes it the outer one. It stores the already-serialised body, so `@Exclude()` fields never leak on a hit. Keep that order. `test/http-cache.e2e-spec.ts` guards it.
- Probes aren't decorated, so they are never cached.

`todo` doesn't use `@HttpCache()` because its detail view is already cached explicitly with `CacheService`. Using both would give you two layers that don't know about each other.

## Redis connections

The cache has its own Redis client (created in `CacheModule` by `createKeyv`, database `CACHE_DB`). The rate limiter uses another (`RATE_LIMIT_DB`) and the queue a third (`QUEUE_DB`), so one feature's reconnect behaviour doesn't affect the others.
