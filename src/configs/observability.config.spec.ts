import "reflect-metadata";

import { describe, expect, it } from "vitest";

import { validatedConfig } from "~/common/utils/validate-config.js";

import { ObservabilityConfig } from "./observability.config.js";

const CONFIG_VALIDATION_FAILED = /Configuration validation failed/u;

describe("ObservabilityConfig", () => {
  it("applies defaults", () => {
    expect(validatedConfig({}, ObservabilityConfig)).toMatchObject({
      metricsEnabled: true,
      metricsHost: "0.0.0.0",
      metricsPort: 9464,
      metricsPath: "/metrics",
    });
  });

  it("parses overrides", () => {
    expect(
      validatedConfig(
        {
          METRICS_ENABLED: "false",
          METRICS_PORT: "9100",
          METRICS_PATH: "/m",
          METRICS_AUTH_TOKEN: "0123456789abcdef",
        },
        ObservabilityConfig
      )
    ).toMatchObject({
      metricsEnabled: false,
      metricsPort: 9100,
      metricsPath: "/m",
      metricsAuthToken: "0123456789abcdef",
    });
  });

  it("rejects a short token, a bad path and a bad port", () => {
    for (const env of [
      { METRICS_AUTH_TOKEN: "short" },
      { METRICS_PATH: "metrics" },
      { METRICS_PORT: "70000" },
    ]) {
      expect(() => validatedConfig(env, ObservabilityConfig)).toThrow(
        CONFIG_VALIDATION_FAILED
      );
    }
  });
});
