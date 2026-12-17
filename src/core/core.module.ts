import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { GracefulShutdownModule } from "@tygra/nestjs-graceful-shutdown";

import { resolveEnvFilePath } from "~/common/utils/load-env.js";
import { appConfig } from "~/configs/app.config.js";
import { authConfig } from "~/configs/auth.config.js";
import { cacheConfig } from "~/configs/cache.config.js";
import { databaseConfig } from "~/configs/database.config.js";
import { emailConfig } from "~/configs/email.config.js";
import { observabilityConfig } from "~/configs/observability.config.js";
import { queueConfig } from "~/configs/queue.config.js";
import { ratelimiterConfig } from "~/configs/ratelimiter.config.js";
import { redisConfig } from "~/configs/redis.config.js";

import { CacheModule } from "./cache/cache.module.js";
import { DatabaseModule } from "./database/database.module.js";
import { EmailModule } from "./email/email.module.js";
import { HttpContextModule } from "./http-context/http-context.module.js";
import { InternationalizationModule } from "./internationalization/internationalization.module.js";
import { ObservabilityModule } from "./observability/observability.module.js";
import { shutdownTelemetry } from "./observability/opentelemetry.js";
import { QueueModule } from "./queue/queue.module.js";
import { RatelimiterModule } from "./ratelimiter/ratelimiter.module.js";

@Module({
  imports: [
    GracefulShutdownModule.forRoot({
      // Runs after in-flight requests have drained and the app is closing:
      // the right moment to flush buffered telemetry (spans, metrics).
      cleanup: async () => {
        await shutdownTelemetry();
      },
    }),
    ConfigModule.forRoot({
      load: [
        appConfig,
        databaseConfig,
        redisConfig,
        cacheConfig,
        ratelimiterConfig,
        emailConfig,
        authConfig,
        queueConfig,
        observabilityConfig,
      ],
      envFilePath: resolveEnvFilePath(),
      expandVariables: true,
      skipProcessEnv: true,
      cache: true,
      isGlobal: true,
    }),
    InternationalizationModule,
    DatabaseModule,
    CacheModule,
    RatelimiterModule,
    QueueModule,
    HttpContextModule.forRoot(),
    ObservabilityModule,
    EmailModule,
  ],
})
export class CoreModule {}
