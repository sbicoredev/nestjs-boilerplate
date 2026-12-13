import "reflect-metadata";

import { CACHE_TTL_METADATA } from "@nestjs/cache-manager";
import { Reflector } from "@nestjs/core";
import { describe, expect, it } from "vitest";

import { HTTP_CACHE_METADATA, HttpCache } from "./http-cache.decorator.js";

describe("HttpCache", () => {
  const reflector = new Reflector();

  it("stores the TTL in milliseconds for both our metadata and CacheInterceptor's", () => {
    class Sample {
      @HttpCache(30)
      handler() {
        return 1;
      }
    }
    expect(reflector.get(CACHE_TTL_METADATA, Sample.prototype.handler)).toBe(
      30_000
    );
    expect(
      reflector.get(HTTP_CACHE_METADATA, Sample.prototype.handler)
    ).toEqual({
      ttlMs: 30_000,
      varyHeaders: undefined,
    });
  });

  it("lower-cases vary headers and leaves the TTL to the global default when omitted", () => {
    class Sample {
      @HttpCache(undefined, { varyHeaders: ["Accept-Language"] })
      handler() {
        return 1;
      }
    }
    expect(
      reflector.get(HTTP_CACHE_METADATA, Sample.prototype.handler)
    ).toEqual({
      ttlMs: undefined,
      varyHeaders: ["accept-language"],
    });
  });

  it("leaves undecorated handlers without metadata", () => {
    class Sample {
      handler() {
        return 1;
      }
    }
    expect(
      reflector.get(HTTP_CACHE_METADATA, Sample.prototype.handler)
    ).toBeUndefined();
  });
});
