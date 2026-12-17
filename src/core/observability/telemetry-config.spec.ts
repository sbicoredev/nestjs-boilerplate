import { SpanKind } from "@opentelemetry/api";
import { describe, expect, it, vi } from "vitest";

import {
  applyTelemetryEnvDefaults,
  buildInstrumentationConfig,
  hasOtlpEndpoint,
  isBackgroundNoiseSpan,
  isDeployedEnvironment,
  isExporterDisabled,
  NoiseFilteringSpanProcessor,
  redisStatementSerializer,
  shouldIgnoreIncomingRequest,
} from "./telemetry-config.js";

describe("applyTelemetryEnvDefaults", () => {
  it("samples 10% of traces in production and staging, parent-based", () => {
    for (const NODE_ENV of ["production", "staging"]) {
      const env = applyTelemetryEnvDefaults({ NODE_ENV });
      expect(env.OTEL_TRACES_SAMPLER).toBe("parentbased_traceidratio");
      expect(env.OTEL_TRACES_SAMPLER_ARG).toBe("0.1");
      expect(env.OTEL_EXPORTER_OTLP_COMPRESSION).toBe("gzip");
      expect(env.OTEL_METRIC_EXPORT_INTERVAL).toBe("30000");
    }
  });

  it("leaves sampling at the SDK default (everything) in development", () => {
    const env = applyTelemetryEnvDefaults({ NODE_ENV: "development" });
    expect(env.OTEL_TRACES_SAMPLER).toBeUndefined();
    expect(env.OTEL_EXPORTER_OTLP_COMPRESSION).toBeUndefined();
    expect(env.OTEL_METRIC_EXPORT_INTERVAL).toBe("5000");
  });

  it("never overrides what the operator set", () => {
    const env = applyTelemetryEnvDefaults({
      NODE_ENV: "production",
      OTEL_TRACES_SAMPLER: "always_on",
      OTEL_TRACES_SAMPLER_ARG: "1",
      OTEL_NODE_ENABLED_INSTRUMENTATIONS: "http",
      OTEL_LOGS_EXPORTER: "console",
    });
    expect(env.OTEL_TRACES_SAMPLER).toBe("always_on");
    expect(env.OTEL_TRACES_SAMPLER_ARG).toBe("1");
    expect(env.OTEL_NODE_ENABLED_INSTRUMENTATIONS).toBe("http");
    expect(env.OTEL_LOGS_EXPORTER).toBe("console");
  });

  it("exports logs over OTLP only for APP_LOG_SERVICE=opentelemetry", () => {
    expect(applyTelemetryEnvDefaults({}).OTEL_LOGS_EXPORTER).toBe("none");
    expect(
      applyTelemetryEnvDefaults({ APP_LOG_SERVICE: "json" }).OTEL_LOGS_EXPORTER
    ).toBe("none");
    const env = applyTelemetryEnvDefaults({
      APP_LOG_SERVICE: "opentelemetry",
    });
    expect(env.OTEL_LOGS_EXPORTER).toBe("otlp");
    expect(env.OTEL_NODE_ENABLED_INSTRUMENTATIONS).toContain("pino");
  });

  it("uses an instrumentation allow-list without noisy or unsupported ones", () => {
    const list = (
      applyTelemetryEnvDefaults({}).OTEL_NODE_ENABLED_INSTRUMENTATIONS ?? ""
    ).split(",");
    expect(list).toEqual(
      expect.arrayContaining(["http", "pg", "ioredis", "redis", "runtime-node"])
    );
    for (const noisy of [
      "net",
      "dns",
      "fs",
      "router",
      "express",
      "nestjs-core",
      "pino",
    ]) {
      expect(list).not.toContain(noisy);
    }
  });

  it("does not collect the process command line", () => {
    expect(
      applyTelemetryEnvDefaults({}).OTEL_NODE_RESOURCE_DETECTORS
    ).not.toContain("process");
  });
});

