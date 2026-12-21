import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { seconds, ThrottlerModule } from "@nestjs/throttler";
import { RedisModule, RedisToken } from "@nestjs-redis/client";
import { RedisThrottlerStorage } from "@nestjs-redis/throttler-storage";

import { REDIS_RATELIMITER_CONN } from "~/common/constants/redis.js";
import { redisUrlForDb } from "~/common/utils/redis-url.js";
import type { Configurations } from "~/configs/configurations.js";
import { ratelimiterConfig } from "~/configs/ratelimiter.config.js";
import { redisConfig } from "~/configs/redis.config.js";

import { FailOpenThrottlerGuard } from "./fail-open-throttler.guard.js";

@Module({
  imports: [
    RedisModule.forRootAsync({
      connectionName: REDIS_RATELIMITER_CONN,
      isGlobal: true,
      inject: [ratelimiterConfig.KEY, redisConfig.KEY],
      useFactory: (
        ratelimiterConfigs: Configurations["ratelimiter"],
        redisConfigs: Configurations["redis"]
      ) => ({
        options: {
          url: redisUrlForDb(redisConfigs.url, ratelimiterConfigs.ratelimitDB),
          // Fail fast while Redis is unreachable instead of queueing the
          // command until the connection returns (which made every request
          // hang for seconds during an outage).
          disableOfflineQueue: true,
        },
      }),
    }),
    ThrottlerModule.forRootAsync({
      imports: [],
      inject: [ratelimiterConfig.KEY, RedisToken(REDIS_RATELIMITER_CONN)],
      useFactory: (
        ratelimiterConfigs: Configurations["ratelimiter"],
        redisClient: ConstructorParameters<typeof RedisThrottlerStorage>[0]
      ) => ({
        storage: new RedisThrottlerStorage(redisClient),
        throttlers: [
          {
            skipIf: () => !ratelimiterConfigs.enabled,
            ttl: seconds(ratelimiterConfigs.ttl),
            limit: ratelimiterConfigs.limit,
            blockDuration: seconds(ratelimiterConfigs.blockDuration),
          },
        ],
      }),
    }),
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: FailOpenThrottlerGuard,
    },
  ],
})
export class RatelimiterModule {}
