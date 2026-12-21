declare const cacheKeyBrand: unique symbol;

/**
 * A cache key built by `CacheKeys`. CacheService only accepts this type, so
 * every key in the app is defined in this file and can't be assembled ad hoc
 * from loose strings.
 */
export type CacheKey = string & { readonly [cacheKeyBrand]: true };

const key = (value: string) => value as CacheKey;

/**
 * Keys for service-layer caching via CacheService. Each is a function of the
 * ids that identify the entry, so the compiler checks the arguments. CacheService
 * prepends the app prefix.
 *
 * Lists are deliberately absent: a paginated/filtered list has too many key
 * variants to invalidate on write, so lists are always read from the database.
 */
export const CacheKeys = {
  todoDetail: (ownerId: string, todoId: string) =>
    key(`todo:${ownerId}:${todoId}`),
};
