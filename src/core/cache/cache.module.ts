import { createKeyv, Keyv } from "@keyv/redis";
import { CacheModule as NestCacheModule } from "@nestjs/cache-manager";
import { Global, Module } from "@nestjs/common";
import { CacheableMemory } from "cacheable";

import { redisUrlForDb } from "~/common/utils/redis-url.js";
import { cacheConfig } from "~/configs/cache.config.js";
import type { Configurations } from "~/configs/configurations.js";
import { redisConfig } from "~/configs/redis.config.js";

import { CacheService } from "./cache.service.js";

/**
 * Module that provides a two-level caching system.
 *
 * Level 1 - In-Memory Cache (CacheableMemory)
 * Level 2 - Redis Cache
 *
 * The opt-in HttpCacheInterceptor (nothing is cached over HTTP unless a
 * route is decorated with `@HttpCache()`) is registered in AppModule, next
 * to ClassSerializerInterceptor, because their relative order matters.
 *
 * NOTE: cache-manager 7 is built on Keyv 5, so `@keyv/redis` must stay on
 * 5.x. With 6.x (Keyv 6) `wrap()` silently never hits the cache.
 */
@Global()
@Module({
  imports: [
    NestCacheModule.registerAsync({
      isGlobal: true,
      inject: [cacheConfig.KEY, redisConfig.KEY],
      useFactory: (
        cacheConfigs: Configurations["cache"],
        redisConfigs: Configurations["redis"]
      ) => ({
        ttl: cacheConfigs.ttl * 1000, // Convert seconds to milliseconds
        stores: [
          new Keyv({
            store: new CacheableMemory({
              ttl: cacheConfigs.ttl * 1000, // Convert seconds to milliseconds
              lruSize: cacheConfigs.lruSize,
            }),
          }),
          createKeyv(
            {
              url: redisUrlForDb(redisConfigs.url, cacheConfigs.cacheDB),
              // Fail fast while Redis is unreachable rather than queueing
              // commands; CacheService is fail-open and treats it as a miss.
              disableOfflineQueue: true,
            },
            {
              throwOnConnectError: true,
              throwOnErrors: true,
              connectionTimeout: redisConfigs.connectTimeout * 1000,
            }
          ),
        ],
      }),
    }),
  ],
  providers: [CacheService],
  exports: [CacheService],
})
export class CacheModule {}
