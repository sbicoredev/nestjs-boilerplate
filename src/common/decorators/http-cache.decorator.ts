import { CACHE_TTL_METADATA } from "@nestjs/cache-manager";
import { applyDecorators, SetMetadata } from "@nestjs/common";

export const HTTP_CACHE_METADATA = "http_cache";

export interface HttpCacheOptions {
  /** Lower-cased request headers whose values are part of the cache key. */
  varyHeaders?: string[];
}

export interface HttpCacheMetadata extends HttpCacheOptions {
  /** In milliseconds; undefined falls back to the global CACHE_TTL. */
  ttlMs?: number;
}

/**
 * Opts a GET route (or every GET in a controller) into whole-response HTTP
 * caching. Nothing is cached unless this decorator is present.
 *
 * Responses are cached per `prefix + method + url + user id`, so one user's
 * response is never served to another. Headers that change the response
 * (e.g. `accept-language` for translated bodies) must be listed in
 * `varyHeaders`.
 *
 * There is no invalidation: use this only for responses that tolerate being
 * stale for `ttlSeconds`. Data that must be correct right after a write
 * should be cached (and invalidated) in the service layer via CacheService.
 *
 * @param ttlSeconds time to live in seconds (default: CACHE_TTL)
 */
export const HttpCache = (
  ttlSeconds?: number,
  options: HttpCacheOptions = {}
) => {
  const ttlMs = ttlSeconds === undefined ? undefined : ttlSeconds * 1000;
  return applyDecorators(
    SetMetadata(HTTP_CACHE_METADATA, {
      ttlMs,
      varyHeaders: options.varyHeaders?.map((header) => header.toLowerCase()),
    } satisfies HttpCacheMetadata),
    // CacheInterceptor reads its TTL from this key; undefined = global TTL.
    SetMetadata(CACHE_TTL_METADATA, ttlMs)
  );
};
