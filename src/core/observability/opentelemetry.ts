// NOTE: this side-effect import must stay first — it loads .env before the
// OpenTelemetry packages below read their OTEL_* variables.
import "~/common/utils/load-env.side-effect.js";

import { getNodeAutoInstrumentations } from "@opentelemetry/auto-instrumentations-node";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-proto";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-proto";
import { PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { BatchSpanProcessor } from "@opentelemetry/sdk-trace";

const isProduction = process.env.NODE_ENV === "production";

/** Paths that are never worth a span: probes, scrapes and browser noise. */
const IGNORED_PATHS = new Set([
  "/health",
  "/livez",
  "/readyz",
  "/metrics",
  "/favicon.ico",
]);
const SHUTDOWN_TIMEOUT_MS = 10_000;

export const sdk = new NodeSDK({
  spanProcessors: [
    new BatchSpanProcessor({
      exporter: new OTLPTraceExporter(),
      maxQueueSize: isProduction ? 1000 : 50,
      maxExportBatchSize: isProduction ? 200 : 50,
      exportTimeoutMillis: isProduction ? 5000 : 2000,
      scheduledDelayMillis: isProduction ? 2000 : 1000,
    }),
  ],
  metricReaders: [
    // Push Model - OTEL natively recommend
    new PeriodicExportingMetricReader({
      exporter: new OTLPMetricExporter(),
      exportIntervalMillis: isProduction ? 5000 : 2000,
    }),
  ],
  instrumentations: [
    getNodeAutoInstrumentations({
      // Disable high-volume instrumentation in production
      "@opentelemetry/instrumentation-fs": { enabled: false },
      "@opentelemetry/instrumentation-dns": { enabled: false },

      "@opentelemetry/instrumentation-http": {
        enabled: true,
        ignoreIncomingRequestHook: (req) => {
          const path = (req.url ?? "").split("?")[0] ?? "";
          return IGNORED_PATHS.has(path);
        },
      },
    }),
  ],
});

let started = false;

/** Starts the SDK. Call before the Nest app is created to capture everything. */
export function startTelemetry(): void {
  sdk.start();
  started = true;
}

/**
 * Flushes and stops the SDK. Called from the graceful-shutdown `cleanup`
 * hook (see CoreModule) *after* in-flight requests have drained.
 *
 * This file deliberately registers no SIGTERM/SIGINT handlers and never
 * calls process.exit(): a handler that exits would kill in-flight requests
 * before Nest's own shutdown sequence could finish them.
 */
export async function shutdownTelemetry(): Promise<void> {
  if (!started) {
    return;
  }
  started = false;

  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      console.error(
        `OpenTelemetry SDK did not shut down within ${SHUTDOWN_TIMEOUT_MS}ms; continuing`
      );
      resolve();
    }, SHUTDOWN_TIMEOUT_MS);
    timer.unref();
  });

  try {
    await Promise.race([sdk.shutdown(), timeout]);
  } catch (error) {
    console.error("Error during OpenTelemetry SDK shutdown:", error);
  } finally {
    clearTimeout(timer);
  }
}
