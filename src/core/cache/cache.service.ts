import util from "node:util";

import { CACHE_MANAGER } from "@nestjs/cache-manager";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Cache } from "cache-manager";

import type { Configurations } from "~/common/types.js";

import type { CacheParam } from "./cache.type.js";
import { CacheKey } from "./constants.js";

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
    private readonly configService: ConfigService<Configurations>
  ) {}

  async get<T>(keyParams: CacheParam): Promise<T | undefined> {
    const key = this.buildCacheKey(keyParams);
    try {
      return (await this.cacheManager.get<T>(key)) ?? undefined;
    } catch (error) {
      this.warn("get", key, error);
      return undefined;
    }
  }

  async set(
    keyParams: CacheParam,
    value: unknown,
    options?: {
      /** In milliseconds */
      ttl?: number;
    }
  ): Promise<{ key: string }> {
    const key = this.buildCacheKey(keyParams);
    try {
      await this.cacheManager.set(key, value, options?.ttl);
    } catch (error) {
      this.warn("set", key, error);
    }
    return { key };
  }

  async del(keyParams: CacheParam): Promise<{ key: string }> {
    const key = this.buildCacheKey(keyParams);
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
   */
  async wrap<T>(
    keyParams: CacheParam,
    loadValue: () => Promise<T> | T,
    options?: {
      /** In milliseconds */
      ttl?: number;
    }
  ): Promise<T> {
    const key = this.buildCacheKey(keyParams);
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

  /**
   * Return remaining TTL of a key.
   * By default, returns null for non-existent or non-expiring keys.
   *
   * Raw TTL values (if disableResponseFilter is true):
   * -1: Key exists but has no expiry.
   * -2: Key does not exist.
   */
  async getTtl(
    keyParams: CacheParam,
    options?: { disableResponseFilter?: boolean }
  ): Promise<number | null> {
    const key = this.buildCacheKey(keyParams);
    let ttl: number | undefined | null;
    try {
      ttl = await this.cacheManager.ttl(key);
    } catch (error) {
      this.warn("ttl", key, error);
      return null;
    }
    if (!options?.disableResponseFilter && [-1, -2].includes(ttl || -2)) {
      return null;
    }
    return ttl ?? null;
  }

  /**
   * Helper to construct cache key with prefix and arguments.
   */
  private buildCacheKey(keyParams: CacheParam): string {
    const prefix = this.configService.get("app.prefix", { infer: true });
    const cacheKey = util.format(
      `${prefix}:${CacheKey[keyParams.key]}`,
      ...(keyParams.args ?? [])
    );
    return cacheKey;
  }

  private warn(operation: string, key: string, error: unknown): void {
    this.logger.warn(
      `Cache ${operation} failed for "${key}", continuing without cache: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }
}
