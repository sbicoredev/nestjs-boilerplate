import { CACHE_MANAGER } from "@nestjs/cache-manager";
import { Inject, Injectable, Logger } from "@nestjs/common";
import type { ConfigType } from "@nestjs/config";
import type { Cache } from "cache-manager";

import { appConfig } from "~/configs/app.config.js";

import type { CacheKey } from "./constants.js";
import type { Cached, Serialized } from "./serialized.type.js";

/**
 * Service-layer cache (in-memory LRU + Redis).
 *
 * The cache is an optimisation, never a dependency: every operation is
 * **fail-open**. If the store errors (typically: Redis is down) the failure
 * is logged as a warning and the call degrades — `get` reports a miss,
 * `set`/`del` become no-ops, `wrap` runs its loader. A cache outage must
 * never turn a read into a 500, nor fail a write after it was committed.
 * See ADR-0007.
 */
@Injectable()
export class CacheService {
  private readonly logger = new Logger(CacheService.name);

  constructor(
    @Inject(CACHE_MANAGER) private readonly cacheManager: Cache,
    @Inject(appConfig.KEY)
    private readonly appConfigs: ConfigType<typeof appConfig>
  ) {}

  async get<T>(cacheKey: CacheKey): Promise<Serialized<T> | undefined> {
    const key = this.withPrefix(cacheKey);
    try {
      return (await this.cacheManager.get<Serialized<T>>(key)) ?? undefined;
    } catch (error) {
      this.warn("get", key, error);
      return undefined;
    }
  }

  async set(
    cacheKey: CacheKey,
    value: unknown,
    options?: {
      /** In milliseconds */
      ttl?: number;
    }
  ): Promise<{ key: string }> {
    const key = this.withPrefix(cacheKey);
    try {
      await this.cacheManager.set(key, value, options?.ttl);
    } catch (error) {
      this.warn("set", key, error);
    }
    return { key };
  }

  async del(cacheKey: CacheKey): Promise<{ key: string }> {
    const key = this.withPrefix(cacheKey);
    try {
      await this.cacheManager.del(key);
    } catch (error) {
      // A failed delete can leave a stale entry until its TTL expires;
      // that is the accepted cost of not failing the write that triggered it.
      this.warn("del", key, error);
    }
    return { key };
  }

  /**
   * Returns the cached value, or runs `loadValue` and caches its result.
   * If the cache itself fails, falls back to `loadValue` (exactly once);
   * an error thrown by `loadValue` is always propagated.
   *
   * Cached values are JSON, so a hit has `Date`s as strings; see `Cached`.
   */
  async wrap<T>(
    cacheKey: CacheKey,
    loadValue: () => Promise<T> | T,
    options?: {
      /** In milliseconds */
      ttl?: number;
    }
  ): Promise<Cached<T>> {
    const key = this.withPrefix(cacheKey);
    let loaded: { value: T } | undefined;
    let loaderError: { error: unknown } | undefined;

    try {
      return await this.cacheManager.wrap(
        key,
        async () => {
          try {
            const value = await loadValue();
            loaded = { value };
            return value;
          } catch (error) {
            loaderError = { error };
            throw error;
          }
        },
        options?.ttl
      );
    } catch (error) {
      if (loaderError) {
        throw loaderError.error;
      }
      this.warn("wrap", key, error);
      return loaded ? loaded.value : await loadValue();
    }
  }

  /** Namespaces the key with the app prefix, so apps can share a Redis. */
  private withPrefix(cacheKey: CacheKey): string {
    return `${this.appConfigs.prefix}:${cacheKey}`;
  }

  private warn(operation: string, key: string, error: unknown): void {
    this.logger.warn(
      `Cache ${operation} failed for "${key}", continuing without cache: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }
}
