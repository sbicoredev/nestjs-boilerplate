// NOTE: this side-effect import must stay first — it loads .env before the
// OpenTelemetry packages below read their OTEL_* variables.
import "~/common/utils/load-env.side-effect.js";

import { getNodeAutoInstrumentations } from "@opentelemetry/auto-instrumentations-node";
import {
  CompositePropagator,
  W3CBaggagePropagator,
  W3CTraceContextPropagator,
} from "@opentelemetry/core";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-proto";
import { PrometheusExporter } from "@opentelemetry/exporter-prometheus";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-proto";
import {
  defaultResource,
  resourceFromAttributes,
} from "@opentelemetry/resources";
import { PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { BatchSpanProcessor } from "@opentelemetry/sdk-trace";

import { readBooleanEnv } from "~/common/utils/parse-boolean.js";

import { CorrelationIdPropagator } from "./context/correlation-id.propagator.js";
import {
  applyTelemetryEnvDefaults,
  buildInstrumentationConfig,
  hasOtlpEndpoint,
  isDeployedEnvironment,
  isExporterDisabled,
  NoiseFilteringSpanProcessor,
} from "./telemetry-config.js";

const SHUTDOWN_TIMEOUT_MS = 10_000;
const ATTRIBUTE_VALUE_LENGTH_LIMIT = 4096;

const env = applyTelemetryEnvDefaults(process.env);
const deployed = isDeployedEnvironment(env);

/** Structured line for the (rare) messages emitted before Nest's logger exists. */
function bootLog(level: "warn" | "error", message: string, error?: unknown) {
  process.stderr.write(
    `${JSON.stringify({
      level,
      time: new Date().toISOString(),
      context: "Telemetry",
      msg: message,
      ...(error instanceof Error
        ? {
            err: {
              type: error.name,
              message: error.message,
              stack: error.stack,
            },
          }
        : {}),
    })}\n`
  );
}

if (
  deployed &&
  env.OTEL_SDK_DISABLED !== "true" &&
  !hasOtlpEndpoint(env) &&
  !isExporterDisabled(env, "OTEL_TRACES_EXPORTER")
) {
  bootLog(
    "warn",
    "OTEL_EXPORTER_OTLP_ENDPOINT is not set: telemetry is sent to http://localhost:4318, which is not a collector in a deployed environment. Set it, or OTEL_TRACES_EXPORTER=none / OTEL_METRICS_EXPORTER=none."
  );
}

const metricsEnabled = readBooleanEnv(env, "METRICS_ENABLED", true);

/**
 * Pull-based metrics for Prometheus. The exporter is a metric reader of the
 * same SDK, so it sees exactly the same instruments as the OTLP push. It
 * never opens a port itself (`preventServerStart`): the MetricsModule serves
 * it on a dedicated, optionally authenticated listener.
 */
export const prometheusExporter: PrometheusExporter | undefined =
  metricsEnabled && env.OTEL_SDK_DISABLED !== "true"
    ? new PrometheusExporter({ preventServerStart: true })
    : undefined;

const metricReaders = [
  ...(isExporterDisabled(env, "OTEL_METRICS_EXPORTER")
    ? []
    : [
        new PeriodicExportingMetricReader({
          exporter: new OTLPMetricExporter(),
        }),
      ]),
  ...(prometheusExporter ? [prometheusExporter] : []),
];

const spanProcessors = isExporterDisabled(env, "OTEL_TRACES_EXPORTER")
  ? []
  : [
      new NoiseFilteringSpanProcessor(
        new BatchSpanProcessor({
          exporter: new OTLPTraceExporter(),
          // Standard OTEL_BSP_* variables apply; only the dev delay is ours
          // so spans show up quickly in the local dashboard.
          ...(deployed || env.OTEL_BSP_SCHEDULE_DELAY
            ? {}
            : { scheduledDelayMillis: 1000 }),
        })
      ),
    ];

export const sdk = new NodeSDK({
  resource: defaultResource().merge(
    resourceFromAttributes({
      "service.name": env.OTEL_SERVICE_NAME ?? env.APP_PREFIX ?? "nestjs-app",
      ...(env.APP_VERSION ? { "service.version": env.APP_VERSION } : {}),
      "deployment.environment.name": env.NODE_ENV ?? "development",
    })
  ),
  textMapPropagator: new CompositePropagator({
    propagators: [
      new W3CTraceContextPropagator(),
      new W3CBaggagePropagator(),
      new CorrelationIdPropagator(),
    ],
  }),
  // Bound memory per span (long error messages, SQL text).
  spanLimits: { attributeValueLengthLimit: ATTRIBUTE_VALUE_LENGTH_LIMIT },
  spanProcessors,
  metricReaders,
  instrumentations: [getNodeAutoInstrumentations(buildInstrumentationConfig())],
});

let started = false;

/** Starts the SDK. Call before the Nest app is created to capture everything. */
export function startTelemetry(): void {
  if (started || env.OTEL_SDK_DISABLED === "true") {
    return;
  }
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
      bootLog(
        "error",
        `OpenTelemetry SDK did not shut down within ${SHUTDOWN_TIMEOUT_MS}ms; continuing`
      );
      resolve();
    }, SHUTDOWN_TIMEOUT_MS);
    timer.unref();
  });

  try {
    await Promise.race([sdk.shutdown(), timeout]);
  } catch (error) {
    bootLog("error", "Error during OpenTelemetry SDK shutdown", error);
  } finally {
    clearTimeout(timer);
  }
}
