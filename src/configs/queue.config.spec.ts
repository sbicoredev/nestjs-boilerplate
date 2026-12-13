import "reflect-metadata";

import { describe, expect, it } from "vitest";

import { validatedConfig } from "~/common/utils/validate-config.js";

import { QueueConfig } from "./queue.config.js";

const CONFIG_VALIDATION_FAILED = /Configuration validation failed/u;

describe("QueueConfig", () => {
  it("applies defaults", () => {
    const config = validatedConfig({}, QueueConfig);
    expect(config).toMatchObject({
      db: 2,
      prefix: "bull",
      workerEnabled: true,
      concurrency: 5,
    });
  });

  it("parses QUEUE_WORKER_ENABLED=false", () => {
    expect(
      validatedConfig({ QUEUE_WORKER_ENABLED: "false" }, QueueConfig)
        .workerEnabled
    ).toBe(false);
  });

  it("rejects out-of-range values", () => {
    expect(() => validatedConfig({ QUEUE_DB: "101" }, QueueConfig)).toThrow(
      CONFIG_VALIDATION_FAILED
    );
    expect(() =>
      validatedConfig({ QUEUE_CONCURRENCY: "0" }, QueueConfig)
    ).toThrow(CONFIG_VALIDATION_FAILED);
    expect(() => validatedConfig({ QUEUE_PREFIX: "" }, QueueConfig)).toThrow(
      CONFIG_VALIDATION_FAILED
    );
  });
});
