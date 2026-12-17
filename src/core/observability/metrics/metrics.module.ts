import {
  Global,
  type MiddlewareConsumer,
  Module,
  type NestModule,
  RequestMethod,
} from "@nestjs/common";

import { ActiveRequestsMiddleware } from "./active-requests.middleware.js";
import { MetricsServer } from "./metrics.server.js";
import { MetricsService } from "./metrics.service.js";

/**
 * Metrics for the whole app.
 *
 * Most signals come from the instrumentations started in opentelemetry.ts
 * (HTTP request duration per route and status, Postgres, Node.js runtime,
 * process CPU/memory) and from BullMQ's telemetry (queue depth, job
 * duration, failures). This module adds the in-flight request gauge, the
 * Prometheus listener, and `MetricsService` for your own business metrics.
 */
@Global()
@Module({
  providers: [MetricsService, MetricsServer],
  exports: [MetricsService],
})
export class MetricsModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(ActiveRequestsMiddleware)
      .forRoutes({ path: "{/*splat}", method: RequestMethod.ALL });
  }
}