describe("environment helpers", () => {
  it("detects deployed environments", () => {
    expect(isDeployedEnvironment({ NODE_ENV: "staging" })).toBe(true);
    expect(isDeployedEnvironment({ NODE_ENV: "development" })).toBe(false);
  });

  it("reads exporter and endpoint settings", () => {
    expect(
      isExporterDisabled(
        { OTEL_TRACES_EXPORTER: "none" },
        "OTEL_TRACES_EXPORTER"
      )
    ).toBe(true);
    expect(
      isExporterDisabled(
        { OTEL_TRACES_EXPORTER: "otlp" },
        "OTEL_TRACES_EXPORTER"
      )
    ).toBe(false);
    expect(hasOtlpEndpoint({})).toBe(false);
    expect(
      hasOtlpEndpoint({ OTEL_EXPORTER_OTLP_ENDPOINT: "http://c:4318" })
    ).toBe(true);
  });
});

describe("shouldIgnoreIncomingRequest", () => {
  const req = (url: string, method = "GET", headers = {}) => ({
    url,
    method,
    headers,
  });

  it("ignores probes, scrapes and favicon, with or without a query", () => {
    for (const url of [
      "/health",
      "/livez",
      "/readyz",
      "/metrics?x=1",
      "/favicon.ico",
    ]) {
      expect(shouldIgnoreIncomingRequest(req(url))).toBe(true);
    }
  });

  it("ignores CORS preflights only", () => {
    expect(
      shouldIgnoreIncomingRequest(
        req("/api/todos", "OPTIONS", {
          "access-control-request-method": "POST",
        })
      )
    ).toBe(true);
    expect(shouldIgnoreIncomingRequest(req("/api/todos", "OPTIONS"))).toBe(
      false
    );
    expect(shouldIgnoreIncomingRequest(req("/api/todos"))).toBe(false);
  });
});

describe("instrumentation config", () => {
  it("records Redis commands by name only (no job payloads in spans)", () => {
    expect(redisStatementSerializer("evalsha")).toBe("EVALSHA");
    const config = buildInstrumentationConfig();
    expect(
      config["@opentelemetry/instrumentation-ioredis"].dbStatementSerializer
    ).toBe(redisStatementSerializer);
    expect(
      config["@opentelemetry/instrumentation-redis"].requireParentSpan
    ).toBe(true);
  });

  it("redacts secrets in query strings recorded on HTTP spans", () => {
    const http =
      buildInstrumentationConfig()["@opentelemetry/instrumentation-http"];
    expect(http.redactedQueryParamsServer).toEqual(
      expect.arrayContaining(["token", "access_token", "password", "code"])
    );
  });

  it("limits host metrics to process CPU and memory", () => {
    expect(
      buildInstrumentationConfig()[
        "@opentelemetry/instrumentation-host-metrics"
      ].metricGroups
    ).toEqual(["process.cpu", "process.memory"]);
  });
});

describe("background noise filter", () => {
  const span = (scope: string, kind: SpanKind, parent?: object) =>
    ({
      instrumentationScope: { name: scope },
      kind,
      parentSpanContext: parent,
    }) as never;

  it("flags only parentless INTERNAL BullMQ spans", () => {
    expect(isBackgroundNoiseSpan(span("bullmq", SpanKind.INTERNAL))).toBe(true);
    expect(isBackgroundNoiseSpan(span("bullmq", SpanKind.INTERNAL, {}))).toBe(
      false
    );
    expect(isBackgroundNoiseSpan(span("bullmq", SpanKind.CONSUMER))).toBe(
      false
    );
    expect(isBackgroundNoiseSpan(span("pg", SpanKind.INTERNAL))).toBe(false);
  });

  it("forwards everything else and delegates lifecycle calls", async () => {
    const inner = {
      onStart: vi.fn(),
      onEnd: vi.fn(),
      forceFlush: vi.fn().mockResolvedValue(undefined),
      shutdown: vi.fn().mockResolvedValue(undefined),
    };
    const processor = new NoiseFilteringSpanProcessor(inner);

    processor.onEnd(span("bullmq", SpanKind.INTERNAL));
    expect(inner.onEnd).not.toHaveBeenCalled();
    processor.onEnd(span("pg", SpanKind.CLIENT));
    expect(inner.onEnd).toHaveBeenCalledOnce();

    processor.onStart({} as never, {} as never);
    await processor.forceFlush();
    await processor.shutdown();
    expect(inner.onStart).toHaveBeenCalledOnce();
    expect(inner.forceFlush).toHaveBeenCalledOnce();
    expect(inner.shutdown).toHaveBeenCalledOnce();
  });
});
