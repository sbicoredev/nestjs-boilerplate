/**
 * Keys for service-layer caching via CacheService. Lists are deliberately
 * absent: a paginated/filtered list has too many key variants to invalidate
 * on write, so lists are always read from the database.
 */
export const CacheKey = {
  todoDetail: "todo:%s:%s", // %s: owner id, %s: todo id
};
