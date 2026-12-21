import { BullModule } from "@nestjs/bullmq";
import { Global, Module } from "@nestjs/common";
import { BullMQOtel } from "bullmq-otel";

import { redisConnectionOptions } from "~/common/utils/redis-url.js";
import type { Configurations } from "~/configs/configurations.js";
import { queueConfig } from "~/configs/queue.config.js";
import { redisConfig } from "~/configs/redis.config.js";

/**
 * Shared BullMQ connection (host/port/credentials from REDIS_URL, database
 * from QUEUE_DB, key prefix from QUEUE_PREFIX) and its OpenTelemetry hooks.
 * Individual queues register themselves with `BullModule.registerQueue(...)` in the module that owns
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
        connection: redisConnectionOptions(redisConfigs.url, queueConfigs.db),
        prefix: queueConfigs.prefix,
        // Producer/consumer spans linked to the enqueuing request, plus queue
        // depth, job duration and failure metrics (bullmq.*). Uses the global
        // providers: a no-op when the OpenTelemetry SDK is disabled.
        telemetry: new BullMQOtel({
          tracerName: "bullmq",
          meterName: "bullmq",
          enableMetrics: true,
        }),
      }),
    }),
  ],
  exports: [BullModule],
})
export class QueueModule {}
