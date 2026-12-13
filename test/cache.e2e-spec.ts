import { randomUUID } from "node:crypto";
import type { Server } from "node:http";

import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { CacheService } from "../src/core/cache/cache.service.js";
import { createTestApp } from "./utils/bootstrap-app.js";

/**
 * CacheService against the *real* two-tier store (in-memory LRU + Redis).
 *
 * This exists because cache-manager's `wrap()` calls `get(key, { raw: true })`
 * on its Keyv stores. With a mismatched Keyv major version (e.g. @keyv/redis 6
 * with cache-manager 7) that call silently returns the bare value, `wrap()`
 * treats every read as a miss and the cache never hits, while plain get/set
 * keep working and every mocked unit test stays green. Only a test with real
 * stores can see it.
 */
describe("CacheService (e2e, real stores)", () => {
  let app: INestApplication<Server>;
  let cache: CacheService;

  beforeAll(async () => {
    app = await createTestApp();
    cache = app.get(CacheService);
  });

  afterAll(async () => {
    await app.close();
  });

  const keyFor = () => ({
    key: "todoDetail" as const,
    args: ["cache-e2e", randomUUID()],
  });

  it("wrap() runs the loader once and serves the second call from cache", async () => {
    const key = keyFor();
    let loads = 0;
    const loader = () => {
      loads += 1;
      return Promise.resolve({ title: `value-${loads}` });
    };

    const first = await cache.wrap(key, loader);
    const second = await cache.wrap(key, loader);

    expect(first).toEqual({ title: "value-1" });
    expect(second).toEqual({ title: "value-1" });
    expect(loads).toBe(1);
  });

  it("del() invalidates, so the next wrap() reloads", async () => {
    const key = keyFor();
    let loads = 0;
    const loader = () => {
      loads += 1;
      return Promise.resolve({ title: `value-${loads}` });
    };

    await cache.wrap(key, loader);
    await cache.del(key);
    const reloaded = await cache.wrap(key, loader);

    expect(reloaded).toEqual({ title: "value-2" });
    expect(loads).toBe(2);
  });

  it("set()/get() round-trip and getTtl() reports a remaining TTL", async () => {
    const key = keyFor();

    await cache.set(key, { hello: "world" }, { ttl: 60_000 });

    expect(await cache.get(key)).toEqual({ hello: "world" });
    const ttl = await cache.getTtl(key);
    expect(ttl).not.toBeNull();
    expect(ttl as number).toBeGreaterThan(0);
  });

  it("get() reports a miss as undefined", async () => {
    expect(await cache.get(keyFor())).toBeUndefined();
  });

  it("does not cache a failing loader's error", async () => {
    const key = keyFor();
    let loads = 0;
    const flaky = () => {
      loads += 1;
      return loads === 1
        ? Promise.reject(new Error("boom"))
        : Promise.resolve("ok");
    };

    await expect(cache.wrap(key, flaky)).rejects.toThrow("boom");
    expect(await cache.wrap(key, flaky)).toBe("ok");
  });
});
