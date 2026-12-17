import type { IncomingMessage } from "node:http";

import { SpanKind } from "@opentelemetry/api";
import type {
  ReadableSpan,
  Span,
  SpanProcessor,
} from "@opentelemetry/sdk-trace";

import {
  PROBE_PATHS,
  SENSITIVE_QUERY_PARAMS,
} from "./observability.constants.js";

type Env = Record<string, string | undefined>;

/** staging and production both run real traffic: they get production defaults. */
export function isDeployedEnvironment(env: Env): boolean {
  return env.NODE_ENV === "production" || env.NODE_ENV === "staging";
}

/**
 * Fills in `OTEL_*` variables the operator did not set, using safe defaults.
 * Real environment variables always win, so every default below can be
 * overridden at deploy time without a rebuild.
 *
 * Mutates and returns `env` (process.env in production, a plain object in
 * tests).
 */
export function applyTelemetryEnvDefaults(env: Env): Env {
  const deployed = isDeployedEnvironment(env);
  const logsViaOtlp = env.APP_LOG_SERVICE === "opentelemetry";

  // Head sampling. Recording every trace is the SDK default; on a busy
  // service that is the single biggest telemetry cost. Parent-based keeps a
  // trace whole across services. Tail-sample errors/slow traces in the
  // Collector (docs/operations/observability.md).
  if (deployed && !env.OTEL_TRACES_SAMPLER) {
    env.OTEL_TRACES_SAMPLER = "parentbased_traceidratio";
    env.OTEL_TRACES_SAMPLER_ARG ??= "0.1";
  }

  // gzip shrinks OTLP payloads by ~10x for a negligible CPU cost.
  if (deployed) {
    env.OTEL_EXPORTER_OTLP_COMPRESSION ??= "gzip";
  }

  // Metrics: OTel's default is 60s. 30s in deployments matches typical
  // scrape intervals; 5s locally so dashboards feel live.
  env.OTEL_METRIC_EXPORT_INTERVAL ??= deployed ? "30000" : "5000";

  // Logs go to stdout. They are shipped over OTLP only when asked to
  // (APP_LOG_SERVICE=opentelemetry); otherwise the SDK must not also export
  // them, which would duplicate every line.
  env.OTEL_LOGS_EXPORTER ??= logsViaOtlp ? "otlp" : "none";

  // The `process` detector records the full command line, which can contain
  // secrets passed as arguments, plus the OS user and binary path.
  env.OTEL_NODE_RESOURCE_DETECTORS ??= "env,host,os,serviceinstance";

  // Allow-list of instrumentations, instead of the ~40 the auto package
  // enables: fewer patched modules at startup and no noise spans.
  //   http, undici      inbound/outbound HTTP (+ http.server.request.duration)
  //   pg                PostgreSQL queries and pool metrics
  //   ioredis, redis    Redis (BullMQ uses ioredis; cache/rate limit use redis)
  //   runtime-node      event loop, GC and heap metrics
  //   host-metrics      process CPU and memory (restricted below)
  //   pino              only to ship logs over OTLP
  // Left out on purpose: net/dns/fs (one span per socket/lookup/file read),
  // router/express (a span per middleware, ~10 per request) and nestjs-core
  // (does not support NestJS 12 at all: its range is <12).
  env.OTEL_NODE_ENABLED_INSTRUMENTATIONS ??= [
    "http",
    "undici",
    "pg",
    "ioredis",
    "redis",
    "runtime-node",
    "host-metrics",
    ...(logsViaOtlp ? ["pino"] : []),
  ].join(",");

  return env;
}

