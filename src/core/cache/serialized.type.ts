/**
 * What a value looks like after a trip through the cache. Both tiers store
 * JSON, so a `Date` comes back as an ISO string, even on an in-memory hit.
 */
export type Serialized<T> = T extends Date
  ? string
  : T extends readonly (infer Item)[]
    ? Serialized<Item>[]
    : T extends object
      ? { [Key in keyof T]: Serialized<T[Key]> }
      : T;

/**
 * What a caller of `CacheService.wrap` gets back: the loader's own value when
 * the cache missed and it just ran, the serialized form on every later hit.
 * Treat it as the serialized form (convert dates before using them as dates).
 */
export type Cached<T> = T | Serialized<T>;
