import { Module } from "@nestjs/common";

import { LoggerModule } from "./logger/logger.module.js";
import { MetricsModule } from "./metrics/metrics.module.js";
import { TracingModule } from "./tracing/tracing.module.js";

/**
 * The three pillars, wired together by shared ids:
 *
 * - logs     (logger/)   pino JSON with request_id, correlation_id, trace_id, span_id
 * - traces   (tracing/)  business spans, route templates, ids on the server span
 * - metrics  (metrics/)  app metrics + a Prometheus listener
 *
 * The OpenTelemetry SDK itself starts earlier, in main.ts (opentelemetry.ts).
 * Request/correlation ids are resolved in ../http-context and ./context; no
 * module-order dependency exists between them.
 */
@Module({
  imports: [LoggerModule, TracingModule, MetricsModule],
})
export class ObservabilityModule {}
