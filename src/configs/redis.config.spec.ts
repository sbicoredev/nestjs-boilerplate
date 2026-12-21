import "reflect-metadata";

import { afterEach, describe, expect, it } from "vitest";

import { validatedConfig } from "~/common/utils/validate-config.js";

import { RedisConfig, redisConfig } from "./redis.config.js";

const CONFIG_VALIDATION_FAILED = /Configuration validation failed/u;

describe("RedisConfig", () => {
  const baseEnv = { REDIS_URL: "redis://localhost:6379" };

  it("applies the documented default connect timeout", () => {
    const config = validatedConfig(baseEnv, RedisConfig);
    expect(config.connectTimeout).toBe(10);
  });

  it("has no default for REDIS_URL, so it's genuinely required", () => {
    expect(() => validatedConfig({}, RedisConfig)).toThrow(
      CONFIG_VALIDATION_FAILED
    );
  });

  it("accepts a custom REDIS_CONNECT_TIMEOUT within range", () => {
    const config = validatedConfig(
      { ...baseEnv, REDIS_CONNECT_TIMEOUT: "30" },
      RedisConfig
    );
    expect(config.connectTimeout).toBe(30);
  });

  it("rejects REDIS_CONNECT_TIMEOUT above the allowed maximum", () => {
    expect(() =>
      validatedConfig({ ...baseEnv, REDIS_CONNECT_TIMEOUT: "500" }, RedisConfig)
    ).toThrow(CONFIG_VALIDATION_FAILED);
  });

  it("rejects REDIS_CONNECT_TIMEOUT below the allowed minimum", () => {
    expect(() =>
      validatedConfig({ ...baseEnv, REDIS_CONNECT_TIMEOUT: "0" }, RedisConfig)
    ).toThrow(CONFIG_VALIDATION_FAILED);
  });

  it("rejects an empty REDIS_URL", () => {
    expect(() => validatedConfig({ REDIS_URL: "" }, RedisConfig)).toThrow(
      CONFIG_VALIDATION_FAILED
    );
  });

  describe("redisConfig (loaded at boot)", () => {
    const original = process.env.REDIS_URL;

    afterEach(() => {
      process.env.REDIS_URL = original;
    });

    it.each(["http://localhost:6379", "not a url", "redis://h:6379?x=1"])(
      "stops the boot on an unusable REDIS_URL: %s",
      (url) => {
        process.env.REDIS_URL = url;
        expect(() => redisConfig()).toThrow(CONFIG_VALIDATION_FAILED);
      }
    );

    it("accepts a usable REDIS_URL", () => {
      process.env.REDIS_URL = "redis://localhost:6379/";
      expect(() => redisConfig()).not.toThrow();
    });
  });
});
