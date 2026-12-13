import { BullModule } from "@nestjs/bullmq";
import { Global, Module } from "@nestjs/common";

import type { Configurations } from "~/common/types.js";
import { queueConfig } from "~/configs/queue.config.js";
import { redisConfig } from "~/configs/redis.config.js";

import { parseRedisUrl } from "./parse-redis-url.js";

/**
 * Shared BullMQ connection (host/port/credentials from REDIS_URL, database
 * from QUEUE_DB, key prefix from QUEUE_PREFIX). Individual queues register
 * themselves with `BullModule.registerQueue(...)` in the module that owns
 * them (see core/email).
 */
@Global()
@Module({
  imports: [
    BullModule.forRootAsync({
      inject: [queueConfig.KEY, redisConfig.KEY],
      useFactory: (
        queueConfigs: Configurations["queue"],
        redisConfigs: Configurations["redis"]
      ) => ({
        connection: parseRedisUrl(redisConfigs.url, queueConfigs.db),
        prefix: queueConfigs.prefix,
      }),
    }),
  ],
  exports: [BullModule],
})
export class QueueModule {}