/** True when the operator asked for no OTLP export of this signal. */
export function isExporterDisabled(
  env: Env,
  variable: "OTEL_TRACES_EXPORTER" | "OTEL_METRICS_EXPORTER"
): boolean {
  return (env[variable] ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .includes("none");
}

/** True when any OTLP endpoint is configured explicitly. */
export function hasOtlpEndpoint(env: Env): boolean {
  return Boolean(
    env.OTEL_EXPORTER_OTLP_ENDPOINT ||
      env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT ||
      env.OTEL_EXPORTER_OTLP_METRICS_ENDPOINT
  );
}

/**
 * Inbound requests that must not produce a span or an HTTP metric: probes,
 * scrapes, favicon, and CORS preflights.
 */
export function shouldIgnoreIncomingRequest(
  req: Pick<IncomingMessage, "url" | "method" | "headers">
): boolean {
  const path = (req.url ?? "").split("?")[0] ?? "";
  if (PROBE_PATHS.has(path)) {
    return true;
  }
  return (
    req.method === "OPTIONS" &&
    req.headers["access-control-request-method"] !== undefined
  );
}

/**
 * Redis commands are recorded by name only. The default serializer includes
 * the arguments, and for BullMQ's `EVALSHA` those are the whole job payload:
 * recipient email addresses and one-time-token links ended up in
 * `db.query.text`.
 */
export function redisStatementSerializer(command: string): string {
  return command.toUpperCase();
}

/** Config for `getNodeAutoInstrumentations()`. */
export function buildInstrumentationConfig() {
  const redactedQueryParams = [...SENSITIVE_QUERY_PARAMS];
  return {
    "@opentelemetry/instrumentation-http": {
      ignoreIncomingRequestHook: shouldIgnoreIncomingRequest,
      redactedQueryParams,
      redactedQueryParamsServer: redactedQueryParams,
    },
    "@opentelemetry/instrumentation-pg": {
      // Pool connects are noise; query spans and pool metrics are kept.
      ignoreConnectSpans: true,
      // No orphan root traces from startup/background queries.
      requireParentSpan: true,
    },
    "@opentelemetry/instrumentation-ioredis": {
      dbStatementSerializer: redisStatementSerializer,
      requireParentSpan: true,
    },
    "@opentelemetry/instrumentation-redis": {
      dbStatementSerializer: redisStatementSerializer,
      requireParentSpan: true,
    },
    // In a container the host-wide system.* metrics describe the node, not
    // this service. Process CPU and memory are what matter.
    "@opentelemetry/instrumentation-host-metrics": {
      metricGroups: ["process.cpu", "process.memory"],
    },
    "@opentelemetry/instrumentation-pino": {
      // Our own mixin (logger/log-context.ts) adds the ids; this
      // instrumentation is only used to ship logs when OTLP logs are on.
      disableLogCorrelation: true,
    },
  };
}

/**
 * BullMQ wraps its own housekeeping (stalled-job checks, lock extension) in
 * INTERNAL spans with no parent, so an idle worker produces a steady stream
 * of one-span "traces" named `extendLocks email`. They carry no information
 * about your jobs; job processing (`process <queue>`, CONSUMER) and its child
 * spans are untouched.
 */
export function isBackgroundNoiseSpan(
  span: Pick<
    ReadableSpan,
    "instrumentationScope" | "kind" | "parentSpanContext"
  >
): boolean {
  return (
    span.instrumentationScope.name === "bullmq" &&
    span.kind === SpanKind.INTERNAL &&
    !span.parentSpanContext
  );
}

/** Drops noise spans before they reach the wrapped processor (and exporter). */
export class NoiseFilteringSpanProcessor implements SpanProcessor {
  constructor(private readonly inner: SpanProcessor) {}

  onStart(span: Span, parentContext: Parameters<SpanProcessor["onStart"]>[1]) {
    this.inner.onStart(span, parentContext);
  }

  onEnd(span: ReadableSpan): void {
    if (!isBackgroundNoiseSpan(span)) {
      this.inner.onEnd(span);
    }
  }

  forceFlush(): Promise<void> {
    return this.inner.forceFlush();
  }

  shutdown(): Promise<void> {
    return this.inner.shutdown();
  }
}
