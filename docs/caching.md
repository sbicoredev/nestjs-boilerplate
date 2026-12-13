# Caching

Two independent mechanisms share the same two-tier store:

| Mechanism      | Where                    | Use for                                              |
| -------------- | ------------------------ | ---------------------------------------------------- |
| `CacheService` | service layer            | data that must be correct right after a write        |
| `@HttpCache()` | controller route / class | whole GET responses that tolerate staleness (opt-in) |

Both are **fail-open**: a Redis outage degrades them to "no cache", never to a 500
([ADR-0007](./adr/0007-fail-open-redis-dependencies.md)).

## Two-tier design

`CacheModule` (`core/cache/`) stacks two `cache-manager` stores behind one interface:

1. **L1 - in-memory** (`CacheableMemory`, LRU, bounded by `CACHE_LRU_SIZE`): fastest,
   per process, lost on restart.
2. **L2 - Redis** (`@keyv/redis`, database `CACHE_DB`): shared by all replicas.

Reads check L1, then L2. Both use `CACHE_TTL` (seconds) as default TTL. The L2 client is
created with `disableOfflineQueue: true`, so while Redis is down commands fail at once
instead of queueing. `@keyv/redis` must stay on **5.x**: `cache-manager` 7 is built on
Keyv 5, and with `@keyv/redis` 6 `wrap()` silently never hits the cache
(`test/cache.e2e-spec.ts` would fail; Dependabot ignores that major).

## `CacheService`

```ts
constructor(private readonly cache: CacheService) {}

await this.cache.get<Todo>({ key: "todoDetail", args: [ownerId, id] });
await this.cache.set({ key: "todoDetail", args: [ownerId, id] }, todo);
await this.cache.del({ key: "todoDetail", args: [ownerId, id] });
await this.cache.wrap({ key: "todoDetail", args: [ownerId, id] }, () => load());
await this.cache.getTtl({ key: "todoDetail", args: [ownerId, id] });
```

Keys are declared once in `core/cache/constants.ts` and prefixed with `APP_PREFIX`, so
apps sharing one Redis never collide:

```ts
export const CacheKey = {
  todoDetail: "todo:%s:%s", // %s: owner id, %s: todo id
};
```

To add a key: add an entry, use `%s` placeholders for `args`, and refer to it by its
object key. Include the **owner / tenant id** in any key for user-scoped data.

Failure behaviour: `get` returns `undefined` (a miss), `set` and `del` do nothing, `wrap`
runs the loader, each with a warning in the log. A failure of the loader itself is always
thrown. A failed `del` can leave a stale entry until its TTL expires; that is the accepted
cost of not failing a write that has already been committed.

## The invalidation pattern (`TodoService`)

- **Cache the detail view only.** Lists are not cached: page, sort and filter
  combinations cannot be invalidated by key, and they are bounded by pagination anyway.
- **Never cache a 404.** `cache-manager` would store the `null` and replay it as a hit for
  the whole TTL, even after the record is created. Look up, cache only the success.
- **Writes invalidate, they do not patch.** `update()` and `remove()` call `del()` for
  that todo's key.
- Keys include the owner id, and the service only ever loads rows for that owner, so one
  user can never be served another's cached todo.

## HTTP response caching (`@HttpCache()`)

Nothing is cached over HTTP unless a route opts in
([ADR-0009](./adr/0009-opt-in-http-cache.md)):

```ts
@Get("countries")
@HttpCache(300, { varyHeaders: ["accept-language"] })   // 5 minutes
countries() { /* ... */ }
```

- Only `GET`. The key is `<prefix>:http:GET:<url>:<user id | anon>`, plus the values of
  `varyHeaders`. Responses are never shared between users, and authentication still runs
  before the cache (no token, no cached body).
- A handler-level decorator wins over a class-level one. Without a TTL the global
  `CACHE_TTL` applies.
- There is **no invalidation**; the entry simply expires. Do not use it for data that must
  be correct after a write.
- `HttpCacheInterceptor` is registered in `AppModule` right before
  `ClassSerializerInterceptor`, so it is the outer one and stores the already serialised
  body (`@Exclude()` fields never leak on a hit). Keep that order;
  `test/http-cache.e2e-spec.ts` guards it.
- Probes are not cached: they are not decorated.

`todo` does not use `@HttpCache()` because its detail view is cached explicitly with
`CacheService`; having both would be two uncoordinated layers.

## Redis connections

The cache has its own Redis client (created inside `CacheModule` by `createKeyv`, database
`CACHE_DB`), separate from the rate limiter's (`RATE_LIMIT_DB`) and the queue's
(`QUEUE_DB`), so one feature's reconnect behaviour does not affect the others.
